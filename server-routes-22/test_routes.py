"""Isolated QA against the read-only local legacy db.py, never app.main or production."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
from types import SimpleNamespace
import ast
import re
import importlib.util
import json
import os
import sys
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "nestdesk" / "backend"))
sys.dont_write_bytecode = True
os.environ.pop("NEST_ENCRYPTION_KEY", None)
os.environ["NEST_ENV"] = "test"
from app import db as legacy

spec = importlib.util.spec_from_file_location("app.pro_routes", HERE / "pro_routes.py")
routes = importlib.util.module_from_spec(spec)
spec.loader.exec_module(routes)


def init(path, n=2):
    db = legacy.init_db(path)
    legacy.create_license(db, plan="pro", country="DE", devices_limit=1)
    with db:
        db.execute("UPDATE licenses SET key='FIXTURE-PRO'")
    legacy.import_proxies(db, [dict(type="http", host=f"proxy-{i}.invalid", port=1234,
                                    country="DE", login="internal-test", password="internal-secret")
                               for i in range(1, n + 1)])
    routes.install(db)
    return db


def request(db, profile="primary", op="validate", route=None, first=None, hwid="desktop", key="fixture-pro"):
    return routes.validate(db, key, hwid, profile_id=profile, action=op, route_id=route, primary_id=first)


class RouteTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "database.sqlite"
        self.db = init(self.path, 4)
        self.addCleanup(self.db.close)
        self.profile = str(uuid4())

    def test_handler_patch(self):
        # Check the diff against the real, read-only source. Isolate the handler
        # from FastAPI startup and from all DB/environment configuration.
        original = (Path(legacy.__file__).parent / "main.py").read_text(encoding="utf-8").splitlines(True)
        patch = (HERE / "main.py.patch").read_text(encoding="utf-8").splitlines(True)
        lines, pos = [], 0
        for line in patch[2:]:
            if line.startswith("@@"):
                offset = int(re.match(r"@@ -(\d+)", line)[1]) - 1
                lines.extend(original[pos:offset])
                pos = offset
                continue
            if line[0] in " -":
                self.assertEqual(original[pos], line[1:])
                pos += 1
            if line[0] in " +":
                lines.append(line[1:])
        source = "".join(lines + original[pos:])
        compile(source, "app/main.py", "exec")
        handler = next(node for node in ast.parse(source).body
                       if isinstance(node, ast.FunctionDef) and node.name == "validate")
        handler.decorator_list.clear()
        hits = []
        globals_ = dict(ValidateReq=object, Request=object, closing=closing, check_validate_rate=hits.append,
                        get_db=lambda: legacy.connect(self.path), dbmod=legacy, pro_routes=routes)
        exec(compile(ast.Module(body=[handler], type_ignores=[]), "isolated-handler", "exec"), globals_)
        req = SimpleNamespace(route_protocol=2, route_action="validate", profile_id="primary", key="fixture-pro",
                              hwid="desktop", route_id=None, primary_id=None, light_protocol=1)
        def call():
            return globals_["validate"](req, SimpleNamespace(client=SimpleNamespace(host="fixture")))
        first = call()
        req.route_protocol = 1
        self.assertEqual(call()["proxy"], first["proxy"])
        req.route_action, req.profile_id, req.primary_id = "offer", self.profile, first["route"]["id"]
        self.assertEqual(call()["error"], "UNSUPPORTED_ROUTE_PROTOCOL")
        req.route_protocol = 2
        second = call()
        self.assertNotEqual(second["proxy"], first["proxy"])
        self.assertFalse(second["route"]["bound"])
        self.assertEqual(hits, ["fixture"] * 4)

    def test_existing(self):
        before = legacy.validate_license(self.db, "FIXTURE-PRO", "desktop")
        first = request(self.db)
        self.assertEqual(before["proxy"], first["proxy"])
        self.assertEqual(request(self.db)["route"], first["route"])
        self.assertEqual(legacy.stats(self.db)["proxies_assigned"], 2)
        self.assertEqual(legacy.stats(self.db)["proxies_free"]["DE"], 2)
        self.assertNotIn("key", first["license"])
        self.assertEqual(request(self.db, key="invalid")["error"], "KEY_NOT_FOUND")
        self.assertEqual(request(self.db, hwid="another")["error"], "DEVICE_MISMATCH")
        second = request(self.db, self.profile, "offer", first=first["route"]["id"])
        self.assertFalse(second["route"]["bound"])
        self.assertNotEqual(second["proxy"]["host"], first["proxy"]["host"])
        self.assertEqual(request(self.db, self.profile, route=second["route"]["id"])["error"], "NO_BINDING")
        self.assertEqual(request(self.db, self.profile, "bind", str(uuid4()), first["route"]["id"])["error"], "NO_BINDING")
        self.assertEqual(request(self.db, self.profile, "offer", first=str(uuid4()))["error"], "ACCOUNT_CHANGED")
        self.assertEqual(request(self.db, self.profile, "offer", first=first["route"]["id"], hwid="another")["error"], "DEVICE_MISMATCH")

    def test_duplicate_and_exhaustion(self):
        with self.db:
            self.db.execute("UPDATE proxies SET host='PROXY-1.INVALID.',login=CAST(id AS TEXT) WHERE id>1")
        first = request(self.db)
        self.assertTrue(first["ok"])
        self.assertEqual(request(self.db, self.profile, "offer", first=first["route"]["id"])["error"], "NO_SECOND")
        self.assertEqual(legacy.stats(self.db)["proxies_assigned"], 1)
        with self.db:
            self.db.execute("UPDATE proxies SET host='proxy-2.invalid',country='US' WHERE id=2")
        self.assertEqual(request(self.db, self.profile, "offer", first=first["route"]["id"])["error"], "NO_SECOND")

    def test_primary_pin_rejects_other_license_and_route_before_inventory_or_device_registration(self):
        first = request(self.db)
        pin = first["route"]["id"]
        self.assertEqual(request(self.db, route=pin)["route"], first["route"])
        self.assertEqual(request(self.db, route=str(uuid4()))["error"], "ACCOUNT_CHANGED")
        self.assertEqual(request(self.db, route="not-a-pin")["error"], "ACCOUNT_CHANGED")
        lic = legacy.create_license(self.db, plan="pro", country="DE", devices_limit=1)
        before = legacy.stats(self.db)["proxies_assigned"]
        denied = request(self.db, route=pin, key=lic["key"], hwid="fresh-device")
        self.assertEqual(denied["error"], "ACCOUNT_CHANGED")
        self.assertNotIn("proxy", denied)
        self.assertEqual(legacy.stats(self.db)["proxies_assigned"], before)
        self.assertEqual(legacy.device_count(self.db, lic["id"]), 0)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM pro_routes WHERE license_id=?", (lic["id"],)).fetchone()[0], 0)
        light = legacy.create_license(self.db, plan="light", country="DE")
        rejected = request(self.db, route=pin, key=light["key"], hwid="fresh-device")
        self.assertEqual(rejected["error"], "PRO_REQUIRED")
        self.assertEqual(legacy.device_count(self.db, light["id"]), 0)
        self.assertEqual(legacy.stats(self.db)["proxies_assigned"], before)

    def test_legacy_allocation_respects_reserved_second_and_replacement_fails_closed(self):
        first = request(self.db)
        offer = request(self.db, self.profile, "offer", first=first["route"]["id"])
        second = request(self.db, self.profile, "bind", offer["route"]["id"], first["route"]["id"])
        other = legacy.create_license(self.db, plan="pro", country="DE", devices_limit=1)
        raw = legacy.validate_license(self.db, other["key"], "other-device")
        self.assertTrue(raw["ok"])
        self.assertNotIn(raw["proxy"]["host"], (first["proxy"]["host"], second["proxy"]["host"]))
        self.assertEqual(legacy.stats(self.db)["proxies_assigned"], 3)
        primary_proxy_id = self.db.execute("SELECT proxy_id FROM pro_routes WHERE license_id=1 AND slot=1").fetchone()[0]
        self.assertIsNotNone(legacy.replace_proxy(self.db, primary_proxy_id, 1))
        self.assertEqual(request(self.db, route=first["route"]["id"])["error"], "PRIMARY_INVALID")
        self.assertEqual(request(self.db, self.profile, route=second["route"]["id"])["error"], "PRIMARY_INVALID")
        self.assertNotEqual(legacy.validate_license(self.db, "FIXTURE-PRO", "desktop")["proxy"]["host"], second["proxy"]["host"])

    def test_expiry(self):
        first = request(self.db)["route"]["id"]
        offer = request(self.db, self.profile, "offer", first=first)
        with self.db:
            self.db.execute("UPDATE proxies SET expires_at='2000-01-01' WHERE id=2")
        self.assertEqual(request(self.db, self.profile, "bind", offer["route"]["id"], first)["error"], "SECOND_INVALID")
        self.assertEqual(request(self.db)["route"]["id"], first)
        self.assertEqual(legacy.stats(self.db)["proxies_assigned"], 2)
        with self.db:
            self.db.execute("UPDATE licenses SET expires_at='2000-01-01T00:00:00+00:00'")
        self.assertEqual(request(self.db, self.profile, "offer", first=first)["error"], "KEY_EXPIRED")

    def test_race(self):
        def activate(_):
            with closing(legacy.connect(self.path)) as db:
                return request(db)["route"]["id"]

        with ThreadPoolExecutor(max_workers=5) as pool:
            ids = set(pool.map(activate, range(10)))
            self.assertEqual(len(ids), 1)
            first = ids.pop()
            profiles = [str(uuid4()) for _ in range(10)]
            offers = [request(self.db, profile, "offer", first=first) for profile in profiles]
            self.assertEqual(len(set(o["route"]["id"] for o in offers)), 1)
            route = offers[0]["route"]["id"]

            def bind(profile):
                with closing(legacy.connect(self.path)) as db:
                    return request(db, profile, "bind", route, first)

            results = list(pool.map(bind, profiles))
        ok = [r for r in results if r["ok"]]
        self.assertEqual(len(ok), 1)
        self.assertTrue(all(r["ok"] or r["error"] == "OCCUPIED" and "proxy" not in r for r in results))
        winner = ok[0]["route"]["profile_id"]
        self.assertEqual(bind(winner), ok[0])
        self.assertEqual(request(self.db, winner, route=route), ok[0])
        self.assertEqual(request(self.db)["route"]["id"], first)
        self.assertEqual(legacy.stats(self.db)["proxies_assigned"], 2)
        self.assertEqual(legacy.device_count(self.db, 1), 1)


def bridge():
    """Only for the disconnected Electron QA. No paths or production keys accepted."""
    with closing(init(":memory:")) as db:
        for line in sys.stdin:
            payload = json.loads(line)
            assert payload["route_protocol"] == 2
            result = request(db, payload["profile_id"], payload["route_action"], payload.get("route_id"),
                             payload.get("primary_id"), payload["hwid"], payload["key"])
            print(json.dumps(result), flush=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["--bridge"]:
        bridge()
    else:
        unittest.main()
