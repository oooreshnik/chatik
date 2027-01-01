"""Next opt-in Chatik Inbox control candidate. NOT part of frozen package.

Extends existing ChatikBridge authenticated TLS listener without changing
legacy/frozen sources. Protected Inbox + shared ACK book, bounded storage
worker. No import/start side effects, no CLI or packaging integration.
"""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor
import socket
import threading
from control_ack_book import AckBook
from inbox import InboxQueue,Notice,_notice
from protected_inbox_store import ProtectedInboxStore
from protocol import QuotaSnapshot,QuotaTransaction
from service import ChatikBridge,TaskCommand


class StoreWorker:
    """One bounded storage executor; no Windows DPAPI/CAS on control/audio."""
    def __init__(self):
        self.exec=ThreadPoolExecutor(max_workers=1,thread_name_prefix="chatik-inbox-store")
        self.slots=threading.BoundedSemaphore(8);self.lock=threading.Lock();self.closed=False
    def submit(self,fn,*args,**kwargs):
        with self.lock:
            if self.closed or not self.slots.acquire(False):return None
            try:f=self.exec.submit(fn,*args,**kwargs)
            except Exception:
                self.slots.release();return None
            f.add_done_callback(lambda _:self.slots.release())
            return f
    def finish(self,fn):
        # Exactly one ordered finalizer after bounded queued work. No new
        # submissions are accepted, caller may wait boundedly then terminate
        # the child process if native storage did not finish in time.
        with self.lock:
            if self.closed:return None
            self.closed=True
            try:future=self.exec.submit(fn)
            finally:self.exec.shutdown(wait=False,cancel_futures=False)
            return future


