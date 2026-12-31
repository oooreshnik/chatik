"""Independent adversarial tests for timeout hotfix. Offline fixtures only."""
import json
import unittest
from unittest.mock import patch
import os
from app import geoip_probe as probe
from test_timeout_renewal import TimeoutRenewal
import test_manual as m

PROXY={"type":"http","host":"8.8.4.4","port":8080,"login":"fixture","password":"fixture"}

class DeadlineOrdering(unittest.TestCase):
    def run_late(self,kind):
        def runner(_cfg,endpoint,_budget):
            i=probe.ENDPOINTS.index(endpoint)
            if kind=="tls":return "TLS_ERROR",b""
            if kind=="407":return "TRANSPORT_ERROR",probe.TRAILER+b"000:407\n"
            data={"ip":"8.8.8.8" if i==0 or kind=="same" else "9.9.9.9"}
            data.update({"country":"NL"} if i==0 else {"success":True,"country_code":"NL"})
            return "OK",json.dumps(data).encode()+probe.TRAILER+b"200:200\n"
        times=[100,100,113] if kind in ("tls","407") else [100,100,101,101,113]
        with patch.object(probe.time,"monotonic",side_effect=times):
            return probe.probe(PROXY,"NL",_runner=runner)

    def test_typed_late_407_must_revoke_not_retain(self):
        self.assertEqual(self.run_late("407")["connection_reason"],"proxy-auth")

    def test_typed_late_tls_must_revoke_not_retain(self):
        self.assertEqual(self.run_late("tls")["connection_reason"],"tls")

    def test_typed_late_dual_egress_conflict_must_revoke(self):
        self.assertEqual(self.run_late("conflict")["connection_reason"],"egress-conflict")

    def test_two_late_matching_successes_cannot_refresh(self):
        result=self.run_late("same")
        self.assertFalse(result["connection_verified"])
        self.assertEqual(result["connection_reason"],"timeout")

    def test_known_private_dns_answer_after_deadline_is_not_soft_timeout(self):
        with patch.object(probe.time,"monotonic",side_effect=[100,100,113]):
            result=probe.probe({**PROXY,"host":"fixture.proxy.example.com"},"NL",_resolver=lambda *_:("OK",["127.0.0.1"]),_runner=lambda *_:self.fail("private endpoint reached runner"))
        self.assertEqual(result["connection_reason"],"private-ip")

