from __future__ import annotations

import io
import ssl
import socket
import threading
import unittest
from unittest.mock import patch, PropertyMock

from bridge_cli import Controller, PipeSink, bootstrap, safe_line
from protocol import QuotaRow, QuotaSnapshot, DEFAULT_VOICE_PORT
from service import ChatikBridge, TaskCommand
from test_protocol import PAIR, NOW, GEN, FakeChannel

FRAME=b"\x02\x80"+bytes(640)
RELEASE=b"\x00\x00"


class Sink:
    def __init__(self):
        self.allowed=True
        self.events=[]
        self.accept_frames=True
        self.fail_frames=False
    def ready(self):return self.allowed
    def begin(self):self.events.append("begin");return True
    def frame(self,frame):
        self.events.append(("frame",len(frame)))
        if self.fail_frames:raise RuntimeError("synthetic sink failure")
        return self.accept_frames
    def release(self):self.events.append("release");return True
    def abort(self):self.events.append("abort");return True
    def status(self,kind,**fields):self.events.append((kind,fields));return True


class FakeListener:
    """No socket constructor, no bind, no route lookup."""
    def __init__(self):
        self.closed=threading.Event()
    def accept(self):
        if self.closed.wait(.02):raise OSError()
        raise socket.timeout()
    def shutdown(self,mode):self.closed.set()
    def close(self):self.closed.set()


