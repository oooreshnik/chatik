"""Run from the patched HF3 test directory containing test_manual.py.
Uses its isolated SQLite and FastAPI TestClient only. No actual network calls.
"""
import json
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path.cwd()))
from test_manual import Manual


def main():
    Manual.setUpClass()
    case = Manual()
    try:
        case.setUp()
        with subprocess.Popen(["node", str(Path(__file__).with_suffix(".cjs"))],
                              encoding="utf-8", stdin=subprocess.PIPE, stdout=subprocess.PIPE) as node:
            try:
                for line in node.stdout:
                    request = json.loads(line)
                    if request.pop("key", None) != "fixture":
                        raise RuntimeError("Unexpected client key")
                    response = case.call(**request, key=case.base["key"])
                    node.stdin.write(json.dumps(response) + "\n")
                    node.stdin.flush()
                if node.wait(timeout=10):
                    raise RuntimeError("Client verification failed")
            finally:
                if node.poll() is None:
                    node.kill()
        print("PASS Node licensing + onboarding + isolated FastAPI, SQLite, registry and cold validation")
    finally:
        case.doCleanups()
        Manual.doClassCleanups()


if __name__ == "__main__":
    main()
