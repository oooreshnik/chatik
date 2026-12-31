"""Operator-only Chatik HTTPS health observation, separate from GeoIP.
No automatic provider calls, credential disclosure or assignment changes.
"""
from collections import deque
from contextlib import closing
import hmac
import json
import os
import threading
import time

from . import geoip_guard, geoip_probe

TTL_MS = 300_000
_TARGET = "https://nd.start-don.ru/health"
_REASONS = frozenset({"timeout", "tls", "transport", "unavailable", "unsafe-address",
                      "proxy-auth", "rate-limit", "http", "invalid-response", "route-changed"})
_lock = threading.Lock()
_inflight = set()
_recent = deque()

class Busy(Exception): pass
class Unavailable(Exception): pass
class NotFound(Exception): pass

def probe_enabled():
    return os.getenv("NEST_ROUTE_HEALTH_PROBE") == "1"

def required():
    return os.getenv("NEST_ROUTE_HEALTH_REQUIRED") == "1"

def now_ms():
    return time.time_ns() // 1_000_000

def install(db):
    db.execute("""CREATE TABLE IF NOT EXISTS proxy_service_current(
      proxy_id INTEGER PRIMARY KEY REFERENCES proxies(id) ON DELETE CASCADE,
      endpoint_tag TEXT NOT NULL CHECK(length(endpoint_tag)=64 AND endpoint_tag NOT GLOB '*[^0-9a-f]*'),
      started_at INTEGER NOT NULL CHECK(started_at>0),
      checked_at INTEGER NOT NULL CHECK(checked_at>=started_at AND checked_at-started_at<=120000),
      status TEXT NOT NULL CHECK(status IN ('connected','failed')),
      reason TEXT,
      http_status INTEGER CHECK(http_status BETWEEN 100 AND 599),
      CHECK((status='connected' AND reason IS NULL AND http_status=200) OR
            (status='failed' AND reason IS NOT NULL)))""")

def public_state(db, pid, *, key=None, at=None):
    if key is None:
        key = geoip_guard.key_from_env()
    t = now_ms() if at is None else at
    unknown = dict(status="unknown", reason=None, checked_at=None, expires_at=None)
    if not key:
        return unknown
    row = db.execute("SELECT * FROM proxies WHERE id=?", (pid,)).fetchone()
    rec = db.execute("SELECT * FROM proxy_service_current WHERE proxy_id=?", (pid,)).fetchone()
    if not rec or not row:
        return unknown
    if not hmac.compare_digest(rec["endpoint_tag"],geoip_guard.endpoint_tag(row,key)):
        return {**unknown, "reason":"route-changed"}
    fresh = 0 <= t - rec["checked_at"] <= TTL_MS
    return dict(status=rec["status"] if fresh else "stale", last_status=rec["status"],
                reason=rec["reason"], checked_at=rec["checked_at"],
                expires_at=rec["checked_at"]+TTL_MS, http_status=rec["http_status"])

def eligible(db, pid):
    """Existing pins are never gated here. A known failure stays held until
    another successful explicit check; unknown is compatible with 2.5 unless
    the operator explicitly requires fresh service proof for new issuance.
    """
    if not db.in_transaction:
        raise RuntimeError("routing eligibility requires transaction")
    view=public_state(db,pid)
    if view.get("last_status")=="failed":
        return False
    return not required() or view["status"]=="connected"

def _interpret(state, wire):
    failure=lambda reason,http=None: dict(status="failed",reason=reason,http_status=http)
    if state not in ("OK","TRANSPORT_ERROR"):
        return failure({"TIMEOUT":"timeout","TLS_ERROR":"tls","UNAVAILABLE":"unavailable",
                        "INVALID_RESPONSE":"invalid-response"}.get(state,"transport"))
    if not isinstance(wire,bytes) or len(wire)>geoip_probe.MAX_WIRE or geoip_probe.TRAILER not in wire:
        return failure("invalid-response" if state=="OK" else "transport")
    body,last=wire.rsplit(geoip_probe.TRAILER,1)
    if len(body)>geoip_probe.MAX_BODY or len(last)!=8 or last[3:4]!=b":" or last[-1:]!=b"\n" or not last[:3].isdigit() or not last[4:7].isdigit():
        return failure("invalid-response")
    origin,connect=int(last[:3]),int(last[4:7])
    if 407 in (origin,connect): return failure("proxy-auth",407)
    if 429 in (origin,connect): return failure("rate-limit",429)
    if state!="OK" or connect!=200: return failure("transport",connect if 100<=connect<=599 else None)
    if origin!=200: return failure("http",origin if 100<=origin<=599 else None)
    try:
        payload=json.loads(body.decode("utf8"),object_pairs_hook=geoip_probe._unique_pairs,parse_constant=geoip_probe._reject_constant)
        if not isinstance(payload,dict) or payload.get("ok") is not True or payload.get("service")!="nestdesk":
            return failure("invalid-response",200)
    except (ValueError,UnicodeError,RecursionError):
        return failure("invalid-response",200)
    return dict(status="connected",reason=None,http_status=200)

