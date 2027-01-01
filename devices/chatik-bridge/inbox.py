"""Chatik-only Inbox queue candidate; no transport/storage I/O on import.
No default store: callers own exclusive encrypted atomic persistence and consent.
"""
from __future__ import annotations
import base64
import hashlib
import re
import threading
import time
from dataclasses import dataclass,field
from copy import deepcopy

NAMESPACE="ChatikDeviceBridge-V10/inbox-v1"
MAX_PENDING=128
MAX_LEDGER=4096
MAX_AGE=86400
HEX64=re.compile(r"[0-9a-f]{64}\Z")
EVENT=re.compile(r"m5-(task|quota):[0-9a-f]{64}\Z")
STATES={"queued","delivered","read","expired","revoked","conflict"}
ACTIVE={"queued","delivered"}
TYPES={"task-completed":"task","quota-restored":"quota"}

@dataclass(frozen=True)
class Notice:
    event_id:str=field(repr=False)
    kind:str
    slot:int
    at:int
    expires:int
    roster_revision:int|None=None
    def __post_init__(self):
        match=EVENT.fullmatch(self.event_id) if type(self.event_id) is str else None
        if not match or self.kind not in TYPES or TYPES[self.kind]!=match.group(1):
            raise ValueError("Invalid authorized notification type")
        if type(self.slot) is not int or not 0<=self.slot<=4 or type(self.at) is not int or type(self.expires) is not int or not 1704067200<=self.at<self.expires<=2147483647 or self.expires-self.at>MAX_AGE:
            raise ValueError("Invalid notification slot/time")
        if self.kind=="quota-restored":
            if type(self.roster_revision) is not int or not 0<=self.roster_revision<=2**53-1:
                raise ValueError("Committed current roster revision required")
        elif self.roster_revision is not None:raise ValueError("Unexpected roster revision")
    @property
    def digest(self):return hashlib.sha256(("chatik:inbox:1:"+self.event_id).encode("ascii")).hexdigest()
    @property
    def wire_id(self):return int(self.digest[:8],16) or 1
    @property
    def text(self):return f"P{self.slot+1} "+("TASK DONE" if self.kind=="task-completed" else "CODEX LIMITS RESTORED")
    def wire(self,first):
        # Durable attempted flag must commit BEFORE audible variant is offered.
        # All retries are silent; a lost ACK must never cause another beep.
        verb="COMPLETE_INBOX" if first else "INBOX"
        return f"{verb} {self.wire_id:08x} ".encode("ascii")+base64.b64encode(self.text.encode("ascii"))+b"\n"

@dataclass(frozen=True)
class Offer:
    session:int
    sequence:int
    wire_id:int
    wire:bytes=field(repr=False)
    event_id:str=field(repr=False)

def empty(binding):
    if type(binding) is not str or not HEX64.fullmatch(binding):raise ValueError("Explicit scoped pairing binding required")
    return {"version":1,"seq":0,"binding":binding,"rows":[]}

def _entry(note,state="queued",attempted=False):
    return {"event_id":note.event_id,"kind":note.kind,"slot":note.slot,"at":note.at,"expires":note.expires,
            "roster_revision":note.roster_revision,"state":state,"attempted":attempted}

def _notice(row):
    return Notice(**{k:row[k] for k in ("event_id","kind","slot","at","expires","roster_revision")})

def _validate(ledger,binding):
    if type(ledger) is not dict or set(ledger)!={"version","seq","binding","rows"} or type(ledger["version"]) is not int or ledger["version"]!=1 or type(ledger["seq"]) is not int or not 0<=ledger["seq"]<2**53 or ledger["binding"]!=binding or type(ledger["rows"]) is not list or len(ledger["rows"])>MAX_LEDGER:
        raise ValueError("Invalid private outbox ledger")
    ids=set();hashes=set();active=0
    for row in ledger["rows"]:
        if type(row) is not dict or set(row)!={"event_id","kind","slot","at","expires","roster_revision","state","attempted"} or row["state"] not in STATES or type(row["attempted"]) is not bool:
            raise ValueError("Invalid private outbox entry")
        note=_notice(row)
        if note.digest in hashes or note.wire_id in ids or row["state"] in ("read","delivered") and not row["attempted"]:
            raise ValueError("Invalid outbox identity or receipt")
        hashes.add(note.digest);ids.add(note.wire_id);active+=row["state"] in ACTIVE
    if active>MAX_PENDING:raise ValueError("Outbox pending capacity exceeded")

