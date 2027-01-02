"""Protocol 2 manual secondary routes. Called inside the HF3 write transaction."""
import os
import re
import time
from datetime import datetime, timezone
from uuid import uuid4

from . import db as legacy

TTL_MS = 300_000


def enabled():
    return os.getenv("NEST_MANUAL_SECONDARY") == "1"


def install(db):
    db.execute("""CREATE TABLE IF NOT EXISTS pro_candidates (
        proxy_id INTEGER PRIMARY KEY REFERENCES proxies(id),
        candidate_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 40),
        disclosed INTEGER NOT NULL DEFAULT 0,
        license_id INTEGER NOT NULL REFERENCES licenses(id)
    )""")
    db.execute("CREATE INDEX IF NOT EXISTS candidate_owner ON pro_candidates(license_id)")
    # A probe runs outside SQLite. Disable + enable must invalidate even an
    # in-flight observation of an otherwise unchanged endpoint.
    db.execute("""CREATE TABLE IF NOT EXISTS pro_probe_generation (
        proxy_id INTEGER PRIMARY KEY REFERENCES proxies(id) ON DELETE CASCADE,
        generation INTEGER NOT NULL
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS pro_manual_offers (
        license_id INTEGER PRIMARY KEY REFERENCES licenses(id),
        candidate_id TEXT NOT NULL UNIQUE REFERENCES pro_candidates(candidate_id),
        primary_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        hwid TEXT NOT NULL,
        policy TEXT NOT NULL CHECK(policy IN ('strict','flexible')),
        country TEXT NOT NULL,
        route_id TEXT NOT NULL UNIQUE,
        offer_id TEXT NOT NULL UNIQUE,
        endpoint_tag TEXT NOT NULL,
        issued INTEGER NOT NULL,
        expires INTEGER NOT NULL CHECK(expires=issued+300000),
        bound INTEGER,
        activated INTEGER
    )""")


def now_ms():
    return time.time_ns() // 1_000_000


def expire(db):
    now = now_ms()
    db.execute("DELETE FROM pro_manual_offers WHERE bound IS NULL AND (expires<=? OR issued>?)", (now, now))


def _get(db, lid):
    return db.execute("SELECT * FROM pro_manual_offers WHERE license_id=?", (lid,)).fetchone()


def _unavailable(db, row, policy):
    if row["type"] not in ("http", "https") or row["country"] not in legacy.COUNTRIES:
        return "unsupported"
    if row["status"] != "free" or row["assigned_license_id"] is not None:
        return row["status"] if row["status"] != "free" else "assigned"
    if row["expires_at"] is not None and not db.execute("SELECT julianday(?)>julianday('now')", (row["expires_at"],)).fetchone()[0]:
        return "expired"
    # Same-endpoint aliases must not compete with another reservation or a primary.
    if db.execute("""SELECT 1 FROM proxies p
        LEFT JOIN pro_candidates c ON c.proxy_id=p.id
        LEFT JOIN pro_manual_offers o ON o.candidate_id=c.candidate_id
        WHERE p.id!=? AND lower(rtrim(trim(p.host),'.'))=lower(rtrim(trim(?),'.')) AND p.port=?
        AND (p.status='assigned' OR o.bound IS NOT NULL OR o.expires>?)""",
        (row["id"], row["host"], row["port"], now_ms())).fetchone():
        return "duplicate"
    if not legacy.flexible_connection_eligible(db, row["id"]):
        return "connection"
    if policy == "strict" and not legacy.new_route_eligible(db, row["id"], row["country"]):
        return "geography"
    return None


def admin_view(db, pid, flexible):
    row = db.execute("""SELECT p.*,c.name,c.license_id,c.disclosed,r.slot,r.license_id AS owner,
        r.profile_id,o.expires FROM proxies p LEFT JOIN pro_candidates c ON c.proxy_id=p.id
        LEFT JOIN pro_routes r ON r.proxy_id=p.id
        LEFT JOIN pro_manual_offers o ON o.candidate_id=c.candidate_id WHERE p.id=?""", (pid,)).fetchone()
    state = ("bound" if row["profile_id"] else "legacy_offer" if row["slot"] else
             "reserved" if (row["expires"] or 0) > now_ms() else
             _unavailable(db, row, "flexible" if flexible else "strict") or
             ("available" if row["name"] and enabled() else "off" if row["name"] else "automatic"))
    return dict(name=row["name"], license_id=row["license_id"], state=state,
                slot=row["slot"], owner=row["owner"], disclosed=bool(row["disclosed"]), enabled=enabled())


