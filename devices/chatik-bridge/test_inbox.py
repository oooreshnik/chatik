from __future__ import annotations
from copy import deepcopy
import unittest
from inbox import InboxQueue,Notice,NAMESPACE,empty

NOW=1798790400
BIND="b"*64

class FakeProtected:
    namespace=NAMESPACE
    binding=BIND
    def __init__(self):self.data=empty(BIND);self.ok=True
    def load(self):return deepcopy(self.data)
    def replace(self,seq,candidate):
        if not self.ok or seq!=self.data["seq"]:return False
        self.data=deepcopy(candidate);return True

def task(n="a",at=NOW):
    return Notice("m5-task:"+n*64,"task-completed",0,at,at+60)
def quota(rev=7):
    return Notice("m5-quota:"+"d"*64,"quota-restored",1,NOW,NOW+60,rev)
def receipt(offer,code=0,marker=255):
    return bytes([255,marker])+offer.wire_id.to_bytes(4,"big")+bytes([code])

class InboxTests(unittest.TestCase):
    def setUp(self):
        self.store=FakeProtected();self.now=NOW;self.authorized=True
        self.queue=self.make_queue()
    def make_queue(self):
        return InboxQueue(self.store,BIND,authorize=lambda note:self.authorized,wall=lambda:self.now)
    def connect(self):self.assertTrue(self.queue.connect(authenticated_chatik=True,owner_mode="chatik"))
    def test_explicit_queue_and_exact_ack_then_read(self):
        q=self.queue;n=task()
        self.assertEqual(q.enqueue(n),"queued")
        self.assertIsNone(q.offer(voice_active=False))
        self.assertFalse(q.connect(authenticated_chatik=True,owner_mode="dot"))
        self.connect()
        self.assertIsNone(q.offer(voice_active=True))
        self.assertIsNone(q.offer(voice_active=False,occupied_ids={n.wire_id}))
        o=q.offer(voice_active=False)
        self.assertTrue(o.wire.startswith(b"COMPLETE_INBOX "))
        self.assertEqual(q.enqueue(n),"queued")
        self.assertTrue(self.store.data["rows"][0]["attempted"])
        self.assertEqual(q.acknowledge(o,bytes.fromhex("ffffffffffff00")),"ignored")
        self.assertEqual(q.acknowledge(o,receipt(o)),"delivered")
        self.assertEqual(q.enqueue(n),"delivered")
        self.assertIsNone(q.offer(voice_active=False))
        self.assertEqual(q.read(receipt(o,17,254),session=q.session),"ignored")
        self.assertEqual(q.read(receipt(o,0,254),session=q.session),"read")
        self.assertEqual(q.enqueue(n),"read")
        self.assertEqual(q.read(receipt(o,0,254),session=q.session),"ignored")
        self.assertEqual(q.acknowledge(o,receipt(o)),"ignored")
    def test_timeout_retry_same_identity_silent_after_restart(self):
        q=self.queue;n=task()
        q.enqueue(n);self.connect();o=q.offer(voice_active=False)
        self.assertEqual(q.timeout(o),"unconfirmed")
        self.assertIsNone(q.offer(voice_active=False))
        self.now+=4
        retry=q.offer(voice_active=False);self.assertEqual(o.wire_id,retry.wire_id)
        self.assertTrue(retry.wire.startswith(b"INBOX "))
        # Crash / new exclusive writer loading protected ledger; no repeat beep.
        self.queue=self.make_queue();q=self.queue;self.connect()
        again=q.offer(voice_active=False)
        self.assertTrue(again.wire.startswith(b"INBOX "))
        self.assertEqual(q.acknowledge(again,receipt(again,3)),"read")
        self.assertEqual(q.enqueue(n),"read")
    def test_quota_requires_current_roster_commit_and_reconnect(self):
        q=self.queue;q.enqueue(quota());self.connect()
        self.assertIsNone(q.offer(voice_active=False))
        self.assertTrue(q.roster_committed(6,session=q.session))
        self.assertIsNone(q.offer(voice_active=False))
        self.assertTrue(q.roster_committed(7,session=q.session))
        old=q.offer(voice_active=False);s=q.session
        q.disconnect();self.connect()
        self.assertFalse(q.roster_committed(7,session=s))
        self.assertIsNone(q.offer(voice_active=False))
        self.assertEqual(q.acknowledge(old,receipt(old)),"ignored")
        self.assertTrue(q.roster_committed(7,session=q.session))
        retry=q.offer(voice_active=False)
        self.assertTrue(retry.wire.startswith(b"INBOX "))
    def test_revocation_and_expiry_never_reopen(self):
        q=self.queue;n=task();q.enqueue(n);self.connect();o=q.offer(voice_active=False)
        self.assertTrue(q.revoke())
        self.assertEqual(q.acknowledge(o,receipt(o)),"ignored")
        self.connect()
        self.assertEqual(q.enqueue(n),"revoked")
        self.assertIsNone(q.offer(voice_active=False))
        n2=task("c");q.enqueue(n2)
        self.now+=61
        self.assertEqual(q.enqueue(n2),"expired")
        self.assertIsNone(q.offer(voice_active=False))
    def test_store_commit_failure_prevents_first_wire(self):
        q=self.queue;q.enqueue(task());self.connect()
        self.store.ok=False
        self.assertIsNone(q.offer(voice_active=False))
        self.assertFalse(q.healthy)
        self.assertFalse(q.connect(authenticated_chatik=True,owner_mode="chatik"))
        self.assertFalse(self.store.data["rows"][0]["attempted"])
    def test_strict_schema_bindings_and_authorization(self):
        with self.assertRaises(ValueError):InboxQueue(object(),BIND)
        with self.assertRaises(ValueError):InboxQueue(self.store,"c"*64)
        with self.assertRaises(ValueError):Notice("raw","task-completed",0,NOW,NOW+60)
        with self.assertRaises(ValueError):Notice("m5-task:"+"a"*64,"task-completed",9,NOW,NOW+60)
        with self.assertRaises(ValueError):Notice("m5-task:"+"a"*64,"task-completed",0,NOW,NOW+999999)
        with self.assertRaises(ValueError):Notice("m5-quota:"+"a"*64,"quota-restored",0,NOW,NOW+60)
        q=self.queue;self.authorized=False
        self.assertEqual(q.enqueue(task()),"denied")
        self.authorized=True;q.enqueue(task())
        self.assertEqual(q.enqueue(Notice("m5-task:"+"a"*64,"task-completed",1,NOW,NOW+60)),"conflict")
        self.connect();self.authorized=False
        self.assertIsNone(q.offer(voice_active=False))
        self.assertEqual(q.enqueue(task()),"revoked")
    def test_capacity_full_no_forced_eviction_and_read_before_ack(self):
        q=self.queue;self.connect()
        n=task();q.enqueue(n);o=q.offer(voice_active=False)
        self.assertEqual(q.read(receipt(o,0,254),session=q.session),"read")
        self.assertEqual(q.acknowledge(o,receipt(o)),"ignored")
        for i in range(128):
            self.assertEqual(q.enqueue(Notice("m5-task:"+f"{i:064x}","task-completed",0,NOW,NOW+60)),"queued")
        self.assertEqual(q.enqueue(task("c")),"full")
        self.assertEqual(q.enqueue(n),"read")
        self.assertEqual(len(q.reserved_ids()),129)
    def test_full_and_conflict_do_not_fake_delivery(self):
        q=self.queue;q.enqueue(task());self.connect()
        o=q.offer(voice_active=False)
        self.assertEqual(q.acknowledge(o,receipt(o,2)),"full")
        self.assertEqual(q.enqueue(task()),"queued")
        self.now+=4;o=q.offer(voice_active=False)
        self.assertTrue(o.wire.startswith(b"INBOX "))
        self.assertEqual(q.acknowledge(o,receipt(o,4)),"conflict")
        self.assertEqual(q.enqueue(task()),"conflict")
        self.assertIsNone(q.offer(voice_active=False))

if __name__=="__main__":unittest.main()
