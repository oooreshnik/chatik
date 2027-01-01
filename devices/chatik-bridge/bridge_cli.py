"""Manual Chatik-only child-process entrypoint. No listener on import.

--serve requires trusted parent inherited pipes and an owner-approved bootstrap,
independently provisioned encrypted Chatik TLS key/cert, real ready consumer.
--self-test is fake-only. No default/autostart, token args, recording or Dot.
"""
from __future__ import annotations
import argparse
import json
import os
from pathlib import Path
import queue
import stat
import sys
import threading
import time
import unittest
from protocol import ChatikPairing, QuotaRow, QuotaSnapshot
from private_tls import load_context
from service import ChatikBridge,TaskCommand

MAX_LINE=4096
MAX_PIPE_PACKETS=64

def inherited_pipe(stream):
    try:
        fd=stream.fileno()
        if os.name=="nt":
            import ctypes as c, msvcrt
            from ctypes import wintypes as w
            get=c.WinDLL("kernel32",use_last_error=True).GetFileType
            get.argtypes=[w.HANDLE];get.restype=w.DWORD
            return get(msvcrt.get_osfhandle(fd))==3
        return stat.S_ISFIFO(os.fstat(fd).st_mode)
    except (OSError,ValueError,AttributeError):return False

def safe_line(stream):
    raw=stream.readline(MAX_LINE+1)
    if not raw:return None
    if len(raw)>MAX_LINE or not raw.endswith(b"\n"):raise ValueError("Invalid private controller frame")
    def pairs(items):
        result={}
        for key,value in items:
            if key in result:raise ValueError("Duplicate controller field")
            result[key]=value
        return result
    def bad_constant(value):
        raise ValueError("Invalid controller constant")
    obj=json.loads(raw,object_pairs_hook=pairs,parse_constant=bad_constant)
    if type(obj) is not dict:raise ValueError("Invalid private controller frame")
    return obj

def bootstrap(stream):
    obj=safe_line(stream)
    keys={"version","mode","owner_confirmed","consumer_ready","host","voice_port","pairing_token","key_password"}
    if obj is None or set(obj)!=keys or type(obj["version"]) is not int or obj["version"]!=1 or obj["mode"]!="chatik" or obj["owner_confirmed"] is not True or obj["consumer_ready"] is not True:
        raise PermissionError("Explicit scoped Devices controller approval required")
    pairing=ChatikPairing(obj["host"],obj["voice_port"],obj["pairing_token"])
    password=obj["key_password"]
    if type(password) is not str or not 16<=len(password)<=256 or any(ord(x)<32 for x in password):raise ValueError("Invalid protected TLS key")
    return pairing,password

class PipeSink:
    """Bounded PRIVATE stdout binary pipe, never terminal/base64/audio log.

    One-byte tag + uint16 BE length + exact body; B=begin F=PCM640
    E=physical release A=abort J=bounded sanitized JSON.
    Queue overflow/disconnect closes authorization. Parent discards unfinished
    utterance on EOF or missing E. No persistent recordings.
    """
    def __init__(self,stream):
        self.stream=stream;self.queue=queue.Queue(MAX_PIPE_PACKETS)
        self.live=threading.Event();self.live.set()
        self.thread=threading.Thread(target=self._writer,daemon=True,name="chatik-private-pipe")
        self.thread.start()
    def _writer(self):
        try:
            while self.live.is_set() or not self.queue.empty():
                try:packet=self.queue.get(timeout=.1)
                except queue.Empty:continue
                try:
                    if self.stream.write(packet)!=len(packet):raise OSError()
                    self.stream.flush()
                finally:self.queue.task_done()
        except (OSError,ValueError):self.live.clear()
    def ready(self):return self.live.is_set()
    def _packet(self,tag,data=b""):
        if not self.ready() or type(data) is not bytes or tag not in (b"B",b"F",b"E",b"A",b"J") or (tag==b"F" and len(data)!=640) or (tag==b"J" and not 1<=len(data)<=1024) or (tag in (b"B",b"E",b"A") and data):
            self.live.clear();return False
        try:self.queue.put_nowait(tag+len(data).to_bytes(2,"big")+data);return True
        except queue.Full:self.live.clear();return False
    def begin(self):return self._packet(b"B")
    def frame(self,frame):return self._packet(b"F",frame)
    def release(self):return self._packet(b"E")
    def abort(self):return self._packet(b"A")
    def status(self,kind,**fields):
        # Service-generated finite enum and attempt ID, never task text/IDs.
        valid=(kind=="listening" and not fields) or (
            kind=="task-result" and set(fields)=={"attempt_id","result"} and
            type(fields["attempt_id"]) is int and fields["attempt_id"]>0 and
            fields["result"] in ("unavailable","busy","accepted","unconfirmed","full","conflict","invalid")
        ) or (
            kind=="quota-result" and set(fields)=={"roster_revision","result"} and
            type(fields["roster_revision"]) is int and fields["roster_revision"]>=0 and
            fields["result"] in ("committed","failed","unconfirmed")
        ) or (
            kind=="channel" and set(fields)=={"role","state"} and
            fields["role"] in ("voice","control") and fields["state"] in ("connected","disconnected")
        )
        if not valid:self.live.clear();return False
        return self._packet(b"J",json.dumps({"kind":kind,**fields},ensure_ascii=True,separators=(",",":")).encode("ascii"))
    def close(self):
        self.live.clear()
        if threading.current_thread() is not self.thread:self.thread.join(.5)