class ServiceTests(unittest.TestCase):
    def make_bridge(self,**kwargs):
        self.sink=Sink()
        tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.minimum_version=ssl.TLSVersion.TLSv1_2
        self.calls=[]
        self.approved=True
        def listen(pair,role):
            fake=FakeListener()
            self.calls.append((role,pair.voice_port,fake))
            return fake
        opts={"authorized":lambda:self.approved,"listen":listen}
        opts.update(kwargs)
        return ChatikBridge(PAIR,tls,self.sink,**opts)

    def test_explicit_chatk_only_start_two_own_listeners_and_stop(self):
        bridge=self.make_bridge()
        # Guard tests so no accidental use of the socket constructor.
        with patch("service.socket.socket",side_effect=AssertionError("No real socket")):
            for confirmed,mode in ((False,"chatik"),(True,"dot"),(True,"")):
                with self.assertRaises(PermissionError):bridge.start(owner_confirmed=confirmed,owner_mode=mode)
            self.assertEqual(self.calls,[])
            self.approved=False
            with self.assertRaises(PermissionError):bridge.start(owner_confirmed=True,owner_mode="chatik")
            self.approved=True
            bridge.start(owner_confirmed=True,owner_mode="chatik")
            try:
                self.assertTrue(bridge.running())
                self.assertEqual([(x[0],x[1]) for x in self.calls],[("voice",DEFAULT_VOICE_PORT),("control",DEFAULT_VOICE_PORT)])
                bridge.start(owner_confirmed=True,owner_mode="chatik")
                self.assertEqual(len(self.calls),2)
                self.approved=False
                self.assertFalse(bridge.running())
            finally:bridge.stop()
        self.assertTrue(all(x[2].closed.is_set() for x in self.calls))

    def test_stopped_instance_cannot_restart_and_pcm_window_cap(self):
        with self.assertRaises(ValueError):self.make_bridge(max_frames=4501)
        bridge=self.make_bridge()
        bridge.start(owner_confirmed=True,owner_mode="chatik")
        bridge.stop()
        with self.assertRaises(PermissionError):bridge.start(owner_confirmed=True,owner_mode="chatik")
        self.assertEqual(len(self.calls),2)

    def test_task_wire_id_collision_refuses_distinct_event(self):
        bridge=self.make_bridge()
        bridge.start(owner_confirmed=True,owner_mode="chatik")
        try:
            a=TaskCommand("m5-task:"+"a"*64,"P1 #AAAAAAAA TESTING","R")
            b=TaskCommand("m5-task:"+"b"*64,"P1 #BBBBBBBB TESTING","R")
            with patch.object(TaskCommand,"wire_id",new_callable=PropertyMock,return_value=17):
                self.assertEqual(bridge.submit_task(a,lambda result:None),"pending")
                bridge._finish_task("accepted",bridge._task)
                self.assertEqual(bridge.submit_task(b,lambda result:None),"conflict")
                self.assertIsNone(bridge._task)
        finally:bridge.stop()

    def test_startup_barrier_both_binds_before_any_worker_or_status(self):
        bridge=self.make_bridge();observed=[]
        def barrier():
            observed.append(([x[0] for x in self.calls],len(bridge._threads)))
            return True
        bridge.start(owner_confirmed=True,owner_mode="chatik",before_workers=barrier)
        try:self.assertEqual(observed,[(["voice","control"],0)])
        finally:bridge.stop()
        first=FakeListener()
        def bad_listener(pair,role):
            if role=="control":raise OSError("Synthetic bind fail")
            return first
        failed=self.make_bridge(listen=bad_listener)
        with self.assertRaises(OSError):
            failed.start(owner_confirmed=True,owner_mode="chatik",before_workers=lambda:self.fail("No false listening"))
        self.assertTrue(first.closed.is_set())
        blocked=self.make_bridge()
        with self.assertRaises(OSError):
            blocked.start(owner_confirmed=True,owner_mode="chatik",before_workers=lambda:False)
        self.assertTrue(all(x[2].closed.is_set() for x in self.calls))
        self.assertEqual(blocked._threads,[])

    def test_pair_conflict_closes_only_opened_listener(self):
        first=FakeListener()
        def listen(pair,role):
            if role=="control":raise OSError("synthetic port conflict")
            return first
        bridge=self.make_bridge(listen=listen)
        with self.assertRaises(OSError):bridge.start(owner_confirmed=True,owner_mode="chatik")
        self.assertTrue(first.closed.is_set())
        self.assertFalse(bridge.running())

    def test_task_reply_only_physical_exact_pending_identity(self):
        bridge=self.make_bridge()
        cmd=TaskCommand("m5-task:"+"a"*64,"P1 #AAAAAAAA TESTING","R")
        self.assertTrue(cmd.wire.startswith(b"TASK "))
        replies=[]
        self.assertEqual(bridge.submit_task(cmd,replies.append),"unavailable")
        bridge.start(owner_confirmed=True,owner_mode="chatik")
        try:
            self.assertEqual(bridge.submit_task(cmd,replies.append),"pending")
            previous=bridge._task
            self.assertEqual(replies,[])
            self.assertEqual(bridge.submit_task(cmd,replies.append),"busy")
            bridge._finish_task("unconfirmed",previous)
            self.assertEqual(bridge.submit_task(cmd,replies.append),"pending")
            bridge._finish_task("accepted",previous)
            self.assertEqual(replies,["unconfirmed"])
            bridge._finish_task("accepted",bridge._task)
            self.assertEqual(replies,["unconfirmed","accepted"])
        finally:bridge.stop()
        for text,state in [("P1 #AAAAAAAA DONE","R"),("P2 #BBBBBBBB ERROR","E"),("P1 #AAAAAAAA title","R"),("P7 #AAAAAAAA TESTING","R")]:
            with self.assertRaises(ValueError):TaskCommand(cmd.event_id,text,state)

    def test_bounded_pcm_sink_release_and_abort(self):
        bridge=self.make_bridge()
        self.assertTrue(bridge._receive_pcm(FakeChannel(FRAME*5+RELEASE)))
        self.assertEqual(self.sink.events,["begin"]+[("frame",640)]*5+["release"])
        for wire in (FRAME+b"\x02\x80"+bytes(32),FRAME,FRAME+b"\x00\x01",FRAME+RELEASE+FRAME):
            self.sink.events.clear()
            self.assertFalse(bridge._receive_pcm(FakeChannel(wire)))
            self.assertNotIn("release",self.sink.events)
        self.sink.events.clear()
        self.sink.accept_frames=False
        self.assertFalse(bridge._receive_pcm(FakeChannel(FRAME*5+RELEASE)))
        self.assertEqual(self.sink.events[-1],"abort")
        self.sink.accept_frames=True
        self.sink.fail_frames=True
        self.assertFalse(bridge._receive_pcm(FakeChannel(FRAME*5+RELEASE)))
        self.assertEqual(self.sink.events[-1],"abort")
        self.approved=False
        self.sink.events.clear()
        self.assertFalse(bridge._receive_pcm(FakeChannel(FRAME*5+RELEASE)))
        self.assertEqual(self.sink.events,[])

    def test_pcm_stream_overflow_aborts_previous_frames(self):
        bridge=self.make_bridge(max_frames=5)
        self.assertFalse(bridge._receive_pcm(FakeChannel(FRAME*8+RELEASE)))
        self.assertNotIn("release",self.sink.events)

    def test_control_full_atomic_snapshot_and_strict_ack(self):
        # Synthetic progression from logical time. No real sockets OR device.
        ticks=iter(range(10000))
        snap=QuotaSnapshot.from_rows([QuotaRow(0,NOW,"F",33,NOW+3600)],confirmed_at=NOW,generation=GEN)
        results=[]
        bridge=self.make_bridge(quota_source=lambda:snap,quota_result=lambda snapshot,result:results.append((snapshot.generation,result)),wall=lambda:NOW,monotonic=lambda:next(ticks)*.05)
        wires=[]
        def exchange(client,wire,marker,ident,deadline=None):
            wires.append(wire.split()[0])
            return bytes((255,marker))+ident.to_bytes(4,"big")+b"\0"
        # Stop only after physical commit was correlated.
        def report(snapshot,result):
            results.append((snapshot.generation,result))
            bridge._voice.set()
        bridge._exchange=exchange
        bridge.quota_result=report
        bridge._control(object())
        self.assertEqual([x for x in wires if x!=b"PING"],[b"CQBEGIN",b"CQUOTA",b"CQCOMMIT"])
        self.assertEqual(results,[(GEN,"committed")])
        self.assertEqual(bridge._last_quota_generation,GEN)
        self.assertFalse(bridge._control_available()) # PTT suppresses metadata

    def test_exchange_ignores_wrong_ack_and_requires_exact_marker_id(self):
        bridge=self.make_bridge()
        wanted=bytes.fromhex("ffff1234567800")
        other=bytes.fromhex("ffff1234567900")
        channel=FakeChannel(other+wanted)
        self.assertEqual(bridge._exchange(channel,b"X\n",0xff,0x12345678),wanted)
        self.assertEqual(channel.sent,[b"X\n"])
        self.assertEqual(channel.incoming,b"")
        bridge._voice.set()
        with self.assertRaises(EOFError):bridge._exchange(channel,b"Y\n",0xff,0x12345678)
        self.assertEqual(channel.sent,[b"X\n"])


