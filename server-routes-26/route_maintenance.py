"""Owner-authorized, admin-only slot management. No implicit routing fallback.

A release retires the old endpoint and frees the secondary slot for a NEW
explicit catalog selection. It never mutates clients, license country, primary,
or any unrelated assignment. Restore is limited to the exact original pin and
only before another secondary offer/assignment has ever been issued.
"""
from datetime import datetime
import hmac
import json
import os
import time
from uuid import UUID,uuid4

from . import db as legacy, geoip_guard, manual_routes

TTL_MS=300_000
_OFFER_COLS=("license_id","candidate_id","primary_id","profile_id","hwid","policy","country","route_id","offer_id",
             "endpoint_tag","issued","expires","bound","activated")

class Fault(Exception):
    def __init__(self,code,status=409):
        self.code=code;self.status=status
        super().__init__(code)

def enabled():
    return os.getenv("NEST_ROUTE_MAINTENANCE")=="1"

def now_ms():
    return time.time_ns()//1_000_000

def _uuid(v):
    try:
        x=UUID(v)
        return x.version==4 and str(x)==v
    except (ValueError,TypeError,AttributeError): return False

def _need(cond,code="PIN_CHANGED",status=409):
    if not cond: raise Fault(code,status)

def _tx(db):
    _need(db.in_transaction,"TRANSACTION_REQUIRED",500)
    _need(enabled(),"MAINTENANCE_DISABLED",503)

def install(db):
    db.execute("""CREATE TABLE IF NOT EXISTS pro_route_maintenance(
        release_id TEXT PRIMARY KEY, license_id INTEGER NOT NULL REFERENCES licenses(id),
        proxy_id INTEGER NOT NULL REFERENCES proxies(id),
        primary_id TEXT NOT NULL, route_id TEXT NOT NULL, profile_id TEXT NOT NULL,
        country TEXT NOT NULL, policy TEXT NOT NULL CHECK(policy IN ('strict','flexible')),
        endpoint_tag TEXT NOT NULL CHECK(length(endpoint_tag)=64 AND endpoint_tag NOT GLOB '*[^0-9a-f]*'),
        snapshot TEXT, created_at INTEGER NOT NULL, preview_expires INTEGER NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('preview','released','restored')),
        released_at INTEGER, rollback_until INTEGER, restored_at INTEGER,
        reissued INTEGER NOT NULL DEFAULT 0 CHECK(reissued IN (0,1)),
        CHECK(preview_expires=created_at+300000))""")
    db.execute("""CREATE UNIQUE INDEX IF NOT EXISTS maintenance_one_preview
        ON pro_route_maintenance(route_id) WHERE state='preview'""")
    # Any later credential offer/slot allocation irrevocably closes rollback,
    # even if it is subsequently cancelled. Trigger updates share the exact
    # allocator transaction; a failed offer doesn't lock a successful restore.
    db.execute("""CREATE TRIGGER IF NOT EXISTS maintenance_new_manual_offer
         AFTER INSERT ON pro_manual_offers BEGIN
         UPDATE pro_route_maintenance SET reissued=1,snapshot=NULL
          WHERE license_id=NEW.license_id AND state='released';
         END""")
    db.execute("""CREATE TRIGGER IF NOT EXISTS maintenance_new_secondary
         AFTER INSERT ON pro_routes WHEN NEW.slot=2 BEGIN
         UPDATE pro_route_maintenance SET reissued=1,snapshot=NULL
          WHERE license_id=NEW.license_id AND state='released';
         END""")

def _cleanup(db):
    t=now_ms()
    db.execute("DELETE FROM pro_route_maintenance WHERE state='preview' AND preview_expires<=?",(t,))
    db.execute("UPDATE pro_route_maintenance SET snapshot=NULL WHERE state='released' AND rollback_until<=? AND snapshot IS NOT NULL",(t,))

def _get(db,rid):
    _need(_uuid(rid),"BAD_RELEASE_ID",422)
    row=db.execute("SELECT * FROM pro_route_maintenance WHERE release_id=?",(rid,)).fetchone()
    _need(row is not None,"PREVIEW_NOT_FOUND",404)
    return row