class Controller:
    """Narrow main->bridge messages over inherited parent pipe."""
    def __init__(self,sink):
        self.sink=sink
        self.snapshot=None;self.last_revision=-1;self.last_attempt=0;self.lock=threading.RLock();self.revisions={}
        self.control_connected=False
    def quota(self):
        with self.lock:
            if not self.control_connected:return None
            snapshot,self.snapshot=self.snapshot,None
            return snapshot # one logical attempt; no replay on reconnect
    def quota_result(self,snapshot,result):
        with self.lock:
            revision=self.revisions.pop(snapshot.generation,None)
            if revision is not None:self.sink.status("quota-result",roster_revision=revision,result=result if self.control_connected else "unconfirmed")
    def channel(self,role,state,bridge=None):
        with self.lock:
            if role=="control":
                self.control_connected=state=="connected"
                if not self.control_connected:
                    # Even a roster never selected by the control worker is
                    # invalidated. Resolve all correlations BEFORE disconnect
                    # status so parent never sees stale committed on reconnect.
                    self.snapshot=None
                    stale=tuple(self.revisions.values());self.revisions.clear()
                    for revision in stale:self.sink.status("quota-result",roster_revision=revision,result="unconfirmed")
                    # Catch a task enqueued in the narrow interval after the
                    # control worker's own finally but before this callback.
                    if bridge is not None:bridge._finish_task("unconfirmed")
            return self.sink.status("channel",role=role,state=state)
    def consume(self,record,bridge,*,now=None):
        if type(record) is not dict:raise ValueError("Invalid private controller frame")
        if record=={"kind":"stop"}:return False
        if record.get("kind")=="quota":
            if set(record)!={"kind","roster_revision","confirmed_at","rows"} or type(record["roster_revision"]) is not int or record["roster_revision"]<=self.last_revision or type(record["rows"]) is not list or len(record["rows"])>5:
                raise ValueError("Invalid authorized quota roster")
            current=int(time.time()) if now is None else now
            at=record["confirmed_at"]
            if type(at) is not int or not 0<=current-at<=5:raise ValueError("Snapshot requires actual fresh source")
            names={"slot","observed_at","status","five_remaining","five_reset","week_remaining","week_reset"}
            if any(type(x) is not dict or set(x)!=names for x in record["rows"]):raise ValueError("Invalid public quota row")
            snap=QuotaSnapshot.from_rows([QuotaRow(**x) for x in record["rows"]],confirmed_at=at)
            with self.lock:
                self.last_revision=record["roster_revision"]
                if not self.control_connected:
                    # Parent may have written before seeing disconnect packet.
                    self.sink.status("quota-result",roster_revision=self.last_revision,result="unconfirmed")
                    return True
                if self.revisions:raise ValueError("One quota correlation at a time")
                self.snapshot=snap
                self.revisions[snap.generation]=self.last_revision
            return True # host accepted data, NOT device ACK
        if record.get("kind")=="task":
            if set(record)!={"kind","attempt_id","event_id","text","state"} or type(record["attempt_id"]) is not int or record["attempt_id"]<=self.last_attempt:
                raise ValueError("Invalid task attempt")
            attempt=record["attempt_id"];self.last_attempt=attempt
            command=TaskCommand(record["event_id"],record["text"],record["state"])
            report=lambda result:self.sink.status("task-result",attempt_id=attempt,result=result)
            with self.lock:
                if not self.control_connected:report("unavailable");return True
                result=bridge.submit_task(command,report)
                if result!="pending":report(result)
            return True
        raise ValueError("Unsupported private controller event")

def serve():
    source,dest=sys.stdin.buffer,sys.stdout.buffer
    if not inherited_pipe(source) or not inherited_pipe(dest):raise PermissionError("Private inherited Devices pipes required")
    pair,password=bootstrap(source)
    local=os.environ.get("LOCALAPPDATA")
    if not local:raise ValueError("Private Chatik Devices root unavailable")
    context=load_context(password=password,app_private_root=Path(local)/"Chatik"/"Devices")
    del password
    sink=PipeSink(dest);controller=Controller(sink)
    bridge=ChatikBridge(pair,context,sink,authorized=sink.ready,quota_source=controller.quota,quota_result=controller.quota_result,channel_status=lambda role,state:controller.channel(role,state,bridge))
    try:
        bridge.start(owner_confirmed=True,owner_mode="chatik",before_workers=lambda:sink.status("listening"))
        while sink.ready():
            record=safe_line(source)
            if record is None or not controller.consume(record,bridge):break
    finally:
        bridge.stop();sink.close()

def main(argv=None):
    parser=argparse.ArgumentParser(description="Chatik-only V10 Bridge candidate")
    group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--self-test",action="store_true",help="Run synthetic protocol tests only")
    group.add_argument("--serve",action="store_true",help="Explicit trusted Devices child process: no token args, no autostart")
    args=parser.parse_args(argv)
    if args.self_test:
        # Explicit modules must also exist in the packed runtime. Never pass an
        # empty discovery suite (one-file freezers do not unpack .py sources).
        import test_protocol
        import test_service
        import test_inbox
        suite=unittest.TestSuite([unittest.defaultTestLoader.loadTestsFromModule(x) for x in (test_protocol,test_service,test_inbox)])
        if suite.countTestCases()<31:return 1
        return 0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1
    try:serve();return 0
    except Exception:
        sys.stderr.write("Chatik Bridge unavailable: approved private Devices transport/provisioning required.\n")
        return 1

if __name__=="__main__":raise SystemExit(main())