def configure(db, pid, *, action, name=None, license_id=None):
    """No mutation of existing pins or live client reservations by catalog edits."""
    with db:
        if not db.in_transaction:
            db.execute("BEGIN IMMEDIATE")
        expire(db)
        row = db.execute("SELECT * FROM proxies WHERE id=?", (pid,)).fetchone()
        if not row:
            raise ValueError("not_found")
        # Only an explicit operator action may retire a stale, unbound HF3 slot.
        # Never recycle credentials previously returned to an old client.
        if action == "retire":
            if (not license_id or row["status"] != "assigned" or row["assigned_license_id"] is not None
                    or db.execute("""DELETE FROM pro_routes WHERE proxy_id=? AND slot=2 AND profile_id IS NULL
                                  AND license_id=?""", (pid, license_id)).rowcount != 1):
                raise ValueError("busy")
            db.execute("UPDATE proxies SET status='retired' WHERE id=?", (pid,))
            legacy.log(db, license_id, "pro_pool_retire", f"proxy_id={pid}")
            return
        if (row["status"] not in ("free", "quarantined", "disabled") or row["assigned_license_id"] is not None
                or db.execute("SELECT 1 FROM pro_routes WHERE proxy_id=?", (pid,)).fetchone()
                or db.execute("""SELECT 1 FROM pro_candidates JOIN pro_manual_offers USING(candidate_id)
                    WHERE proxy_id=?""", (pid,)).fetchone()):
            raise ValueError("busy")
        if action in ("disable", "enable"):
            if action == "disable":
                db.execute("UPDATE proxies SET status='disabled' WHERE id=?", (pid,))
            elif row["status"] == "disabled":
                db.execute("UPDATE proxies SET status='quarantined' WHERE id=?", (pid,))
                db.execute("""INSERT INTO pro_probe_generation(proxy_id,generation) VALUES(?,1)
                    ON CONFLICT(proxy_id) DO UPDATE SET generation=generation+1""", (pid,))
                db.execute("DELETE FROM proxy_geoip_current WHERE proxy_id=?", (pid,))
        elif action == "publish":
            if (not isinstance(name, str) or not re.fullmatch(r"[a-zA-Zа-яА-ЯёЁ0-9 ()-]{1,40}", name.strip())
                    or row["type"] not in ("http", "https") or type(license_id) is not int
                    or not db.execute("SELECT 1 FROM licenses WHERE id=? AND plan='pro'", (license_id,)).fetchone()):
                raise ValueError("invalid_grant")
            old = db.execute("SELECT * FROM pro_candidates WHERE proxy_id=?", (pid,)).fetchone()
            if old and old["disclosed"] and old["license_id"] != license_id:
                raise ValueError("busy")
            if db.execute("""SELECT 1 FROM proxies WHERE id!=? AND port=?
                AND lower(rtrim(trim(host),'.'))=lower(rtrim(trim(?),'.'))""",
                (pid, row["port"], row["host"])).fetchone():
                raise ValueError("duplicate")
            if old and old["name"] == name.strip() and old["license_id"] == license_id:
                return
            # Rotate the public ID whenever the access grant or public label changes.
            db.execute("""INSERT INTO pro_candidates(proxy_id,candidate_id,name,license_id) VALUES(?,?,?,?)
                ON CONFLICT(proxy_id) DO UPDATE SET candidate_id=excluded.candidate_id,
                name=excluded.name,license_id=excluded.license_id""", (pid, str(uuid4()), name.strip(), license_id))
        else:
            raise ValueError("invalid_action")
        legacy.log(db, license_id, "pro_pool_" + action, f"proxy_id={pid}")


def _error(code):
    return {"ok": False, "error": code}


def _cancel(db, offer, second):
    if offer["bound"] is not None:
        if (offer["activated"] is not None or not 0 <= now_ms() - offer["bound"] < TTL_MS
                or not second or second["route_id"] != offer["route_id"]
                or second["profile_id"] != offer["profile_id"]):
            return _error("ROLLBACK_DENIED")
        db.execute("DELETE FROM pro_routes WHERE route_id=? AND slot=2", (offer["route_id"],))
        db.execute("""UPDATE proxies SET status='free' WHERE id=? AND status='assigned'
            AND assigned_license_id IS NULL""", (second["proxy_id"],))
    db.execute("DELETE FROM pro_manual_offers WHERE offer_id=?", (offer["offer_id"],))
    legacy.log(db, offer["license_id"], "pro_manual_cancelled")
    return {"ok": True}