class InboxQueue:
    """store.namespace == NAMESPACE, store.binding == pairing-binding hash.
    store.load() returns strict ledger. store.replace(old_seq,new_ledger) must
    exclusively, atomically encrypt/commit and compare-and-swap before True.
    No plaintext or memory fallback in runtime; synthetic store only in tests.
    """
    def __init__(self,store,binding,*,authorize=lambda note:False,wall=time.time):
        if type(binding) is not str or not HEX64.fullmatch(binding) or getattr(store,"namespace",None)!=NAMESPACE or getattr(store,"binding",None)!=binding or not callable(authorize) or not callable(getattr(store,"load",None)) or not callable(getattr(store,"replace",None)):
            raise ValueError("Independent protected outbox required")
        self.store=store;self.binding=binding;self.authorize=authorize;self.wall=wall
        self.lock=threading.RLock();self.session=0;self.sequence=0
        self.pending=None;self.sent=set();self.connected=False;self.healthy=True
        self.retry_after=0;self.committed_revision=None
        self.data=deepcopy(store.load());_validate(self.data,binding)
    def _time(self):
        v=self.wall()
        return int(v) if type(v) in (float,int) and 1704067200<=v<=2147483647 else None
    def _allowed(self,notice,now,*,wire=False):
        try:return self.healthy and now is not None and notice.at<=now<notice.expires and self.authorize(notice) is True and (not wire or notice.kind!="quota-restored" or self.committed_revision==notice.roster_revision)
        except Exception:return False
    def _commit(self,rows):
        if not self.healthy:return False
        candidate={**self.data,"seq":self.data["seq"]+1,"rows":deepcopy(rows)}
        try:
            _validate(candidate,self.binding)
            if self.store.replace(self.data["seq"],deepcopy(candidate)) is not True:raise ValueError()
        except Exception:
            self.healthy=False;self.connected=False;self.pending=None;self.sent.clear();return False
        self.data=candidate;return True
    def _index(self,event_id):
        return next((i for i,row in enumerate(self.data["rows"]) if row["event_id"]==event_id),None)
    def _transition(self,i,state,*,attempted=None):
        rows=[dict(x) for x in self.data["rows"]];rows[i]["state"]=state
        if attempted is not None:rows[i]["attempted"]=attempted
        return self._commit(rows)
    def _expire_revoke(self,now):
        rows=[dict(row) for row in self.data["rows"]];changed=False
        for row in rows:
            if row["state"] not in ACTIVE:continue
            note=_notice(row)
            state="expired" if now is not None and now>=note.expires else "revoked" if not self._allowed(note,now) else None
            if state is not None:row["state"]=state;changed=True
        if changed and not self._commit(rows):return False
        if self.pending is not None and any(r["event_id"]==self.pending.event_id and r["state"] not in ACTIVE for r in rows):
            self.pending=None
        return True
    def enqueue(self,notice):
        if not isinstance(notice,Notice):return "invalid"
        with self.lock:
            now=self._time()
            if not self.healthy or not self._expire_revoke(now):return "storage_error"
            i=self._index(notice.event_id)
            if i is not None:
                row=self.data["rows"][i]
                return row["state"] if _notice(row)==notice else "conflict"
            if not self._allowed(notice,now):return "denied"
            if any(_notice(row).wire_id==notice.wire_id for row in self.data["rows"]):return "conflict"
            if len(self.data["rows"])>=MAX_LEDGER or sum(row["state"] in ACTIVE for row in self.data["rows"])>=MAX_PENDING:return "full"
            return "queued" if self._commit([*self.data["rows"],_entry(notice)]) else "storage_error"
    def connect(self,*,authenticated_chatik=False,owner_mode=""):
        with self.lock:
            self.disconnect()
            if authenticated_chatik is not True or owner_mode!="chatik" or not self.healthy:return False
            self.session+=1;self.connected=True
            return True
    def disconnect(self):
        with self.lock:
            self.connected=False;self.pending=None;self.sent.clear()
            self.committed_revision=None;self.retry_after=0
    def roster_committed(self,revision,*,session):
        """Actual physical CQCOMMIT accepted evidence only."""
        with self.lock:
            if not self.connected or self.session!=session or type(revision) is not int or not 0<=revision<=2**53-1:return False
            if self.committed_revision is not None and revision<self.committed_revision:return False
            self.committed_revision=revision;return True
    def revoke(self):
        """Actual mode/consent loss. Invalidate queued AND delivered pending.
        Device may already display delivered content; no remote erase claim.
        """
        with self.lock:
            self.disconnect()
            return self._commit([{**x,"state":"revoked"} if x["state"] in ACTIVE else x for x in self.data["rows"]])
    def offer(self,*,voice_active=True,occupied_ids=()):
        """Only authenticated Chatik control, one immutable offer. Caller must
        reserve the entire connection ACK-ID namespace against TASK/CQ.
        No actual sending from this module.
        """
        with self.lock:
            now=self._time()
            if not self.connected or not self.healthy or voice_active is not False or self.pending is not None or now is None or now<self.retry_after:return None
            if not self._expire_revoke(now):return None
            for i,row in enumerate(self.data["rows"]):
                if row["state"] not in ACTIVE:continue
                note=_notice(row)
                if note.wire_id in self.sent or note.wire_id in occupied_ids or not self._allowed(note,now,wire=True):continue
                first=not row["attempted"]
                if first and not self._transition(i,row["state"],attempted=True):return None
                if not self._allowed(note,self._time(),wire=True):return None
                self.sequence+=1
                self.pending=Offer(self.session,self.sequence,note.wire_id,note.wire(first),note.event_id)
                return self.pending
            return None
    def _received(self,offer):
        if not self.connected or self.pending is not offer or offer.session!=self.session:return None
        idx=self._index(offer.event_id)
        if idx is None:return None
        note=_notice(self.data["rows"][idx])
        if not self._allowed(note,self._time(),wire=True):return None
        return idx
    def acknowledge(self,offer,packet):
        """Real physical ff ff idBE status. Exact immutable offer identity."""
        with self.lock:
            if not isinstance(offer,Offer) or type(packet) is not bytes or len(packet)!=7 or packet[:2]!=b"\xff\xff" or int.from_bytes(packet[2:6],"big")!=offer.wire_id:return "ignored"
            idx=self._received(offer)
            if idx is None:
                if self.pending is offer:
                    self.pending=None;self._expire_revoke(self._time())
                return "ignored"
            self.pending=None;code=packet[-1]
            if code in (0,3):
                state="read" if code==3 else "delivered"
                if not self._transition(idx,state):return "storage_error"
                self.sent.add(offer.wire_id);return state
            if code==4:return "conflict" if self._transition(idx,"conflict") else "storage_error"
            self.retry_after=(self._time() or 0)+3
            return "full" if code==2 else "busy" if code==1 else "invalid"
    def timeout(self,offer):
        with self.lock:
            if self.pending is not offer or not self.connected:return "ignored"
            self.pending=None;self.retry_after=(self._time() or 0)+3
            return "unconfirmed"
    def read(self,packet,*,session):
        """Authenticated READ ff fe + idBE + unread 0..16. Known sent or current
        pending ID only; device-only or late receipts cannot mutate this ledger.
        """
        with self.lock:
            if not self.connected or session!=self.session or type(packet) is not bytes or len(packet)!=7 or packet[:2]!=b"\xff\xfe" or packet[-1]>16:return "ignored"
            ident=int.from_bytes(packet[2:6],"big")
            if ident not in self.sent and (self.pending is None or self.pending.wire_id!=ident):return "ignored"
            idx=next((i for i,row in enumerate(self.data["rows"]) if _notice(row).wire_id==ident),None)
            if idx is None:return "ignored"
            row=self.data["rows"][idx];note=_notice(row)
            if row["state"] not in ACTIVE or not row["attempted"] or not self._allowed(note,self._time(),wire=True):return "ignored"
            if not self._transition(idx,"read"):return "storage_error"
            self.sent.add(ident)
            if self.pending and self.pending.wire_id==ident:self.pending=None
            return "read"
    def reserved_ids(self):
        with self.lock:return frozenset(_notice(row).wire_id for row in self.data["rows"])
