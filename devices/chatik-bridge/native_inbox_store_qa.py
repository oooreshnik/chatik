"""Explicit native Windows Inbox QA in a temporary synthetic ACL fixture.

Not a default self-test or production provisioning utility. All operations
only on freshly generated temporary root; no actual Chatik/Dot directory or
credentials. The process LOCALAPPDATA override is scoped to the fixture.
"""
from __future__ import annotations
import argparse
import ctypes
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from inbox import InboxQueue,Notice
from private_tls import _current_sid
from protected_inbox_store import binding_root,open_windows_inbox_store,StoreError,MAGIC,entropy,dpapi_current_user

BIND="b"*64
OTHER="c"*64
NOW=1798790400
PREFIX="chatik-inbox-native-qa-"


def system_binary(name):
    from ctypes import wintypes as w
    get=ctypes.WinDLL("kernel32",use_last_error=True,winmode=0x800).GetSystemDirectoryW
    get.argtypes=[w.LPWSTR,w.UINT];get.restype=w.UINT
    buf=ctypes.create_unicode_buffer(32768)
    n=get(buf,len(buf))
    if not n or n>=len(buf):raise RuntimeError("System tools unavailable")
    return Path(buf.value)/name


def safe_fixture(path,parent):
    if not path.is_absolute() or path.parent!=parent or not path.name.startswith(PREFIX):
        raise RuntimeError("Synthetic temp fixture boundary invalid")
    if path.resolve(strict=True)!=path or getattr(path.lstat(),"st_file_attributes",0)&0x400:
        raise RuntimeError("Synthetic fixture not a regular directory")