class AllocationAfterCancel(TimeoutRenewal):
    def matching_candidate(self):
        pid=3
        with self.sql:
            self.sql.execute("UPDATE proxies SET host='fixture.proxy.example.com' WHERE id=?",(pid,))
            self.sql.execute("DELETE FROM proxy_geoip_current WHERE proxy_id=?",(pid,))
        def matching(proxy,country):
            def runner(_cfg,endpoint,_budget):
                i=probe.ENDPOINTS.index(endpoint)
                obj={"ip":"8.8.8.8",**({"country":country} if not i else {"success":True,"country_code":country})}
                return "OK",json.dumps(obj).encode()+probe.TRAILER+b"200:200\n"
            return probe.probe(proxy,country,_runner=runner,_resolver=lambda *_:("OK",["8.8.4.4"]))
        pos=self.admin_geo.verify_one(self.path,pid,run_probe=matching)
        self.assertTrue(pos["connection_verified"]);t=pos["checked_at"]
        return pid,t

    def test_unactivated_manual_binding_cancel_cannot_offer_retained_timeout(self):
        pid,t=self.matching_candidate()
        offer=self.req("offer",1)["route"]
        self.assertTrue(self.req("bind",route=offer)["ok"])
        # Intentionally do not validate/activate; manual rollback is still legal.
        with self.at(t+190000):
            timeout=self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("timeout"))
            self.assertTrue(self.req("cancel",route=offer)["ok"])
            row=self.sql.execute("SELECT status FROM proxies WHERE id=?",(pid,)).fetchone()
            self.assertEqual(row["status"],"free")
            self.assertFalse(timeout["retained_proof"])
            # Retained evidence must never certify a new offer after legitimate cancel.
            for policy in ("flexible","strict"):
                rows=self.req("list",region_policy=policy)["candidates"]
                self.assertNotIn(self.candidates[1]["id"],[x["id"] for x in rows],(policy,timeout["retained_proof"]))
            self.assertFalse(self.req("offer",1)["ok"])

    def test_inflight_unbound_timeout_must_not_retain_for_newly_activated_profile(self):
        pid,t=self.matching_candidate();binding=[]
        def bind_during_probe(proxy,country):
            old=self.req("offer",1)["route"]
            self.assertTrue(self.req("bind",route=old)["ok"])
            self.assertTrue(self.req("validate",route=old)["route"]["connection_verified"])
            binding.append(old)
            return self.synthetic("timeout")(proxy,country)
        with self.at(t+190000):
            result=self.admin_geo.verify_one(self.path,pid,run_probe=bind_during_probe)
            self.assertEqual(len(binding),1)
            self.assertFalse(result["retained_proof"])
            self.assertFalse(self.req("validate",route=binding[0])["route"]["connection_verified"])

    def test_bound_retained_proof_not_available_during_detach_but_exact_restore_keeps_original_deadline(self):
        pid,old,t=self.positive_bound();pins=self.pin();proof=self.proof(pid)
        endpoint=f"/v1/admin/proxies/{pid}/"
        with self.at(t+190000):
            retained=self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("timeout"));self.assertTrue(retained["retained_proof"])
            owner=dict(license_id=self.lic["id"],profile_id=self.profile,route_id=old["id"])
            pre=self.client.post(endpoint+"detach-preview",headers=self.admin,json=owner)
            self.assertEqual(pre.status_code,200);rid=pre.json()["release_id"]
            rel=self.client.post(endpoint+"detach-commit",headers=self.admin,json={**owner,"release_id":rid,"confirmation":"DETACH "+self.profile,"owner_confirmed":True,"profile_closed":True,"local_backup_confirmed":True})
            self.assertEqual(rel.status_code,200)
            view=self.admin_geo.admin_state(self.sql,pid,key=m.guard.key_from_env(),now_ms=t+190000)
            self.assertFalse(view["connection_verified"]);self.assertFalse(view["retained_proof"])
            with self.sql:
                self.sql.execute("BEGIN IMMEDIATE")
                self.assertFalse(m.db.flexible_connection_eligible(self.sql,pid))
                self.assertFalse(m.db.new_route_eligible(self.sql,pid,"NL"))
            self.assertFalse(self.req("validate",route=old)["ok"])
            back=self.client.post(endpoint+"detach-restore",headers=self.admin,json={"release_id":rid,"confirmation":"RESTORE "+self.profile,"owner_confirmed":True})
            self.assertEqual(back.status_code,200);self.assertEqual(self.pin(),pins)
            view=self.admin_geo.admin_state(self.sql,pid,key=m.guard.key_from_env(),now_ms=t+190000)
            # An exact restore also cannot replay timeout-retained proof; a
            # fresh successful probe is needed after any binding transition.
            self.assertFalse(view["connection_verified"]);self.assertFalse(view["retained_proof"])
            self.assertEqual(view["checked_at"],t)
            self.assertEqual(view["proof_valid_until"],t+300000)
            self.assertEqual(self.proof(pid),proof)
        with self.at(t+300001):
            self.assertFalse(self.req("validate",route=old)["route"]["connection_verified"])

    def test_retired_restored_same_pin_during_probe_cannot_retain_prior(self):
        pid,old,t=self.positive_bound();pins=self.pin()
        endpoint=f"/v1/admin/proxies/{pid}/"
        def release_restore_during_probe(proxy,country):
            owner=dict(license_id=self.lic["id"],profile_id=self.profile,route_id=old["id"])
            pre=self.client.post(endpoint+"detach-preview",headers=self.admin,json=owner)
            self.assertEqual(pre.status_code,200);rid=pre.json()["release_id"]
            self.assertEqual(self.client.post(endpoint+"detach-commit",headers=self.admin,json={**owner,"release_id":rid,
                "confirmation":"DETACH "+self.profile,"owner_confirmed":True,"profile_closed":True,"local_backup_confirmed":True}).status_code,200)
            self.assertEqual(self.client.post(endpoint+"detach-restore",headers=self.admin,json={"release_id":rid,
                "confirmation":"RESTORE "+self.profile,"owner_confirmed":True}).status_code,200)
            self.assertEqual(self.pin(),pins)
            return self.synthetic("timeout")(proxy,country)
        with self.at(t+190000):
            result=self.admin_geo.verify_one(self.path,pid,run_probe=release_restore_during_probe)
            self.assertFalse(result["retained_proof"])
            self.assertFalse(result["connection_verified"])
            self.assertFalse(self.req("validate",route=old)["route"]["connection_verified"])
        self.assertEqual(self.pin(),pins)

    def test_strict_new_eligibility_denied_while_flex_retained(self):
        pid,t=self.matching_candidate()
        old=self.req("offer",1)["route"]
        self.assertTrue(self.req("bind",route=old)["ok"])
        self.assertTrue(self.req("validate",route=old)["ok"])
        with self.at(t+190000):
            result=self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("timeout"))
            self.assertTrue(result["retained_proof"])
            with self.sql:
                self.sql.execute("BEGIN IMMEDIATE")
                self.assertTrue(m.db.flexible_connection_eligible(self.sql,pid))
                self.assertFalse(m.db.new_route_eligible(self.sql,pid,"NL"))
            # Even an operator/lifecycle transition returning the row to free
            # cannot reuse this retained proof. This is a synthetic adversarial
            # mutation only, not a supported detach path.
            with self.sql:
                self.sql.execute("DELETE FROM pro_manual_offers WHERE route_id=?",(old["id"],))
                self.sql.execute("DELETE FROM pro_routes WHERE route_id=?",(old["id"],))
                self.sql.execute("UPDATE proxies SET status='free' WHERE id=?",(pid,))
            with self.sql:
                self.sql.execute("BEGIN IMMEDIATE")
                self.assertFalse(m.db.flexible_connection_eligible(self.sql,pid))
                self.assertFalse(m.db.new_route_eligible(self.sql,pid,"NL"))
            self.assertNotIn(self.candidates[1]["id"],[c["id"] for c in self.req("list")["candidates"]])
            self.assertFalse(self.req("offer",1)["ok"])

    def test_hard_negative_older_start_after_retained_attempt_revokes(self):
        pid,old,t=self.positive_bound();pins=self.pin()
        with self.at(t+250000):
            self.assertTrue(self.admin_geo.verify_one(self.path,pid,run_probe=self.synthetic("timeout"))["retained_proof"])
        def late_hard(proxy,country):
            r=self.synthetic("auth")(proxy,country)
            return {**r,"started_at":t+210000,"checked_at":t+260000,"expires_at":t+260000}
        with self.at(t+281000):
            result=self.admin_geo.verify_one(self.path,pid,run_probe=late_hard)
            self.assertFalse(result["retained_proof"]);self.assertFalse(result["connection_verified"])
            self.assertEqual(result["connection_reason"],"proxy-auth")
            self.assertFalse(self.req("validate",route=old)["route"]["connection_verified"])
        self.assertEqual(self.pin(),pins)

if __name__=="__main__":
    names=[n for n in AllocationAfterCancel.__dict__ if n.startswith("test_")]
    suite=unittest.TestSuite([unittest.defaultTestLoader.loadTestsFromTestCase(DeadlineOrdering),
                              *[AllocationAfterCancel(n) for n in names]])
    with patch.dict(os.environ,NEST_ROUTE_MAINTENANCE="1"):
        raise SystemExit(0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1)
