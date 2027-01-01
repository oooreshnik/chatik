from __future__ import annotations
import socket
import ssl
import threading
import time
import unittest
from inbox import InboxQueue,Notice
from inbox_service_candidate import ChatikInboxBridge
from protected_inbox_store import ProtectedInboxStore
from protocol import QuotaRow,QuotaSnapshot
from service import TaskCommand
from test_protected_inbox_store import SimulatedWindows,BIND,NOW
from test_protocol import PAIR,GEN
from test_service import Sink


def await_true(test,limit=8):
    deadline=time.monotonic()+limit
    while time.monotonic()<deadline:
        if test():return True
        time.sleep(.025)
    return bool(test())

class FixtureBridge(ChatikInboxBridge):
    """Test-only: bypass real listener presence for synthetic submit_task.
    _control receives synthetic socketpair, not _serve or real TLS/device.
    """
    def running(self):return self._inbox_enabled and not self._stop.is_set()

class SyntheticBoard:
    """Only socket.socketpair() local ephemeral test endpoints. No external
    networking, configured ports, COM or actual device. Exact synthetic ACKs.
    """
    def __init__(self,bridge,*,drop_inbox=False,read_inbox=True):
        self.bridge=bridge;self.drop_inbox=drop_inbox;self.read_inbox=read_inbox
        self.host,self.board=socket.socketpair()
        self.lines=[];self.errors=[];self.done=threading.Event()
        self.device=threading.Thread(target=self._board,daemon=True)
        self.control=threading.Thread(target=self._host,daemon=True)
    def start(self):
        self.device.start();self.control.start()
    def _host(self):
        try:self.bridge._control(self.host)
        except (OSError,ValueError,TimeoutError,EOFError) as err:self.errors.append(type(err).__name__)
        finally:
            self.done.set()
            try:self.host.close()
            except OSError:pass
    def _board(self):
        try:
            self.board.settimeout(.2);buf=bytearray()
            while not self.done.is_set():
                try:raw=self.board.recv(512)
                except socket.timeout:continue
                if not raw:return
                buf.extend(raw)
                while b"\n" in buf:
                    i=buf.index(b"\n");line=bytes(buf[:i]);del buf[:i+1]
                    fields=line.split();verb=fields[0];self.lines.append(line)
                    ident=0 if verb==b"PING" else int(fields[1],16)
                    marker=0xfc if verb==b"PING" else 0xff
                    if verb in (b"INBOX",b"COMPLETE_INBOX") and self.drop_inbox:
                        self.board.close();return
                    packet=bytes((255,marker))+ident.to_bytes(4,"big")+b"\0"
                    if verb in (b"INBOX",b"COMPLETE_INBOX") and self.read_inbox:
                        packet+=b"\xff\xfe"+ident.to_bytes(4,"big")+b"\0"
                    self.board.sendall(packet)
        except OSError:pass
        finally:
            try:self.board.close()
            except OSError:pass
    def close(self):
        for s in (self.host,self.board):
            try:s.shutdown(socket.SHUT_RDWR)
            except OSError:pass
            try:s.close()
            except OSError:pass
        self.control.join(4);self.device.join(4)
    def verbs(self):return [line.split()[0] for line in self.lines]