def acl(path,*args):
    # All caller paths owned by verified freshly created fixture.
    result=subprocess.run([str(system_binary("icacls.exe")),str(path),*args],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=10,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    if result.returncode!=0:raise RuntimeError("Synthetic fixture ACL setup failed")


class NativeFixture:
    def __init__(self):
        if os.name!="nt":raise RuntimeError("Native Windows QA only")
        self.parent=Path(tempfile.gettempdir()).resolve(strict=True)
        self.root=Path(tempfile.mkdtemp(prefix=PREFIX,dir=self.parent))
        safe_fixture(self.root,self.parent)
        self.env=None
        try:
            sid=_current_sid()
            # Owner + system/admin, inheritance removed ONLY on new fixture.
            acl(self.root,"/inheritance:r","/grant:r",f"*{sid}:(OI)(CI)F",
                "*S-1-5-18:(OI)(CI)F","*S-1-5-32-544:(OI)(CI)F")
            self.app=self.root/"Chatik"/"Devices"
            self.app.mkdir(parents=True)
            self.env=patch.dict(os.environ,{"LOCALAPPDATA":str(self.root)})
            self.env.start()
        except BaseException:
            self.close()
            raise
    def provision(self,binding):
        path=binding_root(self.app,binding)
        if path.resolve().is_relative_to(self.root) is not True:
            raise RuntimeError("Binding outside synthetic fixture")
        path.mkdir(parents=True,exist_ok=False)
        (path/"writer.lock").write_bytes(b"0")
        return path
    def close(self):
        if self.env is not None:self.env.stop();self.env=None
        if self.root.exists():
            safe_fixture(self.root,self.parent)
            # No recursive removal of computed paths without verifying exact
            # freshly generated root and rejecting reparse children.
            for base,dirs,files in os.walk(self.root,followlinks=False):
                for name in dirs+files:
                    if getattr((Path(base)/name).lstat(),"st_file_attributes",0)&0x400:
                        raise RuntimeError("Refusing recursive cleanup of reparse fixture")
            shutil.rmtree(self.root)
    def __enter__(self):return self
    def __exit__(self,*_):self.close()


class NativeTests(unittest.TestCase):
    def setUp(self):
        self.fixture=NativeFixture()
        self.addCleanup(self.fixture.close)
        self.path=self.fixture.provision(BIND)
    def open(self,*,fresh=False,binding=BIND):
        return open_windows_inbox_store(self.fixture.app,binding,owner_confirmed=True,newly_paired=fresh)

    def test_native_currentuser_roundtrip_and_different_entropy(self):
        # Pure synthetic bytes, no key/account/token file.
        original=b"native synthetic inbox QA"
        encrypted=dpapi_current_user(original,entropy(BIND))
        self.assertNotEqual(encrypted,original)
        self.assertEqual(dpapi_current_user(encrypted,entropy(BIND),decrypt=True),original)
        with self.assertRaises(StoreError):dpapi_current_user(encrypted,entropy(OTHER),decrypt=True)

    def test_native_create_reopen_silent_retry_and_durable_read(self):
        with self.assertRaises(StoreError):self.open()
        notice=Notice("m5-task:"+"a"*64,"task-completed",0,NOW,NOW+3600)
        with self.open(fresh=True) as st:
            q=InboxQueue(st,BIND,authorize=lambda n:True,wall=lambda:NOW)
            self.assertEqual(q.enqueue(notice),"queued")
            q.connect(authenticated_chatik=True,owner_mode="chatik")
            first=q.offer(voice_active=False)
            self.assertTrue(first.wire.startswith(b"COMPLETE_INBOX "))
            self.assertTrue(st.load()["rows"][0]["attempted"])
            cipher=(self.path/"outbox.dpapi").read_bytes()
            self.assertTrue(cipher.startswith(MAGIC))
            self.assertNotIn(notice.event_id.encode(),cipher)
        with self.open() as st:
            q=InboxQueue(st,BIND,authorize=lambda n:True,wall=lambda:NOW)
            q.connect(authenticated_chatik=True,owner_mode="chatik")
            retry=q.offer(voice_active=False)
            self.assertTrue(retry.wire.startswith(b"INBOX "))
            self.assertEqual(first.wire_id,retry.wire_id)
            self.assertEqual(q.acknowledge(retry,b"\xff\xff"+retry.wire_id.to_bytes(4,"big")+b"\x03"),"read")
        with self.open() as st:self.assertEqual(st.load()["rows"][0]["state"],"read")
        with self.assertRaises(StoreError):self.open(fresh=True)
        self.assertFalse(any(self.path.glob("pending-*.tmp")))

    def test_native_exclusive_lock_across_child_process(self):
        with self.open(fresh=True) as st:
            code=("import sys;from pathlib import Path;from protected_inbox_store import open_windows_inbox_store,StoreError;"
                  "\ntry:\n s=open_windows_inbox_store(Path(sys.argv[1]),sys.argv[2],owner_confirmed=True);s.close();raise SystemExit(99)"
                  "\nexcept StoreError:raise SystemExit(0)")
            env=dict(os.environ);env["PYTHONPATH"]=str(Path(__file__).parent.resolve())
            result=subprocess.run([sys.executable,"-B","-c",code,str(self.fixture.app),BIND],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=15,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
            self.assertEqual(result.returncode,0)
            self.assertTrue(st.healthy)
        with self.open() as st:self.assertTrue(st.healthy)

    def test_native_copied_binding_wrong_entropy_rejected(self):
        with self.open(fresh=True):pass
        other=self.fixture.provision(OTHER)
        # Copy synthetic encrypted bytes only inside verified fixture.
        (other/"outbox.dpapi").write_bytes((self.path/"outbox.dpapi").read_bytes())
        with self.assertRaises(StoreError):self.open(binding=OTHER)
        with self.open() as st:self.assertTrue(st.healthy)

    def test_native_broad_acl_and_hardlink_rejected(self):
        with self.open(fresh=True):pass
        ledger=self.path/"outbox.dpapi"
        extra=self.path/"synthetic-hardlink"
        os.link(ledger,extra)
        try:
            with self.assertRaises(StoreError):self.open()
        finally:extra.unlink()
        with self.open():pass
        # Broaden only synthetic fixture's ciphertext; this must fail closed.
        acl(ledger,"/grant:r","*S-1-1-0:R")
        with self.assertRaises(StoreError):self.open()
        acl(ledger,"/remove:g","*S-1-1-0")
        with self.open() as st:self.assertTrue(st.healthy)

    def test_native_atomic_move_failure_preserves_previous_commit(self):
        from ctypes import wintypes as w
        kernel=ctypes.WinDLL("kernel32",use_last_error=True,winmode=0x800)
        create=kernel.CreateFileW
        create.argtypes=[w.LPCWSTR,w.DWORD,w.DWORD,w.LPVOID,w.DWORD,w.DWORD,w.HANDLE];create.restype=w.HANDLE
        close=kernel.CloseHandle;close.argtypes=[w.HANDLE];close.restype=w.BOOL
        ledger=self.path/"outbox.dpapi"
        with self.open(fresh=True) as st:
            past=ledger.read_bytes();data=st.load()
            # Own synthetic file handle permits read/write sharing, denies
            # delete/rename sharing (so MoveFileEx must fail).
            blocker=create(str(ledger),0x80000000,0x1|0x2,None,3,0x80,None)
            if blocker in (None,ctypes.c_void_p(-1).value):self.fail("Synthetic blocker unavailable")
            try:
                self.assertFalse(st.replace(data["seq"],{**data,"seq":data["seq"]+1}))
                self.assertFalse(st.healthy)
            finally:close(blocker)
            self.assertEqual(ledger.read_bytes(),past)
        with self.open() as st:self.assertEqual(st.load()["seq"],0)
        self.assertFalse(any(self.path.glob("pending-*.tmp")))

    def test_native_mutation_under_lease_rejected(self):
        ledger=self.path/"outbox.dpapi"
        with self.open(fresh=True) as st:
            old=ledger.read_bytes();data=st.load()
            self.assertTrue(st.replace(0,{**data,"seq":1}))
            # Same-user test fixture simulates stale encrypted file overwrite:
            # in-process held-lease content/revision fence must reject it.
            ledger.write_bytes(old)
            with self.assertRaises(StoreError):st.load()
            self.assertFalse(st.healthy)


def main(argv=None):
    parser=argparse.ArgumentParser()
    parser.add_argument("--isolated-fixture",action="store_true",required=True)
    parser.parse_args(argv)
    if os.name!="nt":return 1
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(NativeTests)
    return 0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1

if __name__=="__main__":raise SystemExit(main())