def _license(db,lid):
    lic=db.execute("SELECT id,plan,status,country,expires_at FROM licenses WHERE id=?",(lid,)).fetchone()
    _need(lic and lic["plan"]=="pro" and lic["status"]=="active"
          and datetime.fromisoformat(lic["expires_at"])>legacy.now(),"LICENSE_NOT_ACTIVE")
    first=db.execute("""SELECT r.*,p.status,p.assigned_license_id,p.country AS proxy_country,p.expires_at
         FROM pro_routes r JOIN proxies p ON p.id=r.proxy_id
         WHERE r.license_id=? AND r.slot=1""",(lid,)).fetchone()
    _need(first and first["profile_id"]=="primary" and first["country"]==lic["country"]==first["proxy_country"]
          and first["status"]=="assigned" and first["assigned_license_id"]==lid
          and (first["expires_at"] is None or datetime.fromisoformat(first["expires_at"])>legacy.now()),
          "PRIMARY_INVALID")
    return first

def _target(db,lid,pid,profile_id,route_id):
    _need(type(lid) is int and lid>0 and type(pid) is int and pid>0 and _uuid(profile_id) and _uuid(route_id),
          "BAD_PIN",422)
    first=_license(db,lid)
    row=db.execute("SELECT * FROM pro_routes WHERE license_id=? AND slot=2",(lid,)).fetchone()
    p=db.execute("SELECT * FROM proxies WHERE id=?",(pid,)).fetchone()
    _need(row and p and row["profile_id"]==profile_id and row["route_id"]==route_id
          and row["proxy_id"]==pid and row["country"]==p["country"] and pid!=first["proxy_id"]
          and p["status"]=="assigned" and p["assigned_license_id"] is None,
          "PIN_CHANGED")
    key=geoip_guard.key_from_env()
    _need(key is not None,"BINDING_KEY_UNAVAILABLE",503)
    tag=geoip_guard.endpoint_tag(p,key)
    current=db.execute("SELECT * FROM pro_manual_offers WHERE license_id=?",(lid,)).fetchone()
    grant=db.execute("SELECT * FROM pro_candidates WHERE proxy_id=?",(pid,)).fetchone()
    if current:
        _need(grant and current["candidate_id"]==grant["candidate_id"] and grant["license_id"]==lid
              and current["bound"] is not None and current["profile_id"]==profile_id
              and current["primary_id"]==first["route_id"] and current["route_id"]==route_id
              and current["country"]==row["country"] and current["policy"]==row["region_policy"]
              and hmac.compare_digest(current["endpoint_tag"],tag),"MANUAL_PIN_CHANGED")
    else:
        _need(grant is None,"MANUAL_PIN_CHANGED")
    return first,row,p,tag,current

def _choices(db,lid):
    """Only acknowledged catalog grants, not global free inventory."""
    if not manual_routes.enabled(): return []
    policy="flexible" if os.getenv("NEST_FLEXIBLE_SECONDARY")=="1" else "strict"
    rows=db.execute("""SELECT p.*,c.name,c.candidate_id FROM pro_candidates c
         JOIN proxies p ON p.id=c.proxy_id WHERE c.license_id=? ORDER BY c.name,p.id""",(lid,))
    return [dict(id=r["candidate_id"],name=r["name"],country=r["country"],protocol=r["type"])
            for r in rows if not manual_routes._unavailable(db,r,policy)][:50]

def _view(row,choices=None):
    v=dict(release_id=row["release_id"],license_id=row["license_id"],proxy_id=row["proxy_id"],
           profile_id=row["profile_id"],route_id=row["route_id"],country=row["country"],policy=row["policy"],
           state=row["state"],preview_expires=row["preview_expires"],
           rollback_until=row["rollback_until"])
    if choices is not None: v["eligible_choices"]=choices
    return v