class IntegrationTests(unittest.TestCase):
    def setUp(self):
        self.backend=SimulatedWindows()
        self.store=ProtectedInboxStore(self.backend,BIND,owner_confirmed=True,newly_paired=True)
        self.owner=True;self.scope=True;self.snapshot=None;self.events=[];self.quota_results=[]
        self.inbox=InboxQueue(self.store,BIND,authorize=lambda n:self.scope,wall=lambda:NOW)
        tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.minimum_version=ssl.TLSVersion.TLSv1_2
        self.bridge=FixtureBridge(PAIR,tls,Sink(),inbox=self.inbox,authorized=lambda:True,
                                  owner_inbox_authorized=lambda:self.owner,
                                  quota_source=lambda:self.snapshot,
                                  quota_result=lambda snap,result:self.quota_results.append(result),
                                  quota_revision=lambda snap:7 if snap is self.snapshot else None,
                                  notice_status=lambda ident,result:self.events.append((ident,result)),
                                  wall=lambda:NOW)
        self.boards=[]
    def tearDown(self):
        for board in self.boards:board.close()
        self.bridge.stop(owner_revoked=False)
    def opt_in(self):
        self.bridge.enable_inbox(owner_confirmed=True,owner_mode="chatik")
    def board(self,**kwargs):
        board=SyntheticBoard(self.bridge,**kwargs);self.boards.append(board);board.start();return board
    def task_notice(self):
        return Notice("m5-task:"+"a"*64,"task-completed",0,NOW,NOW+3600)
    def quota_notice(self):
        return Notice("m5-quota:"+"b"*64,"quota-restored",1,NOW,NOW+3600,7)
    def test_explicit_opt_in_and_task_quota_inbox_physical_receipts(self):
        with self.assertRaises(PermissionError):self.bridge.enable_inbox(owner_confirmed=True,owner_mode="dot")
        self.assertIsNone(self.bridge.enqueue_notice(self.task_notice(),owner_confirmed=True))
        self.opt_in();board=self.board()
        qnotice=self.quota_notice()
        self.assertEqual(self.bridge.enqueue_notice(qnotice,owner_confirmed=True).result(3),"queued")
        cmd=TaskCommand("m5-task:"+"c"*64,"P1 #CCCCCCCC TESTING","R")
        statuses=[]
        self.assertEqual(self.bridge.submit_task(cmd,statuses.append),"pending")
        self.assertTrue(await_true(lambda:statuses==["accepted"]))
        self.assertNotIn(b"COMPLETE_INBOX",board.verbs()) # no physical quota revision yet
        self.snapshot=QuotaSnapshot.from_rows([QuotaRow(0,NOW,"F",15,NOW+3600)],confirmed_at=NOW,generation=GEN)
        self.assertTrue(await_true(lambda:(qnotice.event_id,"read") in self.events))
        verbs=board.verbs()
        self.assertIn(b"TASK",verbs)
        self.assertLess(verbs.index(b"CQBEGIN"),verbs.index(b"CQUOTA"))
        self.assertLess(verbs.index(b"CQUOTA"),verbs.index(b"CQCOMMIT"))
        self.assertLess(verbs.index(b"CQCOMMIT"),verbs.index(b"COMPLETE_INBOX"))
        self.assertEqual(self.quota_results,["committed"])
        self.assertIn((qnotice.event_id,"delivered"),self.events)
        self.assertEqual(self.store.load()["rows"][0]["state"],"read")
    def test_lost_ack_reconnect_silent_retry_same_id(self):
        self.opt_in()
        note=self.task_notice()
        self.assertEqual(self.bridge.enqueue_notice(note,owner_confirmed=True).result(3),"queued")
        first=self.board(drop_inbox=True)
        self.assertTrue(await_true(first.done.is_set))
        audible=[line for line in first.lines if line.startswith(b"COMPLETE_INBOX ")]
        self.assertEqual(len(audible),1)
        self.assertTrue(await_true(lambda:(note.event_id,"unconfirmed") in self.events))
        again=self.board()
        self.assertTrue(await_true(lambda:(note.event_id,"read") in self.events))
        silent=[line for line in again.lines if line.startswith(b"INBOX ")]
        self.assertEqual(len(silent),1)
        self.assertEqual(audible[0].split()[1:],silent[0].split()[1:])
        self.assertNotIn(b"COMPLETE_INBOX",again.verbs())
    def test_revocation_prevents_send_even_with_store_delay(self):
        self.opt_in()
        entered=threading.Event();release=threading.Event()
        original=self.backend.protect
        def delayed(*args):
            entered.set()
            if not release.wait(5):raise RuntimeError("Synthetic storage delay timeout")
            return original(*args)
        self.backend.protect=delayed
        note=self.task_notice()
        future=self.bridge.enqueue_notice(note,owner_confirmed=True)
        self.assertTrue(entered.wait(2))
        board=self.board()
        try:
            # Control PING proves storage worker is not running on its thread.
            self.assertTrue(await_true(lambda:b"PING" in board.verbs(),limit=3))
            self.scope=False
        finally:release.set()
        self.assertEqual(future.result(3),"queued")
        self.assertTrue(await_true(lambda:self.store.load()["rows"][0]["state"]=="revoked",limit=4))
        self.assertNotIn(b"COMPLETE_INBOX",board.verbs())
        self.assertNotIn(b"INBOX",board.verbs())
    def test_current_generation_changes_before_offer_never_sends_old_label(self):
        old=QuotaSnapshot.from_rows([QuotaRow(0,NOW,"F",15,NOW+3600)],confirmed_at=NOW,generation=GEN)
        new=QuotaSnapshot.from_rows([QuotaRow(0,NOW,"F",22,NOW+3600)],confirmed_at=NOW,generation="0000000000000002")
        self.snapshot=old
        self.bridge.quota_revision=lambda s:7 if s is old and self.snapshot is old else 8 if s is new and self.snapshot is new else None
        self.opt_in();board=self.board()
        self.assertTrue(await_true(lambda:self.quota_results==["committed"]))
        entered=threading.Event();release=threading.Event()
        original=self.inbox.offer
        def delayed(*args,**kwargs):
            offer=original(*args,**kwargs)
            if offer is not None:
                entered.set()
                if not release.wait(5):raise RuntimeError("Synthetic offer delay")
            return offer
        self.inbox.offer=delayed
        note=self.quota_notice()
        self.assertEqual(self.bridge.enqueue_notice(note,owner_confirmed=True).result(3),"queued")
        self.assertTrue(entered.wait(4))
        try:self.snapshot=new
        finally:release.set()
        self.assertTrue(await_true(lambda:self.quota_results==["committed","committed"]))
        self.assertNotIn(b"COMPLETE_INBOX",board.verbs())
        self.assertNotIn(b"INBOX",board.verbs())
        self.assertNotIn((note.event_id,"delivered"),self.events)

    def test_retained_cross_domain_id_conflict_fails_closed(self):
        self.opt_in();note=self.task_notice()
        self.assertEqual(self.bridge.enqueue_notice(note,owner_confirmed=True).result(3),"queued")
        # Force the otherwise rare cross-domain 32-bit collision using the
        # complete retained task reservation map, no new event identity.
        self.bridge._task_ids[note.wire_id]="m5-task:"+"f"*64
        board=self.board()
        self.assertTrue(await_true(board.done.is_set))
        self.assertTrue(all(verb==b"PING" for verb in board.verbs()))
        self.assertEqual(self.store.load()["rows"][0]["state"],"queued")

    def test_voice_ptt_pauses_control_and_requires_new_epoch(self):
        self.opt_in();board=self.board()
        self.assertTrue(await_true(lambda:b"PING" in board.verbs()))
        self.bridge._voice.set()
        self.assertTrue(await_true(board.done.is_set,limit=4))
        note=self.task_notice()
        self.assertEqual(self.bridge.enqueue_notice(note,owner_confirmed=True).result(3),"queued")
        self.assertNotIn(b"COMPLETE_INBOX",board.verbs())
        self.bridge._voice.clear()
        second=self.board()
        self.assertTrue(await_true(lambda:(note.event_id,"read") in self.events))
        self.assertIn(b"COMPLETE_INBOX",second.verbs())

if __name__=="__main__":unittest.main()
