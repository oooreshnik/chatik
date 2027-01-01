"""Explicitly activated Chatik-only TLS host. No startup or listener on import.

Trusted owner/controller must supply newly provisioned Chatik pairing+TLS
context, a ready bounded sink, and authorization. Tests inject fake listeners
and streams; this module has not been run with a device or production ports.
"""
from __future__ import annotations

import base64
import hashlib
import re
import socket
import ssl
import threading
import time
from dataclasses import dataclass, field

from protocol import (ChatikPairing, PCMDecoder, QuotaSnapshot, QuotaTransaction,
                      PRIVATE, accept_tls_channel, FRAME_BYTES)
import ipaddress

TASK_ID = re.compile(r"m5-task:[0-9a-f]{64}\Z")
TASK_TEXT = re.compile(r"P[1-5] #[0-9A-F]{8} (?:RUNNING|THINKING|READING|EDITING|CHECKING|TOOL|CHECK PC|RESPONDING|PLANNING|TESTING|BUILDING|REVIEWING|DONE|ERROR)\Z")


def close_socket(sock):
    if sock is not None:
        try:
            sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        try:
            sock.close()
        except OSError:
            pass


def private_peer(address):
    try:
        addr = ipaddress.IPv4Address(address)
        return any(addr in subnet for subnet in PRIVATE)
    except (ValueError,TypeError):
        return False