def preview(db,pid,*,license_id,profile_id,route_id):
    _tx(db);_cleanup(db)
    first,row,p,tag,current=_target(db,license_id,pid,profile_id,route_id)
    choices=_choices(db,license_id)
    _need(bool(choices),"NO_READY_REPLACEMENT")
    old=db.execute("SELECT * FROM pro_route_maintenance WHERE route_id=? AND state='preview'",(route_id,)).fetchone()
    if old:
        _need(old["profile_id"]==profile_id and old["license_id"]==license_id and old["primary_id"]==first["route_id"]
              and old["proxy_id"]==pid and hmac.compare_digest(old["endpoint_tag"],tag),"PIN_CHANGED")
        return _view(old,choices)
    rid=str(uuid4());t=now_ms()
    db.execute("""INSERT INTO pro_route_maintenance(release_id,license_id,proxy_id,primary_id,route_id,profile_id,
        country,policy,endpoint_tag,created_at,preview_expires,state)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,'preview')""",(rid,license_id,pid,first["route_id"],route_id,profile_id,
        row["country"],row["region_policy"],tag,t,t+TTL_MS))
    legacy.log(db,license_id,"pro_release_preview",f"slot=2 proxy_id={pid}")
    return _view(_get(db,rid),choices)

def release(db,pid,*,release_id,license_id,profile_id,route_id,confirmation,owner_confirmed,profile_closed,local_backup_confirmed):
    _tx(db)
    row=_get(db,release_id)
    _need(type(license_id) is int and row["license_id"]==license_id and row["proxy_id"]==pid
          and row["profile_id"]==profile_id and row["route_id"]==route_id,"PIN_CHANGED")
    _need(owner_confirmed is True and profile_closed is True and local_backup_confirmed is True
          and confirmation=="DETACH "+row["profile_id"],"OWNER_CONFIRMATION_REQUIRED",422)
    if row["state"]=="released":
        return _view(row) # exact idempotent response; never release another pin
    _need(row["state"]=="preview" and now_ms()<row["preview_expires"],"PREVIEW_EXPIRED")
    first,second,proxy,tag,current=_target(db,license_id,pid,profile_id,route_id)
    _need(first["route_id"]==row["primary_id"] and second["country"]==row["country"]
          and second["region_policy"]==row["policy"] and hmac.compare_digest(tag,row["endpoint_tag"]),"PIN_CHANGED")
    choices=_choices(db,license_id)
    _need(bool(choices),"NO_READY_REPLACEMENT")
    # Preserve exact existing private reservation for rollback; not emitted/logged.
    snapshot=json.dumps({k:current[k] for k in _OFFER_COLS},separators=(",",":")) if current else None
    if current:
        _need(db.execute("DELETE FROM pro_manual_offers WHERE license_id=? AND route_id=?",(license_id,route_id)).rowcount==1)
    _need(db.execute("""DELETE FROM pro_routes WHERE license_id=? AND slot=2 AND route_id=? AND profile_id=? AND proxy_id=?""",
        (license_id,route_id,profile_id,pid)).rowcount==1)
    _need(db.execute("""UPDATE proxies SET status='retired' WHERE id=? AND status='assigned' AND assigned_license_id IS NULL""",(pid,)).rowcount==1)
    t=now_ms()
    db.execute("""UPDATE pro_route_maintenance SET state='released',snapshot=?,released_at=?,rollback_until=?
                  WHERE release_id=? AND state='preview'""",(snapshot,t,t+TTL_MS,release_id))
    legacy.log(db,license_id,"pro_profile_detached",f"slot=2 proxy_id={pid} owner-confirmed")
    return _view(_get(db,release_id),choices)

