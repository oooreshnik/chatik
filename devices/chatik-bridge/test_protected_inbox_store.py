from __future__ import annotations
from copy import deepcopy
from pathlib import Path
import hashlib
import unittest
from unittest.mock import patch
from inbox import InboxQueue,Notice,NAMESPACE,empty
from protected_inbox_store import (ProtectedInboxStore,StoreError,MAGIC,MAX_CIPHER,binding_root,entropy,dpapi_current_user,
                                    _regular,_monotonic,open_windows_inbox_store)
from types import SimpleNamespace
import stat

BIND="b"*64
OTHER="c"*64
NOW=1798790400

class SimulatedWindows:
    """Fake native primitives: never open paths/DPAPI/files or touch a user."""
    def __init__(self):
        self.held=None;self.binding=None;self.blob=None;self.boxes={};self.counter=0
        self.fail_protect=False;self.fail_write=False;self.fail_after=False
        self.release_count=0;self.prepare_count=0;self.seen=[]
    def prepare(self,binding):
        self.prepare_count+=1
        if self.held is not None:raise StoreError("Synthetic exclusive lock conflict")
        self.binding=binding;self.held=object()
        return self.held
    def guard(self,lease):
        if self.held is None or lease is not self.held:raise StoreError("Synthetic lease expired")
    def protect(self,raw,extra):
        if self.fail_protect:raise StoreError("Synthetic DPAPI unavailable")
        self.counter+=1
        # Functional fake mapping only; no crypto or disk writes.
        cipher=hashlib.sha256(extra+self.counter.to_bytes(8,"big")+raw).digest()
        self.boxes[cipher]=(bytes(extra),bytes(raw));self.seen.append(bytes(extra))
        return cipher
    def unprotect(self,cipher,extra):
        if cipher not in self.boxes or self.boxes[cipher][0]!=extra:raise StoreError("Synthetic DPAPI integrity/binding failure")
        return self.boxes[cipher][1]
    def read_cipher(self,lease):
        self.guard(lease)
        if self.blob is None:raise FileNotFoundError()
        return self.blob
    def write_cipher(self,lease,cipher,*,create=False):
        self.guard(lease)
        if not cipher.startswith(MAGIC) or (self.blob is None)!=create or self.fail_write:raise StoreError("Synthetic atomic failure")
        self.blob=bytes(cipher)
        if self.fail_after:raise StoreError("Synthetic uncertain commit")
        return True
    def release(self,lease):
        self.guard(lease);self.held=None;self.release_count+=1

def open_fake(backend,binding=BIND,*,fresh=False,confirmed=True):
    return ProtectedInboxStore(backend,binding,owner_confirmed=confirmed,newly_paired=fresh)

def notice(n="a"):
    return Notice("m5-task:"+n*64,"task-completed",0,NOW,NOW+60)

def next_empty(old):
    return {**old,"seq":old["seq"]+1}

def ack(o,status=0):
    return b"\xff\xff"+o.wire_id.to_bytes(4,"big")+bytes([status])


