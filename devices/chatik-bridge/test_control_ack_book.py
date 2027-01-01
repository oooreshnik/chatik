from __future__ import annotations
import itertools
import unittest
from control_ack_book import AckBook
from service import TaskCommand
from protocol import QuotaRow,QuotaSnapshot,QuotaTransaction
from inbox import Notice,InboxQueue
from test_inbox import FakeProtected,BIND,NOW

GEN="0000000000000001"

def physical(p,status=0,marker=255):
    return bytes((255,marker))+p.reservation.wire_id.to_bytes(4,"big")+bytes([status])

def actual_task(letter="a"):
    return TaskCommand("m5-task:"+letter*64,f"P1 #{letter.upper()*8} TESTING","R")

class ReservationTests(unittest.TestCase):
    def open(self,book):
        s=book.open(authenticated_chatik=True,owner_mode="chatik")
        self.assertIsNotNone(s);return s
    def test_explicit_chatk_session_and_fixed_collision(self):
        b=AckBook()
        self.assertIsNone(b.open(authenticated_chatik=True,owner_mode="dot"))
        self.assertIsNone(b.open(authenticated_chatik=False,owner_mode="chatik"))
        s=self.open(b)
        a=b.reserve_fixed(s,"task",17,"m5-task:"+"a"*64)
        self.assertIsNotNone(a)
        self.assertIs(b.reserve_fixed(s,"task",17,"m5-task:"+"a"*64),a)
        self.assertIsNone(b.reserve_fixed(s,"task",17,"m5-task:"+"b"*64))
        self.assertIsNone(b.reserve_fixed(s,"inbox",17,"m5-task:"+"a"*64))
        self.assertIsNone(b.reserve_fixed(s,"task",18,"m5-task:"+"a"*64))
        self.assertIsNone(b.reserve_fixed(s,"inbox",0,"m5-task:"+"a"*64))
        self.assertEqual(b.occupied_ids(s),{17})
    def test_quota_ids_avoid_fixed_and_are_atomic_bounded(self):
        seq=iter([17,0,18,18,19,17,20,21,22])
        b=AckBook(limit=5,random32=lambda:next(seq))
        s=self.open(b)
        b.reserve_fixed(s,"inbox",17,"m5-quota:"+"a"*64)
        group=b.reserve_quota(s,GEN,1)
        self.assertEqual([x.wire_id for x in group],[18,19,20])
        self.assertIs(group,b.reserve_quota(s,GEN,1))
        self.assertIsNone(b.reserve_quota(s,GEN,2))
        self.assertIsNone(b.reserve_fixed(s,"task",19,"m5-task:"+"b"*64))
        self.assertIsNone(b.reserve_quota(s,"0000000000000002",0))
        self.assertEqual(b.occupied_ids(s),{17,18,19,20})
        b=AckBook(random32=lambda:1);s=self.open(b)
        self.assertIsNone(b.reserve_quota(s,GEN,0))
        self.assertEqual(b.occupied_ids(s),set())
    def test_task_actual_wire_exact_ack_and_uncertain_closes_epoch(self):
        b=AckBook();s=self.open(b);cmd=actual_task()
        r=b.reserve_fixed(s,"task",cmd.wire_id,cmd.event_id)
        self.assertIsNone(b.begin(s,r,cmd.wire,voice_active=True))
        self.assertIsNone(b.begin(s,r,b"INBOX "+f"{cmd.wire_id:08x}".encode()+b" abc\n",voice_active=False))
        p=b.begin(s,r,cmd.wire,voice_active=False)
        self.assertIsNotNone(p)
        self.assertIsNone(b.begin(s,r,cmd.wire,voice_active=False))
        self.assertIsNone(b.accept(s,p,physical(p,marker=254)))
        self.assertIsNone(b.accept(s,p,b"\xff\xff\0\0\0\0\0"))
        self.assertEqual(b.accept(s,p,physical(p)),0)
        self.assertIsNone(b.accept(s,p,physical(p)))
        nextp=b.begin(s,r,cmd.wire,voice_active=False)
        self.assertIsNone(b.accept(s,p,physical(p)))
        self.assertTrue(b.uncertain(s,nextp))
        self.assertIsNone(b.begin(s,r,cmd.wire,voice_active=False))
        self.assertIsNone(b.accept(s,nextp,physical(nextp)))
        fresh=self.open(b);restored=b.reserve_fixed(fresh,"task",cmd.wire_id,cmd.event_id)
        self.assertIsNotNone(restored)
        self.assertIsNone(b.begin(fresh,r,cmd.wire,voice_active=False))
    def test_quota_transaction_exact_wire_order_and_immutable_retry(self):
        random=itertools.count(100).__next__
        b=AckBook(random32=random);s=self.open(b)
        rows=[QuotaRow(0,NOW,"F",23,NOW+3600)]
        snap=QuotaSnapshot.from_rows(rows,confirmed_at=NOW,generation=GEN)
        ids=b.reserve_quota(s,GEN,1);ident=iter(ids)
        tx=QuotaTransaction(snap,next_id=lambda:next(ident).wire_id)
        begin=tx.offer(authenticated_chatik=True,voice_active=False,now=NOW)
        p=b.begin(s,ids[0],begin,voice_active=False)
        self.assertIsNotNone(p)
        self.assertEqual(b.accept(s,p,physical(p,1)),1)
        tx.acknowledge(physical(p,1))
        again=tx.offer(authenticated_chatik=True,voice_active=False,now=NOW)
        self.assertEqual(again,begin)
        self.assertIsNone(b.begin(s,ids[0],again.replace(b" 1\n",b" 2\n"),voice_active=False))
        p=b.begin(s,ids[0],again,voice_active=False)
        self.assertEqual(b.accept(s,p,physical(p)),0)
        self.assertEqual(tx.acknowledge(physical(p)),"accepted")
        self.assertIsNone(b.begin(s,ids[0],again,voice_active=False))
        for i in (1,2):
            wire=tx.offer(authenticated_chatik=True,voice_active=False,now=NOW)
            p=b.begin(s,ids[i],wire,voice_active=False)
            self.assertIsNotNone(p)
            self.assertEqual(b.accept(s,p,physical(p)),0)
            tx.acknowledge(physical(p))
        self.assertEqual(tx.state,"committed")
    def test_inbox_queue_actual_wire_silent_retry_and_read_ownership(self):
        b=AckBook();s=self.open(b)
        q=InboxQueue(FakeProtected(),BIND,authorize=lambda n:True,wall=lambda:NOW)
        q.connect(authenticated_chatik=True,owner_mode="chatik")
        note=Notice("m5-task:"+"c"*64,"task-completed",0,NOW,NOW+60)
        q.enqueue(note);o=q.offer(voice_active=False)
        r=b.reserve_fixed(s,"inbox",o.wire_id,note.event_id)
        self.assertIsNotNone(r)
        self.assertIsNone(b.read(s,b"\xff\xfe"+o.wire_id.to_bytes(4,"big")+b"\0"))
        p=b.begin(s,r,o.wire,voice_active=False)
        self.assertIsNotNone(p)
        self.assertIs(b.read(s,physical(p,marker=254)),r)
        self.assertEqual(b.accept(s,p,physical(p,2)),2)
        self.assertIsNone(b.begin(s,r,o.wire,voice_active=False)) # no repeated COMPLETE
        silent=o.wire.replace(b"COMPLETE_INBOX",b"INBOX")
        self.assertIsNone(b.begin(s,r,silent[:-2]+b"Z\n",voice_active=False))
        p=b.begin(s,r,silent,voice_active=False)
        self.assertIsNotNone(p);self.assertEqual(b.accept(s,p,physical(p)),0)
        self.assertIs(b.read(s,physical(p,marker=254)),r)
        self.assertIsNone(b.read(s,physical(p,17,254)))
        self.assertIsNone(b.accept(s,p,physical(p,marker=254)))
    def test_ping_distinct_marker_and_no_collision_with_zero(self):
        b=AckBook();s=self.open(b);r=b.reserve_ping(s)
        p=b.begin(s,r,b"PING\n",voice_active=False)
        self.assertIsNotNone(p)
        self.assertIsNone(b.accept(s,p,physical(p)))
        self.assertEqual(b.accept(s,p,physical(p,marker=252)),0)
        self.assertEqual(b.occupied_ids(s),set())
        b.open(authenticated_chatik=True,owner_mode="dot")
        self.assertIsNone(b.reserve_ping(s))

if __name__=="__main__":unittest.main()