def handle(db, lic, hwid, first, second, *, action, profile_id, policy, route_id, candidate_id,
           offer_id, flexible):
    """None delegates to HF3. Require a matching primary pin and registered device upstream."""
    lid = lic["id"]
    expire(db)
    offer = _get(db, lid)
    manual = action in ("list", "cancel") or candidate_id is not None or offer_id is not None
    if not manual and not offer:
        return None
    if not manual and action != "validate":
        return _error("OCCUPIED")
    if action == "validate" and manual:
        return _error("BAD_PROFILE")
    if offer and (offer["primary_id"] != first["route_id"] or offer["profile_id"] != profile_id
                  or (action != "validate" and offer["hwid"] != hwid)):
        return _error("OCCUPIED")
    if offer and policy != offer["policy"] and action != "cancel":
        return _error("POLICY_MISMATCH")
    if action in ("bind", "cancel"):
        if not offer:
            return {"ok": True} if action == "cancel" else _error("OFFER_EXPIRED")
        if (offer["route_id"], offer["offer_id"], offer["candidate_id"]) != (route_id, offer_id, candidate_id):
            return _error("OFFER_EXPIRED")
        if action == "cancel":
            return _cancel(db, offer, second)

    bound = bool(offer and offer["bound"] is not None)
    if action == "validate" and (not bound or offer["route_id"] != route_id):
        return _error("NO_BINDING")
    if second and (not bound or second["route_id"] != offer["route_id"]):
        return _error("OCCUPIED")
    if bound:
        if not second or not second["usable"] or second["profile_id"] != profile_id or second["region_policy"] != policy:
            return _error("SECOND_INVALID")
        if action == "list" or candidate_id not in (None, offer["candidate_id"]):
            return _error("OCCUPIED")
        candidate_id = offer["candidate_id"]
    elif not enabled():
        return _error("MANUAL_DISABLED")
    elif policy == "flexible" and not flexible:
        return _error("FLEXIBLE_DISABLED")

    candidates = """SELECT p.*,c.name,c.candidate_id FROM pro_candidates c JOIN proxies p ON p.id=c.proxy_id
                    WHERE c.license_id=?"""
    if action == "list":
        items = []
        for row in db.execute(candidates + " ORDER BY c.name,c.proxy_id", (lid,)):
            if not _unavailable(db, row, policy):
                items.append(dict(id=row["candidate_id"], name=row["name"], country=row["country"], protocol=row["type"]))
            if len(items) == 50:
                break
        return {"ok": True, "candidates": items}
    row = db.execute(candidates + " AND c.candidate_id=?", (lid, candidate_id)).fetchone()
    if not row:
        return _error("CANDIDATE_UNAVAILABLE")
    tag = legacy.flexible_offer_tag(db, row["id"])
    if not tag:
        return _error("SECOND_UNVERIFIED")
    if bound and (row["id"] != second["proxy_id"] or tag != offer["endpoint_tag"] or row["country"] != offer["country"]):
        return _error("SECOND_INVALID")
    if not bound:
        reason = _unavailable(db, row, policy)
        if reason:
            return _error("CANDIDATE_BUSY" if reason in ("assigned", "duplicate") else "CANDIDATE_UNAVAILABLE")
        if action == "offer" and (not offer or candidate_id != offer["candidate_id"]):
            now = now_ms()
            db.execute("DELETE FROM pro_manual_offers WHERE license_id=? AND bound IS NULL", (lid,))
            db.execute("""INSERT INTO pro_manual_offers
                (license_id,candidate_id,primary_id,profile_id,hwid,policy,country,route_id,offer_id,endpoint_tag,issued,expires)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""",
                (lid, candidate_id, first["route_id"], profile_id, hwid, policy, row["country"],
                 str(uuid4()), str(uuid4()), tag, now, now + TTL_MS))
            offer = _get(db, lid)
            db.execute("UPDATE pro_candidates SET disclosed=1 WHERE candidate_id=?", (candidate_id,))
            legacy.log(db, lid, "pro_manual_offer")
        if tag != offer["endpoint_tag"] or row["country"] != offer["country"] or now_ms() >= offer["expires"]:
            return _error("OFFER_EXPIRED")

    # A flexible pin with stale proof is rejected by the client. Never count
    # that response as first activation or consume its rollback window.
    metadata = legacy.secondary_metadata(db, row["id"], row["country"])
    if policy == "flexible" and not metadata["connection_verified"]:
        return _error("SECOND_UNVERIFIED")
    result = legacy._validate(db, lic["key"], hwid)
    if not result["ok"]:
        db.rollback()
        return result
    if action == "bind" and not bound:
        db.execute("UPDATE proxies SET status='assigned' WHERE id=?", (row["id"],))
        db.execute("""INSERT INTO pro_routes(license_id,slot,proxy_id,route_id,profile_id,country,region_policy)
            VALUES(?,2,?,?,?,?,?)""", (lid, row["id"], route_id, profile_id, row["country"], policy))
        db.execute("UPDATE pro_manual_offers SET bound=? WHERE license_id=?", (now_ms(), lid))
        legacy.log(db, lid, "pro_manual_bound", "slot=2 region_policy=" + policy)
        bound = True
    if action == "validate" and offer["activated"] is None:
        db.execute("UPDATE pro_manual_offers SET activated=? WHERE license_id=?", (now_ms(), lid))
    result["license"].pop("key", None)
    result["proxy"] = {key: row[key] for key in ("type", "host", "port", "login")}
    result["proxy"]["password"] = legacy.decrypt_secret(row["password"])
    result["route"] = dict(protocol=2, slot=2, id=offer["route_id"], candidate_id=candidate_id,
                           profile_id=profile_id, country=row["country"], region_policy=policy, bound=bound,
                           **legacy.route_health(db, row["id"], row["country"]),
                           **metadata)
    if action != "validate":
        result["route"].update(offer_id=offer["offer_id"],
                               expires_at=datetime.fromtimestamp(offer["expires"] / 1000, timezone.utc).isoformat())
    return result
