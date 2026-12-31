"""2.6 transient renewal tests using actual probe parser with synthetic wire.
No live network, database, keys or provider data.
"""
import json
import os
import time
import unittest
from contextlib import closing
from unittest.mock import patch, Mock

import test_manual as m

class TimeoutRenewal(m.Manual):
    def setUp(self):
        with closing(m.db.connect(self.path)) as conn,conn:
            conn.execute("DELETE FROM pro_route_maintenance")
        super().setUp()
        flags=patch.dict(os.environ,NEST_GEOIP_TIMEOUT_RETENTION="1")
        flags.start();self.addCleanup(flags.stop)
        from app import geoip_probe
        self.probe=geoip_probe
        self.admin_geo=m.api.geoip_admin
        self.admin_geo._recent.clear()

    def synthetic(self,kind):
        def runner(config,endpoint,budget):
            i=self.probe.ENDPOINTS.index(endpoint)
            if kind=="timeout":return "TIMEOUT",b""
            if kind=="tls":return "TLS_ERROR",b""
            code=407 if kind=="auth" else 200
            ip="9.9.9.9" if kind=="conflict_ip" and i else "8.8.8.8"
            country="FR" if i else "CZ"
            body=dict(ip=ip,**({"country":country} if not i else {"success":True,"country_code":country}))
            return ("OK" if code==200 else "TRANSPORT_ERROR",
                    json.dumps(body).encode()+self.probe.TRAILER+f"{code:03}:{code:03}\n".encode())
        def resolver(*_):
            return "OK",["127.0.0.1" if kind=="private" else "8.8.4.4"]
        return lambda proxy,declared:self.probe.probe(proxy,declared,_runner=runner,_resolver=resolver)

    def positive_bound(self):
        pid=3
        with self.sql:
            self.sql.execute("UPDATE proxies SET host='fixture.proxy.example.com' WHERE id=?",(pid,))
            self.sql.execute("DELETE FROM proxy_geoip_current WHERE proxy_id=?",(pid,))
        good=self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("positive"))
        self.assertTrue(good["connection_verified"])
        self.assertEqual(good["geo_status"],"country_conflict")
        self.assertIsNone(good["observed_country"])
        old=self.req("offer",1)["route"]
        self.assertTrue(self.req("bind",route=old)["ok"])
        self.assertTrue(self.req("validate",route=old)["route"]["connection_verified"])
        return pid,old,good["checked_at"]

    def at(self,t):
        return patch.object(time,"time_ns",return_value=t*1_000_000)

    def proof(self,pid):
        return tuple(self.sql.execute("SELECT * FROM proxy_geoip_current WHERE proxy_id=?",(pid,)).fetchone())

    def pin(self):
        return [tuple(r) for r in self.sql.execute("SELECT * FROM pro_routes ORDER BY license_id,slot")]

    def test_timeout_keeps_original_proof_then_expires_and_recovers(self):
        pid,old,t0=self.positive_bound()
        proof=self.proof(pid);pins=self.pin()
        with self.at(t0+190_000):
            result=self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("timeout"))
            self.assertTrue(result["retained_proof"])
            self.assertTrue(result["connection_verified"])
            self.assertEqual(result["checked_at"],t0)
            self.assertEqual(result["proof_valid_until"],t0+300_000)
            self.assertEqual(result["last_attempt"]["state"],"timeout")
            self.assertEqual(result["last_attempt"]["reason"],"timeout")
            self.assertEqual(result["last_attempt"]["checked_at"],t0+190_000)
            self.assertEqual(result["last_attempt"]["retry_after"],t0+220_000)
            self.assertEqual(self.proof(pid),proof)
            self.assertTrue(self.req("validate",route=old)["route"]["connection_verified"])
            admin=self.client.get("/v1/admin/proxies",headers=self.admin).json()
            visible=next(x for x in admin if x["id"]==pid)["verification"]
            self.assertEqual(visible["last_attempt"],result["last_attempt"])
            self.assertTrue(visible["retained_proof"])
        with self.at(t0+195_000):
            never=Mock(side_effect=AssertionError("cooldown must not call"))
            again=self.admin_geo.verify_one(self.path,pid,run_probe=never)
            never.assert_not_called()
            self.assertTrue(again["retained_proof"])
            self.assertEqual(again["checked_at"],t0)
        with self.at(t0+250_000):
            result=self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("timeout"))
            self.assertEqual(result["last_attempt"]["retry_after"],t0+310_000)
            self.assertEqual(self.proof(pid),proof)
            self.assertTrue(self.req("validate",route=old)["route"]["connection_verified"])
        with self.at(t0+301_000):
            self.assertFalse(self.req("validate",route=old)["route"]["connection_verified"])
            view=self.admin_geo.admin_state(self.sql,pid,key=m.guard.key_from_env(),now_ms=t0+301_000)
            self.assertFalse(view["connection_verified"])
            self.assertFalse(view["retained_proof"])
            self.assertEqual(view["checked_at"],t0)
            self.assertEqual(view["last_attempt"]["state"],"timeout")
        with self.at(t0+311_000):
            result=self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("timeout"))
            self.assertFalse(result["connection_verified"])
            self.assertFalse(result["retained_proof"])
            self.assertEqual(result["last_attempt"]["retry_after"],t0+431_000)
        with self.at(t0+432_000):
            result=self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("positive"))
            self.assertTrue(result["connection_verified"])
            self.assertEqual(result["last_attempt"]["state"],"positive")
            self.assertEqual(result["checked_at"],t0+432_000)
            self.assertTrue(self.req("validate",route=old)["route"]["connection_verified"])
        self.assertEqual(self.pin(),pins)
        self.assertEqual(self.call(**self.base)["route"]["id"],self.pid)

    def test_feature_default_off_does_not_create_retention(self):
        pid,old,t0=self.positive_bound()
        with patch.dict(os.environ,{},clear=False):
            os.environ.pop("NEST_GEOIP_TIMEOUT_RETENTION",None)
            self.assertFalse(self.admin_geo.retention_enabled())
            caps=self.client.get("/v1/admin/proxies/verification-capabilities",headers=self.admin).json()
            self.assertFalse(caps["geoip_timeout_retention"])
            with self.at(t0+190_000):
                result=self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("timeout"))
                self.assertFalse(result["retained_proof"])
                self.assertFalse(result["connection_verified"])
                self.assertFalse(self.req("validate",route=old)["route"]["connection_verified"])

    def test_feature_off_revokes_existing_retention_without_timestamp_or_pin_rewrite(self):
        pid,old,t0=self.positive_bound()
        proof=self.proof(pid);pins=self.pin()
        with self.at(t0+190_000):
            self.assertTrue(self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("timeout"))["retained_proof"])
            self.assertTrue(self.req("validate",route=old)["route"]["connection_verified"])
            self.assertTrue(self.client.get("/v1/admin/proxies/verification-capabilities",headers=self.admin).json()["geoip_timeout_retention"])
        with self.at(t0+200_000),patch.dict(os.environ,NEST_GEOIP_TIMEOUT_RETENTION="0"):
            self.assertFalse(self.admin_geo.retention_enabled())
            self.assertFalse(self.req("validate",route=old)["route"]["connection_verified"])
            view=self.admin_geo.admin_state(self.sql,pid,key=m.guard.key_from_env(),now_ms=t0+200_000)
            self.assertFalse(view["retained_proof"]);self.assertFalse(view["connection_verified"])
            self.assertEqual(self.proof(pid),proof);self.assertEqual(self.pin(),pins)

    def hard_failure(self,kind,reason):
        pid,old,t0=self.positive_bound();pins=self.pin()
        with self.at(t0+190_000):
            self.assertTrue(self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("timeout"))["retained_proof"])
        with self.at(t0+221_000):
            result=self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic(kind))
            self.assertFalse(result["retained_proof"])
            self.assertFalse(result["connection_verified"])
            self.assertEqual(result["last_attempt"]["state"],"negative")
            self.assertEqual(result["last_attempt"]["reason"],reason)
            self.assertFalse(self.req("validate",route=old)["route"]["connection_verified"])
        self.assertEqual(self.pin(),pins)

    def test_407_invalidates_immediately(self):self.hard_failure("auth","proxy-auth")
    def test_disagreeing_egress_invalidates_immediately(self):self.hard_failure("conflict_ip","egress-conflict")
    def test_private_proxy_invalidates_immediately(self):self.hard_failure("private","private-ip")
    def test_tls_failure_invalidates_immediately(self):self.hard_failure("tls","tls")

    def test_endpoint_mutation_during_timeout_never_retains(self):
        pid,old,t0=self.positive_bound();pins=self.pin()
        def changed_proxy(proxy,country):
            with closing(m.db.connect(self.path)) as cn,cn:
                cn.execute("UPDATE proxies SET port=8443 WHERE id=?",(pid,))
            return self.synthetic("timeout")(proxy,country)
        with self.at(t0+190_000):
            result=self.admin_geo.verify_one(self.path,pid,run_probe=changed_proxy)
            self.assertFalse(result["connection_verified"])
            self.assertFalse(result["retained_proof"])
            self.assertEqual(result["connection_reason"],"route-changed")
            self.assertIsNone(result["last_attempt"])
            denied=self.req("validate",route=old)
            self.assertFalse(denied["ok"])
            self.assertEqual(denied["error"],"SECOND_INVALID")
        self.assertEqual(self.pin(),pins)

    def test_unbound_candidate_and_primary_never_retain_timeout(self):
        for pid in (1,3):
            with self.sql:
                self.sql.execute("UPDATE proxies SET host=? WHERE id=?",(f"fixture{pid}.example.com",pid))
                self.sql.execute("DELETE FROM proxy_geoip_current WHERE proxy_id=?",(pid,))
            pos=self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("positive"))
            self.assertTrue(pos["connection_verified"])
            with self.at(pos["checked_at"]+190_000):
                result=self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("timeout"))
                self.assertFalse(result["retained_proof"])
                self.assertFalse(result["connection_verified"])
                self.assertEqual(result["last_attempt"]["state"],"timeout")
        self.assertEqual(self.call(**self.base)["route"]["id"],self.pid)
        self.assertNotIn(self.candidates[1]["id"],[c["id"] for c in self.req("list")["candidates"]])

    def test_worker_prioritizes_bound_timeout_after_backoff(self):
        pid,old,t0=self.positive_bound()
        with self.at(t0+190_000):
            self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("timeout"))
        for t,expected in ((t0+195_000,False),(t0+221_000,True)):
            with self.at(t),patch.object(self.admin_geo._stop,"wait",side_effect=[False,True]),patch.object(self.admin_geo,"verify_batch") as batch:
                self.admin_geo._cycle(self.path)
            ids=batch.call_args.args[1]
            self.assertEqual(pid in ids,expected)
            if expected:self.assertEqual(ids[0],pid)

if __name__=="__main__":
    names=[n for n in TimeoutRenewal.__dict__ if n.startswith("test_")]
    raise SystemExit(0 if unittest.TextTestRunner(verbosity=2).run(unittest.TestSuite([TimeoutRenewal(n) for n in names])).wasSuccessful() else 1)
