"""Next-candidate Chatik authenticated control ACK-ID reservation gate.

Pure session-scoped ledger. No sockets, serial, user data or actual sends.
TASK and INBOX have stable fixed 32-bit wire IDs. Quota frames use unique
ephemeral IDs. A collision, uncertain outcome, mode change or lost connection
must block reuse/close the old authenticated transport, never fake a receipt.
"""
from __future__ import annotations
from dataclasses import dataclass,field
import re
import secrets
import threading

MAX_IDS=8192
MAX_TRIES=64
TASK=re.compile(r"m5-task:[0-9a-f]{64}\Z")
INBOX=re.compile(r"m5-(?:task|quota):[0-9a-f]{64}\Z")
GEN=re.compile(r"[0-9a-f]{16}\Z")


@dataclass(frozen=True)
class Session:
    sequence:int

@dataclass(frozen=True)
class Reservation:
    session:Session
    domain:str
    wire_id:int
    identity:str=field(repr=False)

@dataclass(frozen=True)
class Pending:
    session:Session
    reservation:Reservation
    seq:int
    wire:bytes=field(repr=False)


class AckBook:
    def __init__(self,*,limit=MAX_IDS,random32=lambda:secrets.randbits(32)):
        if type(limit) is not int or not 1<=limit<=MAX_IDS or not callable(random32):
            raise ValueError("Invalid bounded ACK reservation ledger")
        self.limit=limit;self.random32=random32;self.lock=threading.RLock()
        self.session=None;self._session_seq=0;self._send_seq=0
        self.ids={};self.identities={};self.generations={};self.inbox_sent=set();self.wires={};self.quota_progress={}
        self.pending=None
    def open(self,*,authenticated_chatik=False,owner_mode=""):
        """Caller is trusted host; proof is actual authenticated new TLS session.
        Opening new epoch always revokes old objects, not a local fake reconnect.
        """
        with self.lock:
            self.close()
            if authenticated_chatik is not True or owner_mode!="chatik":return None
            self._session_seq+=1;self.session=Session(self._session_seq)
            return self.session
    def close(self):
        with self.lock:
            self.session=None;self.pending=None;self.ids.clear();self.identities.clear();self.generations.clear();self.inbox_sent.clear();self.wires.clear();self.quota_progress.clear()
    def valid(self,session):
        return isinstance(session,Session) and session is self.session
    def reserve_fixed(self,session,domain,wire_id,identity):
        """Stable task/inbox IDs cannot be regenerated to dodge collisions."""
        with self.lock:
            if not self.valid(session) or type(wire_id) is not int or not 1<=wire_id<=0xffffffff or type(identity) is not str:return None
            pattern=TASK if domain=="task" else INBOX if domain=="inbox" else None
            if pattern is None or not pattern.fullmatch(identity):return None
            old=self.ids.get(wire_id);key=(domain,identity)
            if old is not None:return old if old.domain==domain and old.identity==identity else None
            if key in self.identities or len(self.ids)>=self.limit:return None
            result=Reservation(session,domain,wire_id,identity)
            self.ids[wire_id]=result;self.identities[key]=result
            return result
    def reserve_quota(self,session,generation,count):
        """Reserve all distinct CQBEGIN/row/CQCOMMIT IDs atomically before
        transmission. No partial reservation on capacity or random collision.
        Exact repeated generation/count gives same immutable ID list.
        """
        with self.lock:
            if not self.valid(session) or type(generation) is not str or not GEN.fullmatch(generation) or type(count) is not int or not 0<=count<=5:return None
            old=self.generations.get(generation)
            if old is not None:return old if len(old)==count+2 else None
            needed=count+2
            if len(self.ids)+needed>self.limit:return None
            chosen=[]
            for _ in range(needed):
                for _ in range(MAX_TRIES):
                    try:ident=self.random32()
                    except Exception:return None
                    if type(ident) is int and 1<=ident<=0xffffffff and ident not in self.ids and ident not in chosen:
                        chosen.append(ident);break
                else:return None
            out=tuple(Reservation(session,"quota",ident,f"{generation}:{i}") for i,ident in enumerate(chosen))
            for r in out:self.ids[r.wire_id]=r;self.identities[(r.domain,r.identity)]=r
            self.generations[generation]=out;self.quota_progress[generation]=0
            return out
    def reserve_ping(self,session):
        """PING uses distinct marker ff fc and reserved zero, independent of ID map."""
        with self.lock:
            if not self.valid(session):return None
            key=("ping","ping")
            if key not in self.identities:self.identities[key]=Reservation(session,"ping",0,"ping")
            return self.identities[key]
    def _wire_matches(self,reservation,wire):
        if type(wire) is not bytes or not 1<=len(wire)<=256 or not wire.endswith(b"\n") or b"\n" in wire[:-1] or b"\r" in wire:return False
        domain=reservation.domain
        if domain=="ping":return wire==b"PING\n"
        try:
            parts=wire[:-1].decode("ascii").split(" ")
        except UnicodeError:return False
        if len(parts)<3 or any(not item for item in parts) or parts[1]!=f"{reservation.wire_id:08x}":return False
        if domain=="task":return len(parts)==4 and parts[0]=="TASK" and parts[2] in ("R","D","E")
        if domain=="inbox":return len(parts)==3 and parts[0] in ("INBOX","COMPLETE_INBOX")
        if domain=="quota":
            generation,ordinal=reservation.identity.split(":");index=int(ordinal)
            group=self.generations.get(generation)
            if group is None or parts[2]!=generation:return False
            if index==0:return len(parts)==4 and parts[0]=="CQBEGIN" and parts[3]==str(len(group)-2)
            if index==len(group)-1:return len(parts)==3 and parts[0]=="CQCOMMIT"
            return len(parts)==11 and parts[0]=="CQUOTA" and parts[3]==str(index-1)
        return False
    def begin(self,session,reservation,wire,*,voice_active=True):
        """One immutable pending write. Caller rechecks live scope/voice/owner
        immediately before physical write and uses exact offer object.
        """
        with self.lock:
            if not self.valid(session) or voice_active is not False or self.pending is not None or not isinstance(reservation,Reservation) or reservation.session is not session:
                return None
            if self.identities.get((reservation.domain,reservation.identity)) is not reservation or not self._wire_matches(reservation,wire):
                return None
            if reservation.domain=="quota":
                generation,ordinal=reservation.identity.split(":")
                if self.quota_progress.get(generation)!=int(ordinal):return None
                previous=self.wires.get(reservation.wire_id)
                if previous is not None and previous!=wire:return None
                self.wires[reservation.wire_id]=wire
            if reservation.domain=="inbox":
                verb,_,payload=wire.split(b" ",2)
                previous=self.wires.get(reservation.wire_id)
                if previous is not None and (payload!=previous or verb==b"COMPLETE_INBOX"):return None
                self.wires[reservation.wire_id]=payload
            self._send_seq+=1;self.pending=Pending(session,reservation,self._send_seq,wire)
            return self.pending
    def accept(self,session,pending,packet):
        """Return typed physical status only for exact marker/id/current offer.
        No inference of task progress, audible delivery or quota recovery.
        """
        with self.lock:
            if not self.valid(session) or self.pending is not pending or pending is None or pending.session is not session or type(packet) is not bytes or len(packet)!=7:
                return None
            r=pending.reservation
            marker=0xfc if r.domain=="ping" else 0xff
            if packet[:2]!=bytes((255,marker)) or int.from_bytes(packet[2:6],"big")!=r.wire_id:return None
            status=packet[-1]
            self.pending=None
            if r.domain=="inbox" and status in (0,3):self.inbox_sent.add(r.wire_id)
            if r.domain=="quota":
                generation,ordinal=r.identity.split(":")
                if status==0:self.quota_progress[generation]=int(ordinal)+1
                elif status!=1:self.quota_progress[generation]=-1
            return status
    def read(self,session,packet):
        """READ belongs only to an actually offered/ACKed INBOX identity in this
        live authenticated connection. Return its reservation, not a task ACK.
        """
        with self.lock:
            if not self.valid(session) or type(packet) is not bytes or len(packet)!=7 or packet[:2]!=b"\xff\xfe" or packet[-1]>16:return None
            ident=int.from_bytes(packet[2:6],"big");r=self.ids.get(ident)
            if r is None or r.domain!="inbox":return None
            if ident not in self.inbox_sent and (self.pending is None or self.pending.reservation is not r):return None
            return r
    def uncertain(self,session,pending):
        """Mandatory transport close on uncertain send/ACK or PTT interruption.
        Never begin another offer on this session, even for the same stable ID.
        Actual transport closure is responsibility of service caller.
        """
        with self.lock:
            if not self.valid(session) or self.pending is not pending or pending is None:return False
            self.close();return True
    def occupied_ids(self,session):
        with self.lock:return frozenset(self.ids) if self.valid(session) else frozenset()
