"""Offline regression of 2.6 administrator APIs against real FastAPI and SQLite."""
import json
import os
import time
import unittest
from contextlib import closing
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from uuid import uuid4

import test_manual as m

class Maintenance(m.Manual):
    def setUp(self):
        with closing(m.db.connect(self.path)) as conn,conn:
            for t in ("pro_route_maintenance","proxy_service_current","pro_flexible_offers"):
                conn.execute(f"DELETE FROM {t}")
        env=patch.dict(os.environ,NEST_ROUTE_MAINTENANCE="1",NEST_ROUTE_HEALTH_PROBE="0",NEST_ROUTE_HEALTH_REQUIRED="0")
        env.start();self.addCleanup(env.stop)
        super().setUp()
        from app import route_maintenance as maint,route_service as svc
        self.maint=maint;self.svc=svc
        svc._recent.clear()

    def legacy_bound(self):
        pid=self.add("SG","NL")
        old=self.req("offer")["route"]
        self.assertTrue(self.req("bind",route_id=old["id"])["ok"])
        self.assertTrue(self.req("validate",route_id=old["id"])["ok"])
        return pid,old

    def post(self,pid,op,body,admin=None):
        return self.client.post(f"/v1/admin/proxies/{pid}/{op}",json=body,headers=self.admin if admin is None else admin)

    def pin(self,route):
        return dict(license_id=self.lic["id"],profile_id=self.profile,route_id=route["id"])

    def preview(self,pid,old):
        r=self.post(pid,"detach-preview",self.pin(old))
        self.assertEqual(r.status_code,200)
        return r.json()

    def commit_body(self,pin,preview):
        return dict(**pin,release_id=preview["release_id"],confirmation="DETACH "+self.profile,
                    owner_confirmed=True,profile_closed=True,local_backup_confirmed=True)

    def restore_body(self,preview):
        return dict(release_id=preview["release_id"],confirmation="RESTORE "+self.profile,owner_confirmed=True)

    def primary_pin(self):
        return tuple(self.sql.execute("SELECT * FROM pro_routes WHERE license_id=? AND slot=1",(self.lic["id"],)).fetchone())

    def test_detach_legacy_with_owner_ack(self):
        pid,old=self.legacy_bound()
        self.assertEqual(self.req("list")["error"],"OCCUPIED")
        before=self.primary_pin()
        pin=self.pin(old)
        self.assertEqual(self.post(pid,"detach-preview",pin,{}).status_code,401)
        with patch.dict(os.environ,NEST_ROUTE_MAINTENANCE="0"):
            self.assertEqual(self.post(pid,"detach-preview",pin).status_code,503)
        self.assertEqual(self.post(pid,"detach-preview",{**pin,"profile_id":str(uuid4())}).status_code,409)
        self.assertEqual(self.post(1,"detach-preview",pin).status_code,409)
        pre=self.preview(pid,old)
        self.assertEqual(len(pre["eligible_choices"]),3)
        self.assertNotIn("private.",json.dumps(pre))
        body=self.commit_body(pin,pre)
        for k,wrong in (("owner_confirmed",False),("profile_closed",False),("local_backup_confirmed",False),("confirmation","yes")):
            self.assertEqual(self.post(pid,"detach-commit",{**body,k:wrong}).status_code,422)
        self.assertEqual(self.req("list")["error"],"OCCUPIED")
        self.assertEqual(self.post(pid,"detach-commit",body).json()["state"],"released")
        self.assertEqual(self.post(pid,"detach-commit",body).json()["state"],"released")
        self.assertEqual(self.sql.execute("SELECT status FROM proxies WHERE id=?",(pid,)).fetchone()[0],"retired")
        self.assertEqual(self.primary_pin(),before)
        self.assertEqual(self.req("validate",route_id=old["id"])["error"],"NO_BINDING")
        self.assertEqual(len(self.req("list")["candidates"]),3)
        log=self.sql.execute("SELECT details FROM events WHERE type='pro_profile_detached'").fetchall()
        self.assertEqual(len(log),1)
        self.assertNotIn(old["id"],str([tuple(x) for x in log]))
        self.assertEqual(self.post(pid,"detach-restore",self.restore_body(pre)).json()["state"],"restored")
        self.assertEqual(self.req("validate",route_id=old["id"])["route"]["id"],old["id"])
        self.assertEqual(self.primary_pin(),before)
        self.assertFalse(self.sql.execute("PRAGMA foreign_key_check").fetchall())

    def test_manual_bound_restore_exact(self):
        old=self.req("offer",0)["route"]
        self.assertTrue(self.req("bind",route=old)["ok"])
        self.assertTrue(self.req("validate",route=old)["ok"])
        pid=self.sql.execute("SELECT proxy_id FROM pro_routes WHERE slot=2").fetchone()[0]
        prior=tuple(self.sql.execute("SELECT * FROM pro_manual_offers").fetchone())
        pre=self.preview(pid,old)
        body=self.commit_body(self.pin(old),pre)
        self.assertEqual(self.post(pid,"detach-commit",body).status_code,200)
        self.assertNotIn(old["candidate_id"],[c["id"] for c in self.req("list")["candidates"]])
        self.assertEqual(self.post(pid,"detach-restore",self.restore_body(pre)).status_code,200)
        self.assertEqual(tuple(self.sql.execute("SELECT * FROM pro_manual_offers").fetchone()),prior)
        self.assertEqual(self.req("validate",route=old)["route"]["id"],old["id"])

    def test_rollback_denied_after_disclosed_offer_even_cancel(self):
        pid,old=self.legacy_bound();pre=self.preview(pid,old)
        self.assertEqual(self.post(pid,"detach-commit",self.commit_body(self.pin(old),pre)).status_code,200)
        new=self.req("offer",0)["route"]
        self.assertTrue(self.req("cancel",route=new)["ok"])
        self.assertEqual(self.post(pid,"detach-restore",self.restore_body(pre)).json()["detail"],"ROLLBACK_DENIED")
        # No auto assignment; explicit fresh offer/bind now works.
        new=self.req("offer",1)["route"]
        self.assertTrue(self.req("bind",route=new)["ok"])
        self.assertTrue(self.req("validate",route=new)["ok"])
        self.assertEqual(self.sql.execute("SELECT status FROM proxies WHERE id=?",(pid,)).fetchone()[0],"retired")

    def test_stale_preview_and_endpoint_revision(self):
        pid,old=self.legacy_bound();pre=self.preview(pid,old)
        body=self.commit_body(self.pin(old),pre)
        with patch.object(self.maint,"now_ms",return_value=self.maint.now_ms()+301000):
            self.assertEqual(self.post(pid,"detach-commit",body).json()["detail"],"PREVIEW_EXPIRED")
        with self.sql:self.sql.execute("UPDATE proxies SET port=8443 WHERE id=?",(pid,))
        self.assertEqual(self.post(pid,"detach-commit",body).json()["detail"],"PIN_CHANGED")
        self.assertEqual(self.sql.execute("SELECT route_id FROM pro_routes WHERE slot=2").fetchone()[0],old["id"])
        self.assertEqual(self.primary_pin()[1],1)

    def test_concurrent_commit_and_restore_vs_offer(self):
        pid,old=self.legacy_bound();pre=self.preview(pid,old)
        body=self.commit_body(self.pin(old),pre)
        def detach():
            with closing(m.db.connect(self.path)) as conn,conn:
                conn.execute("BEGIN IMMEDIATE")
                return self.maint.release(conn,pid,**body)["state"]
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(list(pool.map(lambda _:detach(),range(2))),["released","released"])
        self.assertEqual(self.sql.execute("SELECT COUNT(*) FROM events WHERE type='pro_profile_detached'").fetchone()[0],1)
        def restore():
            try:
                with closing(m.db.connect(self.path)) as conn,conn:
                    conn.execute("BEGIN IMMEDIATE")
                    return self.maint.restore(conn,pid,**self.restore_body(pre))["state"]=="restored"
            except self.maint.Fault:return False
        def offer():
            with closing(m.db.connect(self.path)) as conn:
                return bool(m.routes.validate(conn,self.lic["key"],"desktop",profile_id=str(uuid4()),
                    action="offer",primary_id=self.pid,region_policy="flexible",candidate_id=self.candidates[0]["id"])["ok"])
        with ThreadPoolExecutor(2) as pool:
            a=pool.submit(restore);b=pool.submit(offer)
            self.assertEqual([a.result(),b.result()].count(True),1)
        self.assertFalse(self.sql.execute("PRAGMA foreign_key_check").fetchall())

    def test_service_health_separate_from_geo_and_known_failure_blocks_new(self):
        from app import geoip_probe
        pid=3
        r=self.post(pid,"verify-service",{}, {})
        self.assertEqual(r.status_code,401)
        with patch.object(self.svc,"probe",side_effect=AssertionError("network not allowed")):
            self.assertEqual(self.post(pid,"verify-service",{}).status_code,503)
        def probe_wire(proxy,state,origin,connect,payload):
            def runner(cfg,endpoint,budget):
                self.assertEqual(endpoint,"https://nd.start-don.ru/health")
                return state,json.dumps(payload).encode()+geoip_probe.TRAILER+f"{origin:03}:{connect:03}\n".encode()
            return self.svc.probe(proxy,_runner=runner,_resolver=lambda *_:("OK",["8.8.4.4"]))
        with self.sql:
            self.sql.execute("UPDATE proxies SET host='fixture.proxy.example.com' WHERE id=?",(pid,))
            self.sql.execute("DELETE FROM proxy_geoip_current WHERE proxy_id=?",(pid,))
        self.record(pid,"NL")
        def fake(status):
            def call(path,p):
                return saved(path,p,run_probe=lambda proxy:probe_wire(proxy,"OK",200,200 if status else 407,{"ok":True,"service":"nestdesk"}))
            return call
        saved=self.svc.verify_one
        with patch.dict(os.environ,NEST_ROUTE_HEALTH_PROBE="1"),patch.object(self.svc,"verify_one",side_effect=fake(False)):
            out=self.post(pid,"verify-service",{}).json()["service_health"]
        self.assertEqual(out["status"],"failed")
        self.assertEqual(out["reason"],"proxy-auth")
        rows=self.client.get("/v1/admin/proxies",headers=self.admin).json()
        row=next(x for x in rows if x["id"]==pid)
        self.assertTrue(row["verification"]["connection_verified"])
        self.assertEqual(row["service_health"]["status"],"failed")
        self.assertEqual(row["catalog"]["state"],"service")
        self.assertFalse(self.req("offer",1)["ok"])
        with self.sql:self.sql.execute("UPDATE proxy_service_current SET started_at=started_at-50, checked_at=checked_at-50 WHERE proxy_id=?",(pid,))
        with patch.dict(os.environ,NEST_ROUTE_HEALTH_PROBE="1"),patch.object(self.svc,"verify_one",side_effect=fake(True)):
            self.assertEqual(self.post(pid,"verify-service",{}).json()["service_health"]["status"],"connected")
        self.assertTrue(self.req("offer",1)["ok"])
        self.assertNotIn("private.",str(rows))
        self.assertNotIn("fixture.proxy.example",str(rows))

    def test_required_service_and_retired_alias(self):
        with patch.dict(os.environ,NEST_ROUTE_HEALTH_REQUIRED="1"):
            self.assertEqual(self.req("list")["candidates"],[])
        pid,old=self.legacy_bound();pre=self.preview(pid,old)
        self.assertEqual(self.post(pid,"detach-commit",self.commit_body(self.pin(old),pre)).status_code,200)
        # An aliased old endpoint can't be recycled even with fresh GeoIP and a new license.
        row=self.sql.execute("SELECT host,port FROM proxies WHERE id=?",(pid,)).fetchone()
        alias=m.db.import_proxies(self.sql,[dict(country="FR",type="http",host=row["host"],port=row["port"],
            login="fixture",password="fixture")],return_ids=True)[0]
        with self.sql:
            self.sql.execute("UPDATE proxies SET status='free' WHERE id=?",(alias,))
        self.record(alias,"FR")
        lic=m.db.create_license(self.sql,country="FR",plan="pro")
        self.assertEqual(self.call(key=lic["key"],hwid="desktop",route_protocol=2)["error"],"NO_VERIFIED_PROXY")
        self.assertEqual(self.post(pid,"catalog",{"action":"enable"}).status_code,409)

    def test_no_ready_replacement_never_detaches_and_expired_restore(self):
        pid,old=self.legacy_bound()
        pin=self.pin(old)
        with patch.dict(os.environ,NEST_ROUTE_HEALTH_REQUIRED="1"):
            self.assertEqual(self.post(pid,"detach-preview",pin).json()["detail"],"NO_READY_REPLACEMENT")
        pre=self.preview(pid,old)
        body=self.commit_body(pin,pre)
        with patch.dict(os.environ,NEST_ROUTE_HEALTH_REQUIRED="1"):
            self.assertEqual(self.post(pid,"detach-commit",body).json()["detail"],"NO_READY_REPLACEMENT")
        self.assertEqual(self.req("list")["error"],"OCCUPIED")
        self.assertEqual(self.post(pid,"detach-commit",body).status_code,200)
        with patch.object(self.maint,"now_ms",return_value=self.maint.now_ms()+301000):
            self.assertEqual(self.post(pid,"detach-restore",self.restore_body(pre)).json()["detail"],"ROLLBACK_DENIED")
        self.assertEqual(self.sql.execute("SELECT status FROM proxies WHERE id=?",(pid,)).fetchone()[0],"retired")
        self.assertEqual(len(self.req("list")["candidates"]),3)

    def test_service_parser_and_endpoint_change_fails_closed(self):
        from app import geoip_probe
        G=geoip_probe
        good=b'{"ok":true,"service":"nestdesk"}'
        wire=lambda b,code,connect:b+G.TRAILER+f"{code:03}:{connect:03}\n".encode()
        self.assertEqual(self.svc._interpret("OK",wire(good,200,200))["status"],"connected")
        self.assertEqual(self.svc._interpret("OK",wire(good,200,0))["reason"],"transport")
        self.assertEqual(self.svc._interpret("OK",wire(good,200,407))["reason"],"proxy-auth")
        self.assertEqual(self.svc._interpret("TLS_ERROR",b"")["reason"],"tls")
        self.assertEqual(self.svc._interpret("OK",wire(b'{"ok":true,"ok":true,"service":"nestdesk"}',200,200))["reason"],"invalid-response")
        self.assertEqual(self.svc._interpret("OK",wire(b'{"ok":true,"service":"other"}',200,200))["reason"],"invalid-response")
        self.assertEqual(self.svc._interpret("OK",wire(good,302,200))["reason"],"http")
        args=G._argv("https://nd.start-don.ru/health",2,service=True)
        self.assertIn("--noproxy",args)
        self.assertIn("=https",args)
        self.assertNotIn("--insecure",args)
        with self.assertRaises(ValueError): G._argv("https://other.invalid/health",2,service=True)
        with self.assertRaises(ValueError): G._argv("https://nd.start-don.ru/health",2)
        pid=3
        def change_during_probe(proxy):
            with closing(m.db.connect(self.path)) as conn,conn:
                conn.execute("UPDATE proxies SET port=8443 WHERE id=?",(pid,))
            return dict(status="connected",reason=None,http_status=200)
        with patch.dict(os.environ,NEST_ROUTE_HEALTH_PROBE="1"),self.assertRaises(self.svc.Unavailable):
            self.svc.verify_one(self.path,pid,run_probe=change_during_probe)
        self.assertEqual(self.svc.public_state(self.sql,pid)["status"],"unknown")
        self.assertFalse(self.sql.execute("SELECT 1 FROM proxy_service_current WHERE proxy_id=?",(pid,)).fetchone())

    def test_bound_legacy_flexible_refresh(self):
        pid,old=self.legacy_bound()
        with self.sql:
            self.sql.execute("UPDATE proxy_geoip_current SET checked_at=checked_at-181000,started_at=started_at-181000 WHERE proxy_id=?",(pid,))
        with patch.dict(os.environ,NEST_MANUAL_SECONDARY="0"),patch.object(m.api.geoip_admin._stop,"wait",side_effect=[False,True]),patch.object(m.api.geoip_admin,"verify_batch") as verifier:
            m.api.geoip_admin._cycle(self.path)
        self.assertIn(pid,verifier.call_args.args[1])
        self.assertEqual(self.req("validate",route_id=old["id"])["route"]["id"],old["id"])

# Only run additions here; legacy test_manual.py is executed separately.
if __name__=="__main__":
    names=[n for n in Maintenance.__dict__ if n.startswith("test_")]
    raise SystemExit(0 if unittest.TextTestRunner(verbosity=2).run(unittest.TestSuite([Maintenance(n) for n in names])).wasSuccessful() else 1)