def listener(pair, role):
    """No wildcard or port probing. Call only during explicit start."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        if hasattr(socket,"SO_EXCLUSIVEADDRUSE"):
            sock.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        sock.bind((pair.host,pair.voice_port if role=="voice" else pair.control_port))
        sock.listen(1)
        sock.settimeout(.25)
        return sock
    except BaseException:
        close_socket(sock)
        raise


@dataclass(frozen=True)
class TaskCommand:
    event_id: str
    text: str
    state: str
    def __post_init__(self):
        if type(self.event_id) is not str or not TASK_ID.fullmatch(self.event_id) or type(self.text) is not str or not TASK_TEXT.fullmatch(self.text) or self.state not in ("R","D","E"):
            raise ValueError("Invalid trusted task projection")
        expected=self.event_id[-8:].upper()
        if self.text.split()[1] != "#"+expected or (self.state=="D")!=self.text.endswith(" DONE") or (self.state=="E")!=self.text.endswith(" ERROR"):
            raise ValueError("Conflicting task evidence")
    @property
    def wire_id(self):
        return int(hashlib.sha256(("task:"+self.event_id).encode("ascii")).hexdigest()[:8],16) or 1
    @property
    def wire(self):
        return f"TASK {self.wire_id:08x} {self.state} ".encode("ascii")+base64.b64encode(self.text.encode("ascii"))+b"\n"


@dataclass
class _PendingTask:
    command: TaskCommand
    deadline: float
    reply: object = field(repr=False)


class ChatikBridge:
    """One owner-authorized private listener pair, one stream per role.

    Only actual authenticated TLS Chatik v1 wire returns OK. No auto-start,
    plaintext fallback, Dot import, legacy credentials, broad firewall change
    or discovery. Audio passed in memory to ready sink; no persistent PCM.
    Durable inbox/physical pairing provisioning are deliberately not implemented.
    """

    def __init__(self,pairing,tls_context,sink,*,authorized=lambda:False,quota_source=lambda:None,quota_result=lambda snapshot,result:None,channel_status=lambda role,state:None,listen=listener,wall=time.time,monotonic=time.monotonic,max_frames=4500):
        if not isinstance(pairing,ChatikPairing) or not isinstance(tls_context,ssl.SSLContext) or tls_context.protocol!=ssl.PROTOCOL_TLS_SERVER or tls_context.minimum_version<ssl.TLSVersion.TLSv1_2:
            raise ValueError("Reviewed Chatik pairing and TLS server context required")
        if not callable(authorized) or not callable(quota_source) or not callable(quota_result) or not callable(channel_status) or not callable(listen) or not all(callable(getattr(sink,k,None)) for k in ("ready","begin","frame","release","abort")):
            raise ValueError("Ready scoped consumer required")
        if type(max_frames) is not int or not 5<=max_frames<=4500:
            raise ValueError("Invalid audio window")
        self.pairing=pairing;self.tls=tls_context;self.sink=sink
        self.authorized=authorized;self.quota_source=quota_source;self.quota_result=quota_result;self.channel_status=channel_status;self._listen=listen
        self.wall=wall;self.clock=monotonic;self.max_frames=max_frames
        self._stop=threading.Event();self._voice=threading.Event();self._lock=threading.RLock()
        self._listeners={};self._clients={};self._threads=[]
        self._task=None;self._last_quota_generation=None;self._closed=False;self._task_ids={}

    def allowed(self):
        try:return self.authorized() is True
        except Exception:return False

    def running(self):
        with self._lock:return len(self._listeners)==2 and not self._stop.is_set() and self.allowed()

    def start(self,*,owner_confirmed=False,owner_mode="",before_workers=lambda:True):
        if owner_confirmed is not True or owner_mode!="chatik" or not self.allowed() or self.sink.ready() is not True or not callable(before_workers):
            raise PermissionError("Explicit Devices Chatik enable and ready audio consumer required")
        with self._lock:
            if self._closed:raise PermissionError("Stopped bridge cannot be restarted")
            if self._listeners:return
            opened={}
            try:
                # Reserve both ports before any worker starts. Conflict fails
                # closed; never stop another program, search or change ports.
                for role in ("voice","control"):opened[role]=self._listen(self.pairing,role)
                # Queue the parent listening event after BOTH binds but before
                # any voice/control worker can emit a connected or B/F frame.
                # Failure/backpressure rolls back both own listeners.
                if not self.allowed() or self.sink.ready() is not True or before_workers() is not True:
                    raise OSError("Private listener startup barrier failed")
            except BaseException:
                for s in opened.values():close_socket(s)
                raise
            self._listeners=opened;self._stop.clear()
            for role,s in opened.items():
                worker=threading.Thread(target=self._serve,args=(role,s),daemon=True,name="chatik-v10-"+role)
                self._threads.append(worker);worker.start()

    def submit_task(self,command,reply):
        if not isinstance(command,TaskCommand) or not callable(reply) or not self.running() or not self.allowed():
            return "unavailable"
        with self._lock:
            previous=self._task_ids.get(command.wire_id)
            if previous is not None and previous!=command.event_id:return "conflict"
            if previous is None and len(self._task_ids)>=4096:return "full"
            if self._task is not None:
                if self.clock()<self._task.deadline:return "busy"
                self._finish_task("unconfirmed",self._task)
            self._task_ids[command.wire_id]=command.event_id
            self._task=_PendingTask(command,self.clock()+3.5,reply)
        return "pending" # not delivered/accepted; physical ACK returns callback

    def _finish_task(self,result,expected=None):
        with self._lock:
            p=self._task
            if expected is not None and p is not expected:return
            self._task=None
        if p is not None:
            try:p.reply(result)
            except Exception:pass

    def stop(self):
        self._stop.set()
        with self._lock:
            self._closed=True
            sockets=list(self._listeners.values())+list(self._clients.values())
            workers=self._threads[:];self._listeners={};self._threads=[]
        for s in sockets:close_socket(s)
        for t in workers:
            if t is not threading.current_thread():t.join(4)
        self._finish_task("unconfirmed")

    def _serve(self,role,server):
        try:
            while not self._stop.is_set() and self.allowed():
                try:raw,addr=server.accept()
                except socket.timeout:continue
                except OSError:break
                if not private_peer(addr[0]):close_socket(raw);continue
                client=raw;authenticated=False
                try:
                    with self._lock:self._clients[role]=raw
                    raw.settimeout(3)
                    client=self.tls.wrap_socket(raw,server_side=True)
                    with self._lock:self._clients[role]=client
                    ready=(self.sink.ready() is True and not self._voice.is_set()) if role=="voice" else not self._voice.is_set()
                    if not self.allowed() or self._stop.is_set() or not accept_tls_channel(client,role,self.pairing,owner_mode="chatik",owner_enabled=True,ready=ready,still_allowed=lambda:self.allowed() and not self._stop.is_set() and not self._voice.is_set() and (role!='voice' or self.sink.ready() is True)):
                        continue
                    authenticated=True
                    self.channel_status(role,'connected')
                    if role=="voice":
                        self._voice.set()
                        try:self._receive_pcm(client)
                        finally:self._voice.clear()
                    else:self._control(client)
                except Exception:
                    pass # fixed status only, no raw socket/PCM/auth in logs
                finally:
                    if authenticated:
                        try:self.channel_status(role,'disconnected')
                        except Exception:pass
                    with self._lock:self._clients.pop(role,None)
                    close_socket(client)
        finally:
            close_socket(server)
            with self._lock:
                if self._listeners.get(role) is server:self._listeners.pop(role,None)

    def _receive_pcm(self,client):
        """One PTT utterance/session. Fake authenticated streams in unit tests."""
        decoder=PCMDecoder(self.max_frames)
        begun=False;ended=False;frames=0
        start=self.clock();last=start
        try:
            while self.allowed() and not self._stop.is_set() and self.sink.ready() is True:
                if self.clock()-last>3:raise TimeoutError
                client.settimeout(.25)
                try:data=client.recv(4096)
                except socket.timeout:continue
                if not data:break
                last=self.clock()
                events=decoder.feed(data)
                if any(e.kind=="end" for e in events[:-1]):
                    raise ValueError("Unexpected second utterance")
                for event in events:
                    if not self.allowed():raise PermissionError
                    if event.kind=="frame":
                        frames+=1
                        if frames>50*(max(0,self.clock()-start)+1):raise ValueError("Audio rate exceeded")
                        if not begun:
                            begun=True
                            if self.sink.begin() is not True:raise ValueError("Sink unavailable")
                        if self.sink.frame(event.frame) is not True:raise ValueError("Sink backpressure")
                    elif event.kind=="end" and begun and frames>=5 and decoder.finish():
                        if self.sink.release() is not True:raise ValueError("Release unavailable")
                        ended=True;return True
            return False
        except Exception:
            return False
        finally:
            decoder.abort()
            if begun and not ended:
                try:self.sink.abort()
                except Exception:pass

    def _control_available(self):
        return not self._stop.is_set() and self.allowed() and not self._voice.is_set()

    def _exchange(self,client,wire,marker,ident,deadline=None):
        if not self._control_available():raise EOFError
        client.settimeout(.5);client.sendall(wire)
        end=self.clock()+2.5 if deadline is None else min(self.clock()+2.5,deadline);buf=bytearray()
        while self._control_available() and self.clock()<end:
            client.settimeout(min(.2,max(.001,end-self.clock())))
            try:data=client.recv(7-len(buf))
            except socket.timeout:continue
            if not data:raise EOFError
            buf.extend(data)
            if len(buf)==7:
                if buf[0]!=255:raise ValueError("Malformed control response")
                if buf[1]==marker and int.from_bytes(buf[2:6],"big")==ident:return bytes(buf)
                # READ/ASK receipts for other messages have no local side effect.
                if buf[1] not in (0xff,0xfc,0xfe,0xfd):raise ValueError("Unknown control response")
                buf.clear()
        raise TimeoutError

    def _control(self,client):
        next_ping=0;last=0;tx=None
        try:
            while self._control_available():
                now=self.clock()
                if now>=next_ping:
                    pong=self._exchange(client,b"PING\n",0xfc,0)
                    if pong[-1]!=0:raise ValueError("Control ping rejected")
                    next_ping=self.clock()+2
                if self.clock()-last<.35:
                    self._stop.wait(.025);continue
                # Pending actual task update gets one physical ACK. No retry
                # inside host: desktop projection owns stable-ID retry.
                with self._lock:p=self._task
                if p is not None:
                    if self.clock()>=p.deadline:self._finish_task("unconfirmed",p);continue
                    try:
                        packet=self._exchange(client,p.command.wire,0xff,p.command.wire_id,p.deadline)
                        code={0:"accepted",1:"busy",2:"full",4:"conflict"}.get(packet[-1],"invalid")
                        self._finish_task(code,p)
                    except (OSError,TimeoutError,EOFError,ValueError):
                        self._finish_task("unconfirmed",p);raise
                    last=self.clock();continue
                if tx is None:
                    snapshot=self.quota_source()
                    if isinstance(snapshot,QuotaSnapshot) and snapshot.generation!=self._last_quota_generation:
                        # Each reconnect needs a NEW immutable source generation;
                        # repeated old committed generation remains stale on V10.
                        self._last_quota_generation=snapshot.generation
                        tx=QuotaTransaction(snapshot)
                if tx is not None:
                    line=tx.offer(authenticated_chatik=True,voice_active=False,now=int(self.wall()))
                    if line is None:
                        if tx.state=="failed":
                            self.quota_result(tx.snapshot,'failed');tx=None
                        else:self._stop.wait(.025)
                        continue
                    ident=int(line.split()[1],16)
                    packet=self._exchange(client,line,0xff,ident)
                    state=tx.acknowledge(packet)
                    if state=="committed" or tx.state=="failed":
                        self.quota_result(tx.snapshot,'committed' if state=='committed' else 'failed');tx=None
                    last=self.clock();continue
                self._stop.wait(.05)
        finally:
            if tx is not None:
                try:self.quota_result(tx.snapshot,'unconfirmed')
                except Exception:pass
            # Uncertain transaction is abandoned; reconnect requires full
            # immutable snapshot and actual authorization again. No stale replay.
            self._finish_task("unconfirmed")