class ChatikInboxBridge(ChatikBridge):
    """Separate future host. Constructor and start both default deny Inbox.

    Trusted main provisions ProtectedInboxStore and exact current scope,
    authorization, roster revision evidence, and confirmed logical Notice.
    No unreviewed CLI/renderer entry, no automatic discovery or live invocation.
    """
    def __init__(self,pairing,tls_context,sink,*,inbox,owner_inbox_authorized=lambda:False,
                 quota_revision=lambda snapshot:None,notice_status=lambda event,status:None,
                 **kwargs):
        if not isinstance(inbox,InboxQueue) or not isinstance(inbox.store,ProtectedInboxStore) or not all(callable(x) for x in (owner_inbox_authorized,quota_revision,notice_status)):
            raise ValueError("Protected scoped Inbox and trusted owner callbacks required")
        super().__init__(pairing,tls_context,sink,**kwargs)
        self.inbox=inbox;self.inbox_authorized=owner_inbox_authorized
        self.quota_revision=quota_revision;self.notice_status=notice_status
        self.storage=None;self._worker_lock=threading.Lock()
        self._inbox_enabled=False;self._storage_lost=threading.Event();self._revoke_requested=False
    def _inbox_allowed(self):
        try:return self._inbox_enabled and not self._storage_lost.is_set() and self.allowed() and self.inbox_authorized() is True
        except Exception:return False
    def enable_inbox(self,*,owner_confirmed=False,owner_mode=""):
        """Explicit independent authorization even for synthetic isolated session.
        Runtime start must also enforce existing TLS/device owner guard.
        """
        if owner_confirmed is not True or owner_mode!="chatik" or not self.allowed() or self.inbox_authorized() is not True:
            raise PermissionError("Explicit scoped Chatik Inbox consent required")
        with self._worker_lock:
            if self._closed:raise PermissionError("Stopped bridge cannot be restarted")
            if self.storage is None:self.storage=StoreWorker()
            self._inbox_enabled=True
    def start(self,*,owner_confirmed=False,owner_mode="",inbox_confirmed=False):
        if inbox_confirmed is not True:raise PermissionError("Explicit Inbox opt-in required")
        self.enable_inbox(owner_confirmed=owner_confirmed,owner_mode=owner_mode)
        try:super().start(owner_confirmed=owner_confirmed,owner_mode=owner_mode)
        except Exception:
            self.stop();raise
    def _submit(self,fn,*args,**kwargs):
        with self._worker_lock:
            worker=self.storage
        if worker is None:return None
        return worker.submit(fn,*args,**kwargs)
    def _report(self,event_id,result):
        try:self.notice_status(event_id,result)
        except Exception:pass
    def enqueue_notice(self,notice,*,owner_confirmed=False):
        """Actual logical source event only; async store result, never accepted
        by physical device merely because this method enqueues a worker future.
        """
        if owner_confirmed is not True or not self._inbox_allowed() or not isinstance(notice,Notice):return None
        def enqueue():
            if not self._inbox_allowed():return "denied"
            result=self.inbox.enqueue(notice)
            self._report(notice.event_id,result)
            if result=="storage_error":self._storage_lost.set()
            return result
        return self._submit(enqueue)
    def _connect_store(self):
        if not self._inbox_allowed() or not self.inbox.connect(authenticated_chatik=True,owner_mode="chatik"):
            return None
        # All existing stable/tombstoned Inbox IDs are reserved before the
        # session can emit tasks or allocate quota IDs.
        with self.inbox.lock:
            ids=tuple((_notice(row).wire_id,row["event_id"]) for row in self.inbox.data["rows"])
            return self.inbox.session,ids
    def _offer_store(self,occupied):
        if not self._inbox_allowed():return None
        offer=self.inbox.offer(voice_active=False,occupied_ids=occupied)
        if not self.inbox.healthy:self._storage_lost.set()
        if offer is None:return None
        with self.inbox.lock:
            idx=self.inbox._index(offer.event_id)
            if idx is None:return None
            return offer,_notice(self.inbox.data["rows"][idx])
    def _notice_allowed(self,notice,store_session,committed_generation):
        try:
            now=int(self.wall())
            if not self._inbox_allowed() or not notice.at<=now<notice.expires or self.inbox.authorize(notice) is not True:return False
            if notice.kind!="quota-restored":return True
            current=self.quota_source()
            return isinstance(current,QuotaSnapshot) and current.generation==committed_generation and self.quota_revision(current)==notice.roster_revision and self.inbox.session==store_session and self.inbox.committed_revision==notice.roster_revision
        except Exception:return False
    def _store_receipt(self,offer,packet=None,*,session=None,timeout=False):
        if timeout:
            result=self.inbox.timeout(offer)
        elif not self._inbox_allowed():return "ignored"
        elif offer is not None:
            result=self.inbox.acknowledge(offer,packet)
        else:
            result=self.inbox.read(packet,session=session)
        if result=="storage_error":self._storage_lost.set()
        if offer is not None:self._report(offer.event_id,result)
        return result
    def _submit_read(self,reservation,packet,session):
        def read():
            result=self._store_receipt(None,packet,session=session)
            if result!="ignored":self._report(reservation.identity,result)
            return result
        if self._submit(read) is None:
            self._storage_lost.set();raise OSError("Inbox storage backpressure")
    def _exchange_reserved(self,client,book,epoch,reservation,wire,store_session,deadline=None,*,still_authorized=lambda:True):
        if not self._control_available() or not self._inbox_allowed() or still_authorized() is not True:raise EOFError
        pending=book.begin(epoch,reservation,wire,voice_active=self._voice.is_set())
        if pending is None:raise ValueError("Control reservation unavailable")
        try:
            client.settimeout(.5)
            if not self._control_available() or not self._inbox_allowed() or still_authorized() is not True:raise EOFError
            client.sendall(pending.wire)
            end=self.clock()+2.5 if deadline is None else min(self.clock()+2.5,deadline)
            buf=bytearray()
            while self._control_available() and self._inbox_allowed() and self.clock()<end:
                client.settimeout(min(.2,max(.001,end-self.clock())))
                try:data=client.recv(7-len(buf))
                except socket.timeout:continue
                if not data:raise EOFError
                buf.extend(data)
                if len(buf)!=7:continue
                packet=bytes(buf);buf.clear()
                if packet[0]!=255 or packet[1] not in (0xff,0xfc,0xfe,0xfd):
                    raise ValueError("Invalid control packet")
                status=book.accept(epoch,pending,packet)
                if status is not None:return packet
                # Actual READ provenance from current shared reservation only.
                # Other ACK/ASK/unknown-ID receipts have no state side effect.
                receipt=book.read(epoch,packet)
                if receipt is not None and store_session is not None:self._submit_read(receipt,packet,store_session)
            raise TimeoutError
        except Exception:
            book.uncertain(epoch,pending)
            raise
    def _control(self,client):
        """Called only by inherited _serve after authenticated Chatik TLS.
        Tests explicitly run a synthetic already-authenticated socketpair;
        never use production listener, token, radio or actual COM.
        """
        if not self._inbox_allowed():return
        book=AckBook();epoch=book.open(authenticated_chatik=True,owner_mode="chatik")
        ping=book.reserve_ping(epoch);connect=self._submit(self._connect_store)
        if connect is None:raise OSError("Inbox storage unavailable")
        store_session=None;ready=False;offer_future=None;inbox_offer=None
        tx=None;quota_ids=None;quota_pos=0;next_ping=0;last=0;committed_generation=None
        try:
            while self._control_available() and self._inbox_allowed():
                now=self.clock()
                if now>=next_ping:
                    pong=self._exchange_reserved(client,book,epoch,ping,b"PING\n",store_session)
                    if pong[-1]!=0:raise ValueError("Control ping rejected")
                    next_ping=self.clock()+2
                if not ready:
                    if not connect.done():self._stop.wait(.025);continue
                    answer=connect.result()
                    if answer is None:raise OSError("Inbox store connection unavailable")
                    store_session,inbox_ids=answer
                    for ident,event in inbox_ids:
                        if book.reserve_fixed(epoch,"inbox",ident,event) is None:raise ValueError("Retained Inbox ACK identity conflict")
                    with self._lock:tasks=tuple(self._task_ids.items())
                    for ident,event in tasks:
                        if book.reserve_fixed(epoch,"task",ident,event) is None:raise ValueError("Retained task ACK identity conflict")
                    ready=True
                if self.clock()-last<.35:
                    self._stop.wait(.025);continue
                if offer_future is not None:
                    # No new task/quota reservations while preparing an Inbox
                    # offer against occupied ID snapshot; PING remains live.
                    if not offer_future.done():self._stop.wait(.025);continue
                    prepared=offer_future.result();offer_future=None
                    if prepared is not None:
                        inbox_offer,notice=prepared
                        if not self._notice_allowed(notice,store_session,committed_generation):
                            if self._submit(self._store_receipt,inbox_offer,timeout=True) is None:raise OSError("Revoked notice storage unavailable")
                            inbox_offer=None;last=self.clock();continue
                        r=book.reserve_fixed(epoch,"inbox",inbox_offer.wire_id,inbox_offer.event_id)
                        if r is None:raise ValueError("Inbox ACK identity conflict")
                        packet=self._exchange_reserved(client,book,epoch,r,inbox_offer.wire,store_session,
                            still_authorized=lambda:self._notice_allowed(notice,store_session,committed_generation))
                        if self._submit(self._store_receipt,inbox_offer,packet) is None:raise OSError("Inbox receipt store unavailable")
                        inbox_offer=None
                    last=self.clock();continue
                with self._lock:p=self._task
                if p is not None:
                    if self.clock()>=p.deadline:self._finish_task("unconfirmed",p);continue
                    r=book.reserve_fixed(epoch,"task",p.command.wire_id,p.command.event_id)
                    if r is None:self._finish_task("conflict",p);continue
                    try:
                        packet=self._exchange_reserved(client,book,epoch,r,p.command.wire,store_session,p.deadline)
                        code={0:"accepted",1:"busy",2:"full",4:"conflict"}.get(packet[-1],"invalid")
                        self._finish_task(code,p)
                    except Exception:
                        self._finish_task("unconfirmed",p);raise
                    last=self.clock();continue
                if tx is None:
                    snapshot=self.quota_source()
                    if isinstance(snapshot,QuotaSnapshot) and snapshot.generation!=self._last_quota_generation:
                        quota_ids=book.reserve_quota(epoch,snapshot.generation,len(snapshot.rows))
                        if quota_ids is None:raise ValueError("Quota ACK identity reservation unavailable")
                        allocate=iter(quota_ids)
                        tx=QuotaTransaction(snapshot,next_id=lambda:next(allocate).wire_id);quota_pos=0
                        self._last_quota_generation=snapshot.generation
                if tx is not None:
                    line=tx.offer(authenticated_chatik=True,voice_active=False,now=int(self.wall()))
                    if line is None:
                        if tx.state=="failed":
                            self.quota_result(tx.snapshot,"failed");tx=None
                        else:self._stop.wait(.025)
                        continue
                    r=quota_ids[quota_pos]
                    packet=self._exchange_reserved(client,book,epoch,r,line,store_session)
                    status=tx.acknowledge(packet)
                    if status in ("accepted","committed"):quota_pos+=1
                    if status=="committed":
                        # Only actual physical CQCOMMIT ACK may release matching
                        # currently trusted roster revision for labelled alerts.
                        revision=self.quota_revision(tx.snapshot)
                        if type(revision) is int and revision>=0:
                            committed_generation=tx.snapshot.generation
                            if self._submit(self.inbox.roster_committed,revision,session=store_session) is None:raise OSError("Inbox roster commit unavailable")
                        else:committed_generation=None
                        self.quota_result(tx.snapshot,"committed");tx=None
                    elif tx.state=="failed":self.quota_result(tx.snapshot,"failed");tx=None
                    last=self.clock();continue
                # All existing Inbox IDs are already reserved. Pass other domain
                # IDs so newly enqueued colliding stable IDs cannot be offered.
                occupied=tuple(i for i,r in book.ids.items() if r.domain!="inbox")
                offer_future=self._submit(self._offer_store,occupied)
                if offer_future is None:raise OSError("Inbox storage backpressure")
                self._stop.wait(.025)
        finally:
            book.close()
            # The inherited _serve closes physical TLS transport on return.
            # Pending store callbacks stay ordered; an unoffered prepared
            # attempt may have persisted (then next retry is silent, never dup).
            if tx is not None:
                try:self.quota_result(tx.snapshot,"unconfirmed")
                except Exception:pass
            if inbox_offer is not None:self._submit(self._store_receipt,inbox_offer,timeout=True)
            # If controller lost consent, invalidate pending locally; normal
            # radio reconnect preserves protected queued/attempted history.
            try:revoked=self._revoke_requested or not self.allowed() or self.inbox_authorized() is not True
            except Exception:revoked=True
            fn=self.inbox.revoke if revoked else self.inbox.disconnect
            if self._submit(fn) is None:self._storage_lost.set()
            self._finish_task("unconfirmed")
    def stop(self,*,owner_revoked=True):
        # Explicit module/mode disable revokes queued events by default.
        self._revoke_requested=owner_revoked is not False
        self._inbox_enabled=False
        super().stop()
        worker=self.storage
        if worker is not None:
            def finish():
                try:
                    if self._revoke_requested:self.inbox.revoke()
                    else:self.inbox.disconnect()
                finally:self.inbox.store.close()
            try:
                future=worker.finish(finish)
                if future is None:self._storage_lost.set()
                else:future.result(timeout=5)
            except Exception:self._storage_lost.set()
            self.storage=None
        else:self.inbox.store.close()
