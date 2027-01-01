"""Offline candidate packaging only; no install, publish, credentials or live device.

Explicit --check-tooling is read-only. --build requires an already available pinned
PyInstaller, Windows x64, an explicit candidate version and finalized source tests.
Each build uses a unique folder in a sibling of the repository; no existing data is
reused, overwritten, removed or copied from Dot. This does not provision ACLs,
TLS, certificates, pairing, driver, worker activation or service startup.

A candidate pin is NOT an app-trusted release: manual review, licensing, code
signing, safe Windows provisioning and physical QA remain required.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import importlib.util
import io
import json
import os
from pathlib import Path
import platform
import re
import stat
import struct
import subprocess
import sys
import uuid
import zipfile

MODULE_ID = "chatik-bridge"
PLATFORM = "win32-x64"
PROTOCOL = "chatik-v10/1"
ENTRYPOINT = "ChatikBridge.exe"
MAX_FILE = 64 * 1024 * 1024
MAX_PACKAGE = 128 * 1024 * 1024
MAX_SOURCE = 1024 * 1024
VERSION = re.compile(r"[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}-candidate\Z")
TOOL_VERSION = re.compile(r"[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}\Z")
TEST_COUNT = re.compile(rb"\bRan ([1-9][0-9]{0,4}) tests? in ")
# Explicit allowlist; never collect arbitrary source, assets, profiles, Dot, config,
# credentials, local caches, or this build script into the candidate runtime.
ENTRY_SOURCE = "bridge_dev_runtime.py"
RUNTIME_SOURCES = ("bridge_dev_runtime.py", "bridge_cli.py", "dev_crypto_provider.py",
                   "protocol.py", "service.py", "private_tls.py", "inbox.py",
                   "inbox_service_candidate.py", "protected_inbox_store.py", "control_ack_book.py",
                   "pairing_contract.py", "pairing_native.py", "usb_pair_native.py",
                   "test_protocol.py", "test_service.py", "test_inbox.py",
                   "test_protected_inbox_store.py", "test_control_ack_book.py", "test_pairing_contract.py",
                   "test_inbox_service_candidate.py", "test_usb_pair_native.py", "test_bridge_dev_runtime.py")


class BuildBlocked(RuntimeError):
    pass


def canonical_json(obj):
    # All schema names/values are ASCII; byte-for-byte JSON.stringify agreement.
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def valid_version(version):
    return isinstance(version, str) and VERSION.fullmatch(version) is not None


def make_candidate_bytes(version, executable):
    """Pure format generator. Synthetic test bytes are NOT an executable claim.

    Callers building a real candidate must validate the PE and run the packed
    self-test first. No filesystem writes, extraction or installation here.
    """
    if not valid_version(version) or type(executable) is not bytes or not 1 <= len(executable) <= MAX_FILE:
        raise ValueError("Invalid candidate version or executable bounds")
    manifest = canonical_json({
        "schema": 1,
        "moduleId": MODULE_ID,
        "version": version,
        "platform": PLATFORM,
        "protocol": PROTOCOL,
        "entrypoint": ENTRYPOINT,
        "models": [
            # Candidate host protocol declaration, NOT physical firmware/device QA.
            {"model": "m5stickc-plus2", "support": "supported", "capabilities": ["ptt-pcm", "task-status", "codex-quotas"]},
            {"model": "m5sticks3", "support": "unverified", "capabilities": []},
        ],
        "files": [{"name": ENTRYPOINT, "bytes": len(executable), "sha256": sha(executable)}],
    })
    sink = io.BytesIO()
    with zipfile.ZipFile(sink, "w", compression=zipfile.ZIP_STORED, allowZip64=False) as archive:
        for name, data in (("manifest.json", manifest), (ENTRYPOINT, executable)):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 0
            info.compress_type = zipfile.ZIP_STORED
            info.external_attr = 0x20  # Windows ordinary file; no symlink/link entry
            archive.writestr(info, data)
    payload = sink.getvalue()
    if len(payload) > MAX_PACKAGE:
        raise ValueError("Archive exceeds managed-module bound")
    pin = {"moduleId": MODULE_ID, "version": version, "platform": PLATFORM,
           "protocol": PROTOCOL, "archiveSha256": sha(payload), "archiveBytes": len(payload),
           "manifestSha256": sha(manifest)}
    return manifest, payload, pin


def is_windows_x64_pe(data):
    if type(data) is not bytes or not 64 <= len(data) <= MAX_FILE or data[:2] != b"MZ":
        return False
    offset = int.from_bytes(data[0x3c:0x40], "little")
    if not 64 <= offset <= len(data) - 26 or data[offset:offset+4] != b"PE\0\0":
        return False
    machine = int.from_bytes(data[offset+4:offset+6], "little")
    characteristics = int.from_bytes(data[offset+22:offset+24], "little")
    optional_magic = int.from_bytes(data[offset+24:offset+26], "little")
    return machine == 0x8664 and optional_magic == 0x20B and bool(characteristics & 2) and not bool(characteristics & 0x2000)


def installed_tooling():
    try:
        available = importlib.util.find_spec("PyInstaller") is not None
        version = importlib.metadata.version("PyInstaller") if available else None
    except (ImportError, ValueError, importlib.metadata.PackageNotFoundError):
        version = None
    windows_x64 = sys.platform == "win32" and struct.calcsize("P") == 8 and platform.machine().casefold() in {"amd64", "x86_64"}
    return {"windowsX64": windows_x64, "pythonVersion": platform.python_version(), "pyinstallerVersion": version}


def safe_stat(p, *, directory=False):
    s = p.lstat()
    wanted = stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode)
    if not wanted or stat.S_ISLNK(s.st_mode) or getattr(s, "st_file_attributes", 0) & 0x400:
        raise BuildBlocked("Unverified candidate build path")
    if not directory and s.st_nlink != 1:
        raise BuildBlocked("Linked candidate file rejected")
    return s


def safe_dir_chain(p):
    if not p.is_absolute() or p.resolve(strict=True) != p:
        raise BuildBlocked("Unverified candidate build path")
    for component in (*reversed(p.parents), p):
        safe_stat(component, directory=True)


def checked_file(p, max_bytes):
    before = safe_stat(p)
    if not 1 <= before.st_size <= max_bytes:
        raise BuildBlocked("Candidate file outside bounds")
    with p.open("rb") as stream:
        data = stream.read(max_bytes + 1)
    after = safe_stat(p)
    if len(data) != before.st_size or (before.st_dev, before.st_ino, before.st_mtime_ns, before.st_ctime_ns, before.st_size) != (after.st_dev, after.st_ino, after.st_mtime_ns, after.st_ctime_ns, after.st_size):
        raise BuildBlocked("Candidate file changed during build snapshot")
    return data


def write_new(p, data):
    with p.open("xb") as stream:
        stream.write(data)


def freeze_sources(source_dir):
    safe_dir_chain(source_dir)
    return {name: checked_file(source_dir / name, MAX_SOURCE) for name in RUNTIME_SOURCES}


def isolated_env(root):
    # Fresh scratch home/cache/temp; no inherited API tokens, PYTHONPATH, proxy,
    # old Bridge paths/config or credential environment variables.
    paths = {name: root / name for name in ("home", "local", "roaming", "tmp", "pyinstaller-cache")}
    for p in paths.values():
        p.mkdir()
    python_home = str(Path(sys.executable).parent)
    windows = os.environ.get("SystemRoot") or os.environ.get("WINDIR")
    if not windows:
        raise BuildBlocked("Windows system root unavailable")
    return {"SystemRoot": windows, "WINDIR": windows, "COMSPEC": str(Path(windows) / "System32" / "cmd.exe"),
            "PATH": os.pathsep.join((python_home, str(Path(windows) / "System32"), windows)),
            "HOME": str(paths["home"]), "USERPROFILE": str(paths["home"]),
            "LOCALAPPDATA": str(paths["local"]), "APPDATA": str(paths["roaming"]),
            "TMP": str(paths["tmp"]), "TEMP": str(paths["tmp"]),
            "PYINSTALLER_CONFIG_DIR": str(paths["pyinstaller-cache"]), "PYTHONDONTWRITEBYTECODE": "1"}


def run_command(args, *, cwd, env, timeout):
    # Explicit command only. No shell, no serve/COM/listener or interactive input.
    try:
        return subprocess.run(args, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, check=False,
                              creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise BuildBlocked("Candidate command unavailable or timed out") from exc


def verified_test_count(result):
    combined = result.stdout + b"\n" + result.stderr
    matches = TEST_COUNT.findall(combined)
    if result.returncode or len(matches) != 1 or int(matches[0]) < 76 or not re.search(rb"(?m)^OK\s*$", combined):
        raise BuildBlocked("Synthetic self-test failed or no nonzero test count")
    return int(matches[0])


def build_candidate(version, expected_pyinstaller_version):
    if not valid_version(version) or not isinstance(expected_pyinstaller_version, str) or not TOOL_VERSION.fullmatch(expected_pyinstaller_version):
        raise BuildBlocked("Explicit valid version and pinned PyInstaller version required")
    tooling = installed_tooling()
    if not tooling["windowsX64"] or tooling["pyinstallerVersion"] != expected_pyinstaller_version:
        raise BuildBlocked("Matching preinstalled Windows x64 PyInstaller unavailable; no build created")
    # Fixed local output outside the checkout, under its parent. Each build is
    # new and cannot accidentally be included in a source commit.
    source_dir = Path(__file__).absolute().parent
    sources = freeze_sources(source_dir)
    repo = source_dir.parent.parent
    if source_dir.name != "chatik-bridge" or source_dir.parent.name != "devices":
        raise BuildBlocked("Unexpected candidate source layout")
    output_parent = repo.parent / (repo.name + "-bridge-candidates")
    if output_parent.exists():
        safe_dir_chain(output_parent)
    else:
        output_parent.mkdir()
        safe_dir_chain(output_parent)
    root = output_parent / f"{version}-{uuid.uuid4().hex}"
    root.mkdir(exist_ok=False)
    safe_dir_chain(root)
    stage = root / "source"; stage.mkdir()
    for name,data in sources.items():
        write_new(stage / name,data)
    env = isolated_env(root)
    # -I drops script directory from sys.path, so add only this staged audited
    # source root to allow its local imports. No externally inherited path.
    launcher = "import runpy,sys; p=sys.argv[1]; sys.path.insert(0,p); sys.argv=[p+'/bridge_dev_runtime.py','--self-test']; runpy.run_path(sys.argv[0],run_name='__main__')"
    source_test = run_command([sys.executable,"-I","-B","-c",launcher,str(stage)],cwd=stage,env=env,timeout=120)
    source_count = verified_test_count(source_test)
    version_result = run_command([sys.executable,"-B","-I","-m","PyInstaller","--version"],cwd=stage,env=env,timeout=30)
    if version_result.returncode or version_result.stdout.decode("ascii",errors="replace").strip() != expected_pyinstaller_version:
        raise BuildBlocked("PyInstaller command version mismatch")
    dist=root/"dist"; work=root/"work"; spec=root/"spec"
    for p in (dist,work,spec):p.mkdir()
    command=[sys.executable,"-B","-I","-m","PyInstaller","--clean","--noconfirm","--onefile","--console","--noupx",
             "--name","ChatikBridge","--distpath",str(dist),"--workpath",str(work),"--specpath",str(spec),str(stage/ENTRY_SOURCE)]
    result=run_command(command,cwd=stage,env=env,timeout=900)
    # Bounded build-only diagnostic retained in the unique scratch directory.
    write_new(root/"build-log.txt",(result.stdout+b"\n"+result.stderr)[-256*1024:])
    if result.returncode:
        raise BuildBlocked("Candidate compilation failed; no package pin generated")
    safe_dir_chain(dist)
    if sorted(x.name for x in dist.iterdir()) != [ENTRYPOINT]:
        raise BuildBlocked("Unexpected candidate output files")
    exe=dist/ENTRYPOINT
    executable=checked_file(exe,MAX_FILE)
    if not is_windows_x64_pe(executable):
        raise BuildBlocked("Candidate output is not Windows x64 PE executable")
    packed_test=run_command([str(exe),"--self-test"],cwd=stage,env=env,timeout=120)
    if verified_test_count(packed_test)!=source_count:
        raise BuildBlocked("Packed self-test count does not match audited sources")
    if checked_file(exe,MAX_FILE)!=executable:
        raise BuildBlocked("Candidate binary changed after self-test")
    manifest,payload,pin=make_candidate_bytes(version,executable)
    report={"status":"candidate-only-not-released","tooling":tooling,"syntheticTests":source_count,
            "sourceSha256":{name:sha(data) for name,data in sources.items()},"executableSha256":sha(executable),
            "remainingGates":["independent-build-review","runtime-license-review","code-signing","Windows-safe-handle-and-ACL-provisioning","physical-device-QA","explicit-release-approval"]}
    release_dir=root/"candidate";release_dir.mkdir(exist_ok=False)
    write_new(release_dir/"manifest.json",manifest)
    write_new(release_dir/f"{MODULE_ID}-{version}-{PLATFORM}.zip",payload)
    write_new(release_dir/"UNTRUSTED-candidate-pin.json",canonical_json(pin))
    write_new(release_dir/"build-receipt.json",canonical_json(report))
    return release_dir


def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    mode=parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check-tooling",action="store_true",help="Read-only check (no dependency installation)")
    mode.add_argument("--build",action="store_true",help="Build a unique isolated candidate; never install/publish")
    parser.add_argument("--version")
    parser.add_argument("--expected-pyinstaller-version")
    args=parser.parse_args(argv)
    if args.check_tooling:
        print(json.dumps(installed_tooling(),ensure_ascii=True));return 0
    try:
        output=build_candidate(args.version,args.expected_pyinstaller_version)
        print("Candidate only; no release approval: " + str(output));return 0
    except (BuildBlocked,OSError,ValueError) as exc:
        # Do not echo arbitrary subprocess output, package content or credentials.
        print(str(exc) if isinstance(exc,BuildBlocked) else "Candidate build unavailable; no release approval",file=sys.stderr)
        return 2


if __name__=="__main__":raise SystemExit(main())