class StoreTests(unittest.TestCase):
    def setUp(self):self.backend=SimulatedWindows()
    def test_explicit_new_binding_and_missing_not_empty_fallback(self):
        b=self.backend
        with self.assertRaises(PermissionError):open_fake(b,confirmed=False)
        self.assertEqual(b.prepare_count,0)
        with self.assertRaises(StoreError):open_fake(b)
        self.assertIsNone(b.blob)
        self.assertIsNone(b.held)
        with open_fake(b,fresh=True) as st:
            self.assertEqual(st.namespace,NAMESPACE)
            self.assertEqual(st.load(),empty(BIND))
            self.assertTrue(b.blob.startswith(MAGIC))
            self.assertNotIn(BIND.encode(),b.blob)
        with self.assertRaises(StoreError):open_fake(b,fresh=True)
        with open_fake(b) as st:self.assertEqual(st.load()["seq"],0)
        b.blob=None
        with self.assertRaises(StoreError):open_fake(b)
    def test_exclusive_and_close_does_not_release_other_lease(self):
        b=self.backend
        st=open_fake(b,fresh=True)
        try:
            lease=b.held
            with self.assertRaises(StoreError):open_fake(b)
            self.assertIs(b.held,lease)
        finally:st.close()
        self.assertIsNone(b.held)
        self.assertFalse(st.replace(0,next_empty(empty(BIND))))
        with self.assertRaises(StoreError):st.load()
        with open_fake(b) as st2:self.assertTrue(st2.healthy)
    def test_atomic_cas_and_immutable_copy(self):
        b=self.backend
        with open_fake(b,fresh=True) as st:
            old=st.load();new=next_empty(old)
            self.assertTrue(st.replace(0,new))
            new["seq"]=9
            self.assertEqual(st.load()["seq"],1)
            self.assertFalse(st.replace(0,next_empty(old)))
            self.assertTrue(st.replace(1,next_empty(st.load())))
            self.assertEqual(st.load()["seq"],2)
            result=st.load();result["binding"]=OTHER
            self.assertEqual(st.load()["binding"],BIND)
    def test_durable_queue_beep_fence_and_receipts(self):
        b=self.backend
        with open_fake(b,fresh=True) as st:
            q=InboxQueue(st,BIND,authorize=lambda n:True,wall=lambda:NOW)
            n=notice();self.assertEqual(q.enqueue(n),"queued")
            self.assertTrue(q.connect(authenticated_chatik=True,owner_mode="chatik"))
            first=q.offer(voice_active=False)
            self.assertTrue(first.wire.startswith(b"COMPLETE_INBOX "))
            self.assertTrue(st.load()["rows"][0]["attempted"])
        # new exclusive process starts over from the committed encrypted ledger:
        with open_fake(b) as st:
            q=InboxQueue(st,BIND,authorize=lambda n:True,wall=lambda:NOW)
            q.connect(authenticated_chatik=True,owner_mode="chatik")
            retry=q.offer(voice_active=False)
            self.assertEqual(retry.wire_id,first.wire_id)
            self.assertTrue(retry.wire.startswith(b"INBOX "))
            self.assertEqual(q.acknowledge(retry,ack(retry,3)),"read")
            self.assertEqual(q.enqueue(n),"read")
            old=st.load();new=next_empty(deepcopy(old))
            new["rows"][0]["state"]="queued"
            self.assertFalse(st.replace(old["seq"],new))
            new=next_empty(deepcopy(old));new["rows"]=[]
            self.assertFalse(st.replace(old["seq"],new))
            new=next_empty(deepcopy(old));new["rows"][0]["slot"]=1
            self.assertFalse(st.replace(old["seq"],new))
    def test_binding_entropy_protects_copy_between_pairings(self):
        b=self.backend
        with open_fake(b,fresh=True) as st:
            first=b.blob
            self.assertEqual(entropy(BIND),b.seen[-1])
        self.assertNotEqual(entropy(BIND),entropy(OTHER))
        b.blob=first
        with self.assertRaises(StoreError):open_fake(b,OTHER)
        self.assertIsNone(b.held)
        # Genuine new isolated binding has its own new ledger (simulated).
        b.blob=None
        with open_fake(b,OTHER,fresh=True) as st:self.assertEqual(st.load()["binding"],OTHER)
    def test_tampering_and_rollback_fail_closed(self):
        b=self.backend
        with open_fake(b,fresh=True) as st:
            original=b.blob
            self.assertTrue(st.replace(0,next_empty(st.load())))
            b.blob=original # still valid ciphertext, but older revision
            with self.assertRaises(StoreError):st.load()
            self.assertFalse(st.healthy)
        b.blob=MAGIC+b"x"*32
        with self.assertRaises(StoreError):open_fake(b)
        self.assertIsNone(b.held)
        b.blob=b"not an encrypted envelope"
        with self.assertRaises(StoreError):open_fake(b)
        b.blob=MAGIC+b"a"*(MAX_CIPHER)
        with self.assertRaises(StoreError):open_fake(b)
    def test_duplicate_keys_and_invalid_schema_are_not_empty(self):
        b=self.backend
        for raw in (b'{"version":1,"version":1}',b'{"seq":NaN}',b'[]',b'{"v":99}'):
            b.blob=MAGIC+b.protect(raw,entropy(BIND))
            with self.assertRaises(StoreError):open_fake(b)
    def test_uncertain_commit_fail_closed_not_successful(self):
        b=self.backend
        with open_fake(b,fresh=True) as st:
            original=b.blob
            b.fail_write=True
            self.assertFalse(st.replace(0,next_empty(st.load())))
            self.assertEqual(b.blob,original)
            self.assertFalse(st.healthy)
        b.fail_write=False
        with open_fake(b) as st:
            b.fail_after=True
            self.assertFalse(st.replace(0,next_empty(st.load())))
            self.assertFalse(st.healthy)
        b.fail_after=False
        with open_fake(b) as st:self.assertEqual(st.load()["seq"],1)
    def test_crypto_failure_never_writes_plaintext(self):
        b=self.backend;b.fail_protect=True
        with self.assertRaises(StoreError):open_fake(b,fresh=True)
        self.assertIsNone(b.blob)
        b.fail_protect=False
        with open_fake(b,fresh=True) as st:
            before=b.blob
            b.fail_protect=True
            self.assertFalse(st.replace(0,next_empty(st.load())))
            self.assertEqual(b.blob,before)
    def test_native_guards_only_synthetic_metadata_no_windows_reads(self):
        regular=SimpleNamespace(st_mode=stat.S_IFREG,st_nlink=1,st_size=12,st_file_attributes=0)
        _regular(regular)
        for changes in ({"st_mode":stat.S_IFLNK},{"st_nlink":2},{"st_size":MAX_CIPHER+1},{"st_file_attributes":0x400},{"st_size":0}):
            bad=SimpleNamespace(**{**vars(regular),**changes})
            with self.assertRaises(StoreError):_regular(bad)
        with self.assertRaises(ValueError):binding_root(Path("relative"),BIND)
        root=binding_root(Path.cwd(),BIND) # computes path only
        self.assertEqual(root.parts[-3:],("ChatikDeviceBridge-V10","inbox-v1",BIND))
        with self.assertRaises(ValueError):binding_root(Path.cwd(),"../escape")
        # No native Windows API invoked, even on a real Windows system.
        with self.assertRaises(PermissionError):open_windows_inbox_store(Path.cwd(),BIND,owner_confirmed=False)
        with patch("protected_inbox_store.os.name","not-nt"):
            with self.assertRaises(StoreError):dpapi_current_user(b"synthetic",entropy(BIND))
if __name__=="__main__":unittest.main()
