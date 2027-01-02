"""Run in a separate process from the patched HF3 backend directory. No real I/O."""
import os
import secrets
import sys
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

if "app.main" in sys.modules:
    raise RuntimeError("Run as a standalone test, never import an existing backend session")


class Manual(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        global db, guard, routes, manual, api
        fd, cls.path = tempfile.mkstemp(dir=Path.cwd(), suffix=".sqlite")
        os.close(fd)
        cls.addClassCleanup(Path(cls.path).unlink)
        cls.admin = {"X-Admin-Key": secrets.token_hex(24)}
        env = patch.dict(os.environ, NEST_DB_PATH=cls.path, NEST_ENV="test", NEST_GEOIP_AUTO="0",
                         NEST_ENCRYPTION_KEY=Fernet.generate_key().decode(), NEST_FLEXIBLE_SECONDARY="1",
                         NEST_ADMIN_KEY=cls.admin["X-Admin-Key"], NEST_MANUAL_SECONDARY="1")
        env.start()
        cls.addClassCleanup(env.stop)
        from app import db, geoip_guard as guard, pro_routes as routes, manual_routes as manual, main as api
        cls.addClassCleanup(api._db.close)
        cls.client = TestClient(api.app)
        cls.addClassCleanup(cls.client.close)

    def setUp(self):
        api._validate_hits.clear()
        self.sql = db.connect(self.path)
        self.addCleanup(self.sql.close)
        with self.sql:
            for table in ("pro_manual_offers", "pro_candidates", "pro_routes", "proxy_geoip_current",
                          "proxies", "devices", "licenses", "events"):
                self.sql.execute(f"DELETE FROM {table}")
        routes.install(self.sql)
        self.lic = db.create_license(self.sql, country="SG", plan="pro")
        self.profile = str(uuid4())
        self.base = dict(route_protocol=2, key=self.lic["key"], hwid="desktop")
        self.add("SG")
        first = self.call(**self.base)
        self.assertTrue(first["route"]["manual_secondary_available"])
        self.pid = first["route"]["id"]
        self.add("DE", "NL")
        self.add("NL")
        self.add("DE", None)
        self.candidates = self.req("list")["candidates"]

    def add(self, country, observed="ok"):
        pid = db.import_proxies(self.sql, [dict(country=country, type="http", host=f"{uuid4()}.invalid",
            port=8080, login="private.login", password="private.password")], return_ids=True)[0]
        if country != "SG":
            manual.configure(self.sql, pid, action="publish", name=f"Европа {pid}", license_id=self.lic["id"])
        with self.sql:
            self.sql.execute("UPDATE proxies SET status='free' WHERE id=?", (pid,))
        self.record(pid, country if observed == "ok" else observed)
        return pid

    def record(self, pid, observed, age=0):
        with self.sql:
            self.sql.execute("BEGIN IMMEDIATE")
            row = self.sql.execute("SELECT * FROM proxies WHERE id=?", (pid,)).fetchone()
            checked = time.time_ns() // 1_000_000 - age
            key = guard.key_from_env()
            self.assertTrue(row["password"].startswith("fernet:"))
            self.assertTrue(guard.record(self.sql, proxy_id=pid, captured_tag=guard.endpoint_tag(row, key),
                vendor_country=row["country"], observed_country=observed, source="ipinfo+ipwhois",
                started_at=checked-1, checked_at=checked, expires_at=checked+600000, key=key,
                failure_reason=None if observed else "missing-country",
                connection_verified=True, now_ms=manual.now_ms()))

    def call(self, **body):
        r = self.client.post("/v1/license/validate", json=body)
        self.assertEqual(r.status_code, 200)
        return r.json()

    def req(self, action, index=None, route=None, **extra):
        data = dict(self.base, profile_id=self.profile, primary_id=self.pid, region_policy="flexible",
                    route_action=action, accept_region_warning=action == "bind")
        if index is not None:
            data["candidate_id"] = self.candidates[index]["id"]
        if route:
            data["route_id"] = route["id"]
            if action != "validate":
                data.update(candidate_id=route["candidate_id"], offer_id=route["offer_id"])
        data.update(extra)
        return self.call(**data)

    def test_list_acl_wire(self):
        self.assertEqual(len(self.candidates), 3)
        for item in self.candidates:
            self.assertEqual(set(item), {"id","name","country","protocol"})
        self.assertEqual(set(self.req("list")), {"ok", "candidates"})
        self.assertEqual([x["country"] for x in self.req("list", region_policy="strict")["candidates"]], ["NL"])
        self.assertEqual(self.req("list", hwid="foreign")["error"], "DEVICE_MISMATCH")
        self.assertEqual(self.req("list", primary_id=str(uuid4()))["error"], "ACCOUNT_CHANGED")
        self.assertFalse(self.req("offer", candidate_id=str(uuid4()))["ok"])
        self.assertFalse(self.req("offer", 1, route_protocol=1)["ok"])
        with patch.dict(os.environ, NEST_MANUAL_SECONDARY="0"):
            self.assertEqual(self.req("list")["error"], "MANUAL_DISABLED")
        other = db.create_license(self.sql, country="SG", plan="pro")
        self.add("SG")
        pin = self.call(**dict(self.base, key=other["key"]))["route"]["id"]
        self.assertEqual(self.req("list", key=other["key"], primary_id=pin)["candidates"], [])
        self.assertFalse(self.req("offer", 1, key=other["key"], primary_id=pin)["ok"])
        with self.sql:
            self.sql.execute("UPDATE licenses SET status='disabled' WHERE id=?", (self.lic["id"],))
        self.assertEqual(self.req("offer", 0)["error"], "KEY_DISABLED")

    def test_switch_rollback(self):
        route = self.req("offer", 0)["route"]
        self.assertEqual(route, self.req("offer", 0)["route"])
        self.assertEqual(route["geo_status"], "country_mismatch")
        self.assertEqual(route["observed_country"], "NL")
        self.assertEqual(route["country"], "DE")
        new = self.req("offer", 2)["route"]
        self.assertEqual(new["geo_status"], "unknown")
        self.assertFalse(self.req("bind", route=route)["ok"])
        self.assertFalse(self.req("cancel", route=route)["ok"])
        self.assertFalse(self.req("bind", route=new, accept_region_warning=False)["ok"])
        self.assertTrue(self.req("bind", route=new)["route"]["bound"])
        self.assertTrue(self.req("cancel", route=new)["ok"])
        self.assertTrue(self.req("cancel", route=new)["ok"])
        self.assertFalse(self.req("validate", route=new)["ok"])
        self.assertEqual(self.call(**self.base)["route"]["id"], self.pid)

    def test_recovery_no_unbind(self):
        offer = self.req("offer", 0)
        self.assertEqual(offer["license"]["country"], "SG")
        self.assertNotIn("key", offer["license"])
        route = offer["route"]
        self.assertFalse(self.req("validate", route=route)["ok"])
        self.assertFalse(self.req("bind", route=route, offer_id=str(uuid4()))["ok"])
        bound = self.req("bind", route=route)["route"]
        self.assertEqual(bound, self.req("bind", route=route)["route"])
        self.assertEqual(bound, self.req("offer", 0)["route"])
        routes.install(self.sql)
        confirmed = self.req("validate", route=route)["route"]
        self.assertEqual(confirmed["candidate_id"], route["candidate_id"])
        self.assertEqual(self.req("cancel", route=route)["error"], "ROLLBACK_DENIED")
        self.assertFalse(self.req("validate", route=route, region_policy="strict")["ok"])
        self.assertFalse(self.req("bind", route=route, profile_id=str(uuid4()))["ok"])
        self.assertEqual(self.call(**self.base)["route"]["id"], self.pid)
        logs = str([tuple(r) for r in self.sql.execute("SELECT type,details FROM events")])
        for marker in (route["offer_id"], route["id"], self.lic["key"], "private.", ".invalid"):
            self.assertNotIn(marker, logs)

    def test_stale_flexible_validation_preserves_recovery(self):
        route = self.req("offer", 1)["route"]
        self.assertTrue(self.req("bind", route=route)["ok"])
        with self.sql:
            self.sql.execute("UPDATE proxy_geoip_current SET checked_at=checked_at-301000, started_at=started_at-301000 WHERE proxy_id=3")
        for action in ("validate", "bind", "offer"):
            result = self.req(action, 1) if action == "offer" else self.req(action, route=route)
            self.assertFalse(result["ok"])
            self.assertEqual(result["error"], "SECOND_UNVERIFIED")
            self.assertNotIn("proxy", result)
        self.assertIsNone(self.sql.execute("SELECT activated FROM pro_manual_offers").fetchone()[0])
        self.record(3, "NL")
        self.assertEqual(self.req("offer", 1)["route"]["id"], route["id"])
        self.assertTrue(self.req("cancel", route=route)["ok"])
        self.assertTrue(self.req("cancel", route=route)["ok"])
        self.assertEqual(self.call(**self.base)["route"]["id"], self.pid)

    def test_reenable_requires_a_new_probe_even_if_recent(self):
        def toggle():
            for action in ("disable", "enable"):
                manual.configure(self.sql, 3, action=action)
            self.assertNotIn(self.candidates[1], self.req("list")["candidates"])

        def verified(*_):
            now = manual.now_ms()
            return dict(status="verified", source="ipinfo+ipwhois", observed_country="NL",
                        checked_at=now, started_at=now-1, expires_at=now+600000, connection_verified=True)

        def delayed(*args):
            toggle()
            return verified(*args)

        toggle()
        with self.assertRaises(api.geoip_admin.Unavailable):
            api.geoip_admin.verify_one(self.path, 3, run_probe=delayed)
        self.assertNotIn(self.candidates[1], self.req("list")["candidates"])
        with patch.object(api.geoip_admin, "probe", side_effect=verified) as probe:
            api.geoip_admin.verify_one(self.path, 3, run_probe=probe)
            probe.assert_called_once()
        self.assertIn(self.candidates[1], self.req("list")["candidates"])

    def test_expiry_revocation(self):
        route = self.req("offer", 1)["route"]
        with patch.object(manual, "now_ms", return_value=manual.now_ms()+301000):
            self.assertEqual(self.req("bind", route=route)["error"], "OFFER_EXPIRED")
        new = self.req("offer", 1)["route"]
        self.assertNotEqual(new["id"], route["id"])
        with self.sql:
            self.sql.execute("UPDATE proxies SET port=8443 WHERE id=3")
        self.assertFalse(self.req("bind", route=new)["ok"])
        self.record(3, "NL")
        self.assertEqual(self.req("bind", route=new)["error"], "OFFER_EXPIRED")
        self.assertTrue(self.req("cancel", route=new)["ok"])
        new = self.req("offer", 1)["route"]
        self.assertTrue(self.req("bind", route=new)["ok"])
        with patch.object(manual, "now_ms", return_value=manual.now_ms()+301000):
            self.assertEqual(self.req("cancel", route=new)["error"], "ROLLBACK_DENIED")

    def test_race_old_client(self):
        profiles = [str(uuid4()), str(uuid4())]
        def offer(profile):
            with closing(db.connect(self.path)) as conn:
                return routes.validate(conn, self.lic["key"], "desktop", profile_id=profile,
                                       action="offer", primary_id=self.pid, region_policy="flexible",
                                       candidate_id=self.candidates[0]["id"])
        with ThreadPoolExecutor(2) as pool:
            result = list(pool.map(offer, profiles))
        self.assertEqual(sorted(bool(x["ok"]) for x in result), [False, True])
        self.assertFalse(self.req("offer", region_policy="strict")["ok"])
        i = next(i for i, x in enumerate(result) if x["ok"])
        self.assertTrue(self.req("cancel", route=result[i]["route"], profile_id=profiles[i])["ok"])
        self.add("SG")
        legacy = self.req("offer", region_policy="strict")["route"]
        self.assertEqual(legacy["country"], "SG")
        self.assertTrue(self.req("bind", route_id=legacy["id"], region_policy="strict", accept_region_warning=False)["ok"])
        self.assertTrue(self.req("validate", route_id=legacy["id"], region_policy="strict")["ok"])
        self.assertEqual(self.req("list")["error"], "OCCUPIED")

    def test_retire_legacy_reservation_only(self):
        pid = self.add("SG")
        old = self.req("offer", region_policy="strict")["route"]
        self.assertEqual(self.req("list")["error"], "OCCUPIED")
        def retire(pid, lid):
            return self.client.post(f"/v1/admin/proxies/{pid}/catalog", headers=self.admin,
                                    json={"action": "retire", "license_id": lid}).status_code
        self.assertEqual(retire(1, self.lic["id"]), 409)
        self.assertEqual(retire(pid, self.lic["id"]+1), 409)
        self.assertEqual(retire(pid, self.lic["id"]), 200)
        self.assertFalse(self.req("bind", route_id=old["id"], region_policy="strict", accept_region_warning=False)["ok"])
        self.assertEqual(len(self.req("list")["candidates"]), 3)
        new = self.req("offer", 1)["route"]
        self.assertTrue(self.req("bind", route=new)["ok"])
        self.assertEqual(retire(3, self.lic["id"]), 409)
        self.assertEqual(self.call(**self.base)["route"]["id"], self.pid)

    def test_grant_lock_and_stale(self):
        route = self.req("offer", 1)["route"]
        self.assertTrue(self.req("cancel", route=route)["ok"])
        other = db.create_license(self.sql, country="SG", plan="pro")
        with self.assertRaises(ValueError):
            manual.configure(self.sql, 3, name="New", license_id=other["id"], action="publish")
        with self.sql:
            self.sql.execute("UPDATE proxy_geoip_current SET checked_at=checked_at-300001, started_at=started_at-300001 WHERE proxy_id=3")
        self.assertEqual(self.req("offer", 1)["error"], "CANDIDATE_UNAVAILABLE")

    def test_worker_keeps_bound_flex_proof_fresh_when_manual_disabled(self):
        offer = self.req("offer", 1)["route"]
        self.assertTrue(self.req("bind", route=offer)["ok"])
        self.assertTrue(self.req("validate", route=offer)["ok"])
        with self.sql:
            self.sql.execute("UPDATE proxy_geoip_current SET checked_at=checked_at-181000, started_at=started_at-181000 WHERE proxy_id=3")
        with patch.dict(os.environ, NEST_MANUAL_SECONDARY="0"), \
                patch.object(api.geoip_admin._stop, "wait", side_effect=[False, True]), \
                patch.object(api.geoip_admin, "verify_batch") as verify:
            api.geoip_admin._cycle(self.path)
        verify.assert_called_once()
        self.assertIn(3, verify.call_args.args[1])
        with patch.dict(os.environ, NEST_MANUAL_SECONDARY="0"):
            self.assertFalse(self.call(**self.base)["route"]["manual_secondary_available"])
            self.assertEqual(self.req("list")["error"], "OCCUPIED")

    def test_fr_catalog_geo_disagreement(self):
        # The seller country stays FR. Trusted probes may agree on another
        # country or disagree on geography while agreeing on public egress.
        # Neither condition permits a strict offer or a foreign device.
        import json
        from app import geoip_probe
        for country_pair, observed, geo_status in (
            (("CZ", "CZ"), "CZ", "country_mismatch"),
            (("CZ", "FR"), None, "country_conflict"),
        ):
            with self.subTest(country_pair=country_pair):
                import_body = dict(proxies=[dict(host=f"{uuid4()}.proxy-fixture.example.com", country="FR",
                    port=8080, type="http", login="fixture", password="fixture")],
                    catalog=dict(action="publish", name="France", license_id=self.lic["id"]))
                with patch.object(api.geoip_admin, "verify_batch") as verify:
                    self.assertEqual(self.client.post("/v1/admin/proxies/import", json=import_body).status_code, 401)
                    response = self.client.post("/v1/admin/proxies/import", json=import_body, headers=self.admin)
                    self.assertEqual(response.status_code, 200)
                    pid = response.json()["proxy_ids"][0]
                    verify.assert_called_once()
                self.assertEqual(self.sql.execute("SELECT status FROM proxies WHERE id=?", (pid,)).fetchone()[0], "quarantined")
                before = self.req("list")["candidates"]
                self.assertFalse(any(c["country"]=="FR" and c["name"]=="France" for c in before if c["id"] not in {x["id"] for x in self.candidates}))
                def runner(config, endpoint, budget):
                    i = geoip_probe.ENDPOINTS.index(endpoint)
                    body = dict(ip="8.8.8.8", **({"country":country_pair[i]} if i==0 else
                                                {"success":True,"country_code":country_pair[i]}))
                    return "OK", json.dumps(body).encode() + geoip_probe.TRAILER + b"200:200\n"
                def synthetic_probe(proxy, declared):
                    return geoip_probe.probe(proxy, declared, _runner=runner,
                        _resolver=lambda *_: ("OK", ["8.8.4.4"]))
                state = api.geoip_admin.verify_one(self.path, pid, run_probe=synthetic_probe)
                self.assertTrue(state["connection_verified"])
                self.assertEqual(state["geo_status"], geo_status)
                self.assertEqual(state["observed_country"], observed)
                self.assertEqual(state["declared_country"], "FR")
                cid = self.sql.execute("SELECT candidate_id FROM pro_candidates WHERE proxy_id=?", (pid,)).fetchone()[0]
                self.assertNotIn(cid, [c["id"] for c in self.req("list",region_policy="strict")["candidates"]])
                self.assertIn(cid, [c["id"] for c in self.req("list")["candidates"]])
                self.assertFalse(self.req("offer",candidate_id=cid,hwid="foreign")["ok"])
                self.assertFalse(self.req("offer",candidate_id=cid,region_policy="strict")["ok"])
                response = self.req("offer",candidate_id=cid)
                offered = response["route"]
                self.assertEqual(response["license"]["country"], "SG")
                self.assertEqual(offered["country"], "FR")
                self.assertEqual(offered["observed_country"], observed)
                self.assertEqual(offered["geo_status"], geo_status)
                self.assertFalse(self.req("bind",route=offered,accept_region_warning=False)["ok"])
                self.assertTrue(self.req("bind",route=offered)["route"]["bound"])
                self.assertTrue(self.req("cancel",route=offered)["ok"])
                self.assertEqual(self.call(**self.base)["route"]["id"],self.pid)
                # Disable this unbound grant; subsequent probes cannot promote
                # it. Operationally hold routes that fail the actual service
                # check out of active inventory until retested.
                self.assertEqual(self.client.post(f"/v1/admin/proxies/{pid}/catalog",
                    json={"action":"disable"},headers=self.admin).status_code, 200)
                with self.assertRaises(api.geoip_admin.Unavailable):
                    api.geoip_admin.verify_one(self.path,pid,run_probe=synthetic_probe)
                self.assertNotIn(cid,[c["id"] for c in self.req("list")["candidates"]])
                self.assertEqual(self.sql.execute("SELECT country,status FROM proxies WHERE id=?",(pid,)).fetchone()["country"],"FR")

    def test_fr_cz_legacy_primary(self):
        for country, timezone, locale in (("FR","Europe/Paris","fr_FR"),("CZ","Europe/Prague","cs_CZ")):
            with self.subTest(country=country):
                lic = db.create_license(self.sql,country=country,plan="pro")
                pid = db.import_proxies(self.sql,[dict(country=country,type="http",
                    host=f"{uuid4()}.invalid",port=8080,login="fixture",password="fixture")],return_ids=True)[0]
                with self.sql:
                    self.sql.execute("UPDATE proxies SET status='free' WHERE id=?",(pid,))
                self.record(pid,country)
                legacy = self.call(key=lic["key"],hwid="desktop",route_protocol=1)
                self.assertTrue(legacy["ok"])
                self.assertEqual(legacy["license"]["country"],country)
                self.assertEqual(legacy["profile"]["timezone"],timezone)
                self.assertEqual(legacy["profile"]["locale"],locale)
                current = self.call(key=lic["key"],hwid="desktop",route_protocol=2)
                self.assertTrue(current["ok"])
                self.assertEqual(current["route"]["country"],country)
        self.assertEqual(self.call(**self.base)["route"]["id"],self.pid)

    def test_admin(self):
        endpoint = "/v1/admin/proxies/3/catalog"
        def action(op, **extra):
            return self.client.post(endpoint, json=dict(action=op, **extra), headers=self.admin)
        self.assertEqual(self.client.post(endpoint, json=dict(action="disable")).status_code, 401)
        self.assertEqual(action("disable").status_code, 200)
        self.assertFalse(self.req("offer", 1)["ok"])
        self.assertEqual(action("enable").status_code, 200)
        self.assertFalse(self.req("offer", 1)["ok"])
        self.assertEqual(action("publish", name="<img>", license_id=self.lic["id"]).status_code, 422)
        self.assertEqual(action("publish", name="Берлин", license_id=self.lic["id"]).status_code, 200)
        self.assertTrue(self.req("offer", 0)["ok"])
        self.assertEqual(self.client.post(endpoint.replace("/3/", "/2/"), json=dict(action="disable"),
                                          headers=self.admin).status_code, 409)
        imported = dict(proxies=[dict(host="test.invalid", country="NL", port=8080, type="http")],
                        catalog=dict(action="publish", name="Амстердам", license_id=self.lic["id"]))
        with patch.object(api.geoip_admin, "verify_batch") as verify:
            r = self.client.post("/v1/admin/proxies/import", json=imported, headers=self.admin)
            self.assertEqual(r.status_code, 200)
            verify.assert_called_once()
            imported["catalog"]["license_id"] = 9999
            self.assertEqual(self.client.post("/v1/admin/proxies/import", json=imported, headers=self.admin).status_code, 422)
        view = self.client.get("/v1/admin/proxies", headers=self.admin).json()
        self.assertEqual(len(view), 5)
        self.assertEqual(view[0]["catalog"]["name"], "Амстердам")
        self.assertEqual(view[-2]["catalog"]["state"], "reserved")
        self.assertNotIn("private.", str(view))
        self.assertNotIn(".invalid", str(view))


if __name__ == "__main__":
    unittest.main(verbosity=2)