def restore(db,pid,*,release_id,confirmation,owner_confirmed):
    _tx(db);row=_get(db,release_id)
    _need(row["proxy_id"]==pid,"PIN_CHANGED")
    _need(owner_confirmed is True and confirmation=="RESTORE "+row["profile_id"],"OWNER_CONFIRMATION_REQUIRED",422)
    if row["state"]=="restored": return _view(row)
    _need(row["state"]=="released" and row["reissued"]==0 and now_ms()<row["rollback_until"],"ROLLBACK_DENIED")
    lid=row["license_id"]; first=_license(db,lid)
    _need(first["route_id"]==row["primary_id"],"PRIMARY_INVALID")
    _need(not db.execute("SELECT 1 FROM pro_routes WHERE license_id=? AND slot=2",(lid,)).fetchone()
          and not db.execute("SELECT 1 FROM pro_manual_offers WHERE license_id=?",(lid,)).fetchone(),"ROLLBACK_DENIED")
    proxy=db.execute("SELECT * FROM proxies WHERE id=?",(pid,)).fetchone()
    key=geoip_guard.key_from_env()
    _need(key and proxy and proxy["country"]==row["country"] and proxy["status"]=="retired"
          and proxy["assigned_license_id"] is None and hmac.compare_digest(geoip_guard.endpoint_tag(proxy,key),row["endpoint_tag"])
          and (proxy["expires_at"] is None or datetime.fromisoformat(proxy["expires_at"])>legacy.now()),"PIN_CHANGED")
    _need(not db.execute("""SELECT 1 FROM proxies WHERE id!=? AND port=?
        AND lower(rtrim(trim(host),'.'))=lower(rtrim(trim(?),'.')) AND status='assigned'""",
        (pid,proxy["port"],proxy["host"])).fetchone(),"ROLLBACK_DENIED")
    data=json.loads(row["snapshot"]) if row["snapshot"] else None
    grant=db.execute("SELECT * FROM pro_candidates WHERE proxy_id=?",(pid,)).fetchone()
    if data:
        _need(set(data)==set(_OFFER_COLS) and grant and grant["license_id"]==lid and grant["candidate_id"]==data["candidate_id"]
              and data["endpoint_tag"]==row["endpoint_tag"] and data["primary_id"]==row["primary_id"]
              and data["profile_id"]==row["profile_id"] and data["route_id"]==row["route_id"],"PIN_CHANGED")
    else:
        _need(grant is None,"PIN_CHANGED")
    # Set restored first so triggers don't mark our exact rollback as reissue.
    _need(db.execute("""UPDATE pro_route_maintenance SET state='restored',snapshot=NULL,restored_at=?
                    WHERE release_id=? AND state='released' AND reissued=0""",(now_ms(),release_id)).rowcount==1)
    _need(db.execute("UPDATE proxies SET status='assigned' WHERE id=? AND status='retired' AND assigned_license_id IS NULL",(pid,)).rowcount==1)
    db.execute("""INSERT INTO pro_routes(license_id,slot,proxy_id,route_id,profile_id,country,region_policy)
                  VALUES(?,2,?,?,?,?,?)""",(lid,pid,row["route_id"],row["profile_id"],row["country"],row["policy"]))
    if data:
        db.execute("INSERT INTO pro_manual_offers("+",".join(_OFFER_COLS)+") VALUES("+",".join("?" for _ in _OFFER_COLS)+")",
                   tuple(data[k] for k in _OFFER_COLS))
    legacy.log(db,lid,"pro_profile_restored",f"slot=2 proxy_id={pid} owner-confirmed")
    return _view(_get(db,release_id))

def admin_view(db,pid):
    """Private admin-only exact pin and capacity; no route/offer credentials."""
    slot=db.execute("SELECT * FROM pro_routes WHERE proxy_id=?",(pid,)).fetchone()
    grant=db.execute("SELECT license_id FROM pro_candidates WHERE proxy_id=?",(pid,)).fetchone()
    lid=slot["license_id"] if slot else grant["license_id"] if grant else None
    view=dict(enabled=enabled(),capacity="unassigned",bound=None,rollback=None)
    if lid is not None:
        second=db.execute("SELECT profile_id FROM pro_routes WHERE license_id=? AND slot=2",(lid,)).fetchone()
        view["capacity"]="occupied" if second and second["profile_id"] else "reserved" if second else "free"
        view["license_id"]=lid
    if slot and slot["slot"]==2 and slot["profile_id"]:
        view["bound"]=dict(license_id=lid,profile_id=slot["profile_id"],route_id=slot["route_id"],policy=slot["region_policy"])
    old=db.execute("""SELECT * FROM pro_route_maintenance WHERE proxy_id=? AND state='released' AND reissued=0
             AND rollback_until>? ORDER BY released_at DESC LIMIT 1""",(pid,now_ms())).fetchone()
    if old:
        view["rollback"]=dict(release_id=old["release_id"],profile_id=old["profile_id"],until=old["rollback_until"])
    return view