def probe(proxy, *, _runner=None, _resolver=geoip_probe._resolve):
    """Only the fixed Chatik service origin, through the exact saved TLS/CONNECT
    proxy; DNS pinned using existing hardened public-address resolver.
    """
    deadline=time.monotonic()+geoip_probe.TIMEOUT
    try:
        state, pinned = geoip_probe._pinned_address(proxy,deadline,_resolver)
        if state!="OK":
            return dict(status="failed",reason="timeout" if state=="TIMEOUT" else "unsafe-address",http_status=None)
        budget=min(geoip_probe.PER_SOURCE_TIMEOUT,deadline-time.monotonic())
        if budget<=0: return dict(status="failed",reason="timeout",http_status=None)
        cfg=geoip_probe._proxy_config({**proxy,"host":pinned},proxy.get("password"))
        try:
            run=_runner or (lambda c,u,b: geoip_probe._run(c,u,b,service=True))
            state,wire=run(cfg,_TARGET,budget)
            if time.monotonic()>deadline:
                return dict(status="failed",reason="timeout",http_status=None)
            return _interpret(state,wire)
        finally:
            del cfg
    except Exception:
        return dict(status="failed",reason="transport",http_status=None)

def verify_one(path,pid,*,run_probe=probe):
    """No active network diagnostic until operator explicitly enabled and requested."""
    from . import db as dbmod
    if not probe_enabled(): raise Unavailable()
    key=geoip_guard.key_from_env()
    if not key: raise Unavailable()
    with closing(dbmod.connect(path)) as db:
        row=db.execute("SELECT * FROM proxies WHERE id=?", (pid,)).fetchone()
        if not row: raise NotFound()
        if row["status"] in ("disabled","retired"): raise Unavailable()
        snapshot=dict(row)
    with _lock:
        tick=time.monotonic()
        while _recent and tick-_recent[0]>60: _recent.popleft()
        if len(_inflight)>=2 or pid in _inflight or len(_recent)>=12: raise Busy()
        _inflight.add(pid);_recent.append(tick)
    try:
        t=now_ms();tag=geoip_guard.endpoint_tag(snapshot,key)
        try:
            v=run_probe(dbmod._proxy_out(snapshot))
        except Exception:
            v=dict(status="failed",reason="transport",http_status=None)
        checked=now_ms()
        if (v.get("status") not in ("connected","failed") or
            v.get("status")=="connected" and (v.get("reason") is not None or v.get("http_status")!=200) or
            v.get("status")=="failed" and v.get("reason") not in _REASONS or
            v.get("http_status") is not None and (type(v["http_status"]) is not int or not 100<=v["http_status"]<=599) or
            not 0<=checked-t<=120_000):
            raise Unavailable()
        with closing(dbmod.connect(path)) as db,db:
            db.execute("BEGIN IMMEDIATE")
            row=db.execute("SELECT * FROM proxies WHERE id=?", (pid,)).fetchone()
            if not row or row["status"] in ("disabled","retired") or not hmac.compare_digest(tag,geoip_guard.endpoint_tag(row,key)):
                raise Unavailable()
            db.execute("""INSERT INTO proxy_service_current(proxy_id,endpoint_tag,started_at,checked_at,status,reason,http_status)
                VALUES(?,?,?,?,?,?,?) ON CONFLICT(proxy_id) DO UPDATE SET endpoint_tag=excluded.endpoint_tag,
                started_at=excluded.started_at,checked_at=excluded.checked_at,status=excluded.status,
                reason=excluded.reason,http_status=excluded.http_status
                WHERE excluded.started_at>proxy_service_current.started_at OR
                      (excluded.started_at=proxy_service_current.started_at AND excluded.status='failed')""",
                (pid,tag,t,checked,v["status"],v.get("reason"),v.get("http_status")))
            return public_state(db,pid,key=key,at=checked)
    finally:
        with _lock: _inflight.discard(pid)