class ControllerTests(unittest.TestCase):
    def bootstrap_data(self):
        return ('{"version":1,"mode":"chatik","owner_confirmed":true,'
                '"consumer_ready":true,"host":"192.168.10.2","voice_port":18655,'
                '"pairing_token":"'+"a"*64+'","key_password":"synthetic-password-only"}\n').encode()
    def test_bootstrap_exact_opt_in_and_json_reject_duplicates(self):
        pair,password=bootstrap(io.BytesIO(self.bootstrap_data()))
        self.assertEqual(pair.host,PAIR.host)
        self.assertEqual(len(password),23)
        for data in (b'{"kind":"stop","kind":"quota"}\n',b'{"a":NaN}\n',b'{"a":Infinity}\n',b'[]\n',b'{}\r',b'{}'+b' '*4096+b'\n'):
            with self.assertRaises(ValueError):safe_line(io.BytesIO(data))
        for data in (self.bootstrap_data().replace(b"chatik",b"dot"),self.bootstrap_data().replace(b'true',b'false')):
            with self.assertRaises(PermissionError):bootstrap(io.BytesIO(data))
    def record(self):
        return {"kind":"quota","roster_revision":1,"confirmed_at":NOW,"rows":[{"slot":0,"observed_at":NOW,"status":"F","five_remaining":10,"five_reset":NOW+3600,"week_remaining":None,"week_reset":None}]}
    def test_quota_only_ack_after_commit_current_revision(self):
        sink=Sink();controller=Controller(sink);controller.channel("control","connected")
        sink.events.clear()
        record=self.record()
        self.assertTrue(controller.consume(record,None,now=NOW))
        self.assertEqual(sink.events,[])
        snapshot=controller.quota()
        controller.quota_result(snapshot,"committed")
        self.assertEqual(sink.events,[("quota-result",{"roster_revision":1,"result":"committed"})])
        controller.quota_result(snapshot,"committed")
        self.assertEqual(len(sink.events),1)
        with self.assertRaises(ValueError):controller.consume(record,None,now=NOW)
        record["roster_revision"]=2
        with self.assertRaises(ValueError):controller.consume(record,None,now=NOW+6)
        record["rows"][0]["private_id"]="NOT ALLOWED"
        with self.assertRaises(ValueError):controller.consume(record,None,now=NOW)
        self.assertFalse(controller.consume({"kind":"stop"},None))
    def test_control_disconnect_discards_unsent_and_inflight_rosters(self):
        sink=Sink();controller=Controller(sink);controller.channel("control","connected")
        a=self.record()
        controller.consume(a,None,now=NOW)
        unsent=controller.snapshot
        controller.channel("control","disconnected")
        self.assertEqual(sink.events[-2:],[("quota-result",{"roster_revision":1,"result":"unconfirmed"}),("channel",{"role":"control","state":"disconnected"})])
        self.assertIsNone(controller.quota());self.assertIsNone(controller.snapshot)
        controller.quota_result(unsent,"committed")
        self.assertEqual(len([v for v in sink.events if v[0]=="quota-result"]),1)
        # Input arrives before parent notices disconnect: explicit unconfirmed,
        # no caching and no future physical delivery under old revision.
        a["roster_revision"]=2
        controller.consume(a,None,now=NOW)
        self.assertIsNone(controller.snapshot)
        self.assertEqual(sink.events[-1],("quota-result",{"roster_revision":2,"result":"unconfirmed"}))
        controller.channel("control","connected")
        self.assertIsNone(controller.quota())
        a["roster_revision"]=3
        controller.consume(a,None,now=NOW);inflight=controller.quota()
        self.assertIsNotNone(inflight);self.assertIsNone(controller.quota())
        controller.channel("control","disconnected")
        controller.quota_result(inflight,"committed")
        self.assertEqual(sink.events[-2],("quota-result",{"roster_revision":3,"result":"unconfirmed"}))
        controller.channel("control","connected")
        a["roster_revision"]=4;controller.consume(a,None,now=NOW)
        fresh=controller.quota()
        self.assertNotEqual(fresh.generation,inflight.generation)
        controller.quota_result(fresh,"committed")
        self.assertEqual(sink.events[-1],("quota-result",{"roster_revision":4,"result":"committed"}))

    def test_disconnect_flushes_task_accepted_in_worker_exit_interval(self):
        sink=Sink();controller=Controller(sink)
        class FakeBridge:
            pending=None
            def submit_task(self,command,report):
                self.pending=report;return "pending"
            def _finish_task(self,result):
                p,self.pending=self.pending,None
                if p:p(result)
        bridge=FakeBridge()
        task={"kind":"task","attempt_id":1,"event_id":"m5-task:"+"a"*64,"text":"P1 #AAAAAAAA TESTING","state":"R"}
        controller.consume(task,bridge)
        self.assertIsNone(bridge.pending)
        self.assertEqual(sink.events[-1],("task-result",{"attempt_id":1,"result":"unavailable"}))
        controller.channel("control","connected");task["attempt_id"]=2
        controller.consume(task,bridge);self.assertIsNotNone(bridge.pending)
        controller.channel("control","disconnected",bridge=bridge)
        self.assertIsNone(bridge.pending)
        self.assertEqual(sink.events[-2],("task-result",{"attempt_id":2,"result":"unconfirmed"}))
        controller.channel("control","connected");task["attempt_id"]=3
        controller.consume(task,bridge);bridge._finish_task("accepted")
        self.assertEqual(sink.events[-1],("task-result",{"attempt_id":3,"result":"accepted"}))

    def test_private_status_output_explicit_finite_allowlist(self):
        stream=io.BytesIO()
        sink=PipeSink(stream)
        self.assertTrue(sink.begin())
        self.assertTrue(sink.frame(bytes(640)))
        self.assertTrue(sink.release())
        self.assertTrue(sink.status("channel",role="voice",state="connected"))
        sink.close()
        data=stream.getvalue();pos=0;tags=[]
        while pos<len(data):
            size=int.from_bytes(data[pos+1:pos+3],"big")
            tags.append((data[pos:pos+1],size));pos+=3+size
        self.assertEqual([x[0] for x in tags],[b"B",b"F",b"E",b"J"])
        self.assertEqual(tags[1][1],640)
        bad=PipeSink(io.BytesIO())
        self.assertFalse(bad.status("channel",role="voice",state="connected",extra="secret"))
        self.assertFalse(bad.ready())
        bad.close()


if __name__=="__main__":
    unittest.main()
