"""Owner-controlled Chatik V10 DEV runtime entrypoint (next candidate).

Only pinned packaged executable with explicit inherited private pipes.
No auto-start, discovery, legacy Dot access, raw provider credentials,
configured M5 use from renderer or direct production invocation in tests.
"""
from __future__ import annotations
import argparse
from dataclasses import replace
import ctypes
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import socket
import ssl
import sys
import time
import unittest
from bridge_cli import Controller,PipeSink,inherited_pipe,safe_line
from dev_crypto_provider import PinnedDevOpenSSL,catalog_id
from inbox import InboxQueue,Notice
from inbox_service_candidate import ChatikInboxBridge
from pairing_contract import PairingGate,HEX64
from pairing_native import NativePairingStore,provision_new_pairing,NS,_dir
from private_tls import _current_sid
from protected_inbox_store import open_windows_inbox_store
from protocol import ChatikPairing,accept_tls_channel
from service import ChatikBridge,listener,private_peer,close_socket

RELEASE=re.compile(r"[A-Za-z0-9._-]{1,64}\Z")
OPS={"provision","status","pairing","run"}
NOTICE_RESULTS={"queued","delivered","read","unconfirmed","expired","revoked","conflict","full","busy","denied","invalid","storage_error","ignored"}
FAILURES={"unavailable","usb-refused","usb-uncertain","verification-timeout","verification-failed","protected-store-failed","provider-unavailable"}


def _exact(value,keys):return type(value) is dict and set(value)==set(keys)


def parse_bootstrap(record):
    base={"version","op","mode","owner_confirmed","release_version","release_sha256","scope_binding"}
    if type(record) is not dict or record.get("op") not in OPS:return None
    op=record["op"]
    extra={"host","voice_port","provider_catalog"} if op=="provision" else {"consumer_ready"} if op=="run" else set()
    if not _exact(record,base|extra) or type(record["version"]) is not int or record["version"]!=2 or record["mode"]!="chatik" or record["owner_confirmed"] is not True:
        return None
    if type(record["release_version"]) is not str or not RELEASE.fullmatch(record["release_version"]) or record["release_version"] in (".","..") or not all(type(record[k]) is str and HEX64.fullmatch(record[k]) for k in ("release_sha256","scope_binding")):
        return None
    if op=="provision":
        try:ChatikPairing(record["host"],record["voice_port"],"a"*64)
        except (ValueError,TypeError):return None
        if record["provider_catalog"]!=catalog_id():return None
    if op=="run" and record["consumer_ready"] is not True:return None
    return dict(record)


def parent_pipe_alive(stream):
    # Pairing/verification may wait without reading a second command. Check
    # native inherited read handle still has a live writer; no data consumed.
    # Do not use from audio threads while a synchronous stdin read is pending.
    try:
        if os.name!="nt":return False
        import msvcrt
        from ctypes import wintypes as w
        peek=ctypes.WinDLL("kernel32",use_last_error=True,winmode=0x800).PeekNamedPipe
        peek.argtypes=[w.HANDLE,w.LPVOID,w.DWORD,ctypes.POINTER(w.DWORD),ctypes.POINTER(w.DWORD),ctypes.POINTER(w.DWORD)];peek.restype=w.BOOL
        available=w.DWORD()
        return bool(peek(msvcrt.get_osfhandle(stream.fileno()),None,0,None,ctypes.byref(available),None))
    except Exception:return False


def app_root():
    local=os.environ.get("LOCALAPPDATA")
    if os.name!="nt" or not local:raise OSError("Private Devices root unavailable")
    return Path(local)/"Chatik"/"Devices"


def verify_installed_release(request):
    """Actual packaged child self-hash + canonical managed version pathname.
    Parent trusted pin review also required. Same Windows-account DEV trust,
    not a secret-authentication mechanism or arbitrary downloaded executable.
    Source-mode --dev-session deliberately refuses native activation.
    """
    if not getattr(sys,"frozen",False):return False
    local=os.environ.get("LOCALAPPDATA")
    if not local:return False
    expected=Path(local)/NS/"packages"/"chatik-bridge"/request["release_version"]/"ChatikBridge.exe"
    path=Path(sys.executable)
    try:
        if path!=expected or path.resolve(strict=True)!=path:return False
        for p in (path,*path.parents):
            if getattr(p.lstat(),"st_file_attributes",0)&0x400:return False
        st=path.lstat()
        if not 1<=st.st_size<=128*1024*1024 or st.st_nlink!=1:return False
        h=hashlib.sha256()
        with path.open("rb") as f:
            if os.fstat(f.fileno()).st_ino!=st.st_ino:return False
            while chunk:=f.read(1024*1024):h.update(chunk)
        return path.lstat().st_ino==st.st_ino and hmac.compare_digest(h.hexdigest(),request["release_sha256"])
    except OSError:return False


def ensure_private_root(root):
    """Explicit provision-only creation of NEW private app directories.
    Existing Chatik/Devices is never chmod/re-ACL'ed. Protected owner+system+
    admins DACL at CreateDirectoryW, no reparse path, no cleanup of user dirs.
    """
    if root!=app_root():raise OSError("Unexpected Devices root")
    local=root.parent.parent
    _dir(local)
    from ctypes import wintypes as w
    class SecurityAttributes(ctypes.Structure):
        _fields_=[("nLength",w.DWORD),("lpSecurityDescriptor",ctypes.c_void_p),("bInheritHandle",w.BOOL)]
    adv=ctypes.WinDLL("advapi32",use_last_error=True,winmode=0x800)
    kernel=ctypes.WinDLL("kernel32",use_last_error=True,winmode=0x800)
    convert=adv.ConvertStringSecurityDescriptorToSecurityDescriptorW
    convert.argtypes=[w.LPCWSTR,w.DWORD,ctypes.POINTER(ctypes.c_void_p),ctypes.POINTER(w.ULONG)];convert.restype=w.BOOL
    create=kernel.CreateDirectoryW;create.argtypes=[w.LPCWSTR,ctypes.POINTER(SecurityAttributes)];create.restype=w.BOOL
    free=kernel.LocalFree;free.argtypes=[ctypes.c_void_p];free.restype=ctypes.c_void_p
    sid=_current_sid()
    sddl=f"D:P(A;OICI;FA;;;{sid})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)"
    for path in (root.parent,root):
        try:path.lstat()
        except FileNotFoundError:
            desc=ctypes.c_void_p()
            if not convert(sddl,1,ctypes.byref(desc),None):raise OSError("Private ACL creation unavailable")
            try:
                sa=SecurityAttributes(ctypes.sizeof(SecurityAttributes),desc,False)
                if not create(str(path),ctypes.byref(sa)):raise OSError("Private directory creation failed")
            finally:free(desc)
        _dir(path)  # existing broad ACL -> honest refusal, no changes
    return root


class DevSink(PipeSink):
    def status(self,kind,**fields):
        # Public pairing/runtime status, stable event identity only. No raw USB
        # wire/token/password or dynamic error text in any J packet.
        valid=False
        if kind=="pairing-status":
            valid=_exact(fields,{"version","protocol","mode","host","voice_port","control_port","fingerprint","state"}) and fields.get("version")==1 and fields.get("protocol")=="chatik-v10/1" and fields.get("mode")=="chatik" and fields.get("state") in ("pending","configured","paired") and type(fields.get("fingerprint")) is str and HEX64.fullmatch(fields["fingerprint"]) is not None
            try:
                if valid:
                    pair=ChatikPairing(fields["host"],fields["voice_port"],"a"*64)
                    valid=fields["control_port"]==pair.control_port
            except Exception:valid=False
        elif kind=="pairing-role":
            valid=_exact(fields,{"role","state"}) and fields["role"] in ("voice","control") and fields["state"]=="verified"
        elif kind=="runtime-state":
            valid=_exact(fields,{"state"}) and fields["state"] in ("unpaired","stopped","verifying","paired","unavailable")
        elif kind=="runtime-error":
            valid=_exact(fields,{"code"}) and fields["code"] in FAILURES
        elif kind=="notice-result":
            valid=_exact(fields,{"event_id","result"}) and type(fields["event_id"]) is str and re.fullmatch(r"m5-(task|quota):[0-9a-f]{64}",fields["event_id"]) is not None and fields["result"] in NOTICE_RESULTS
        else:return super().status(kind,**fields)
        if not valid:self.live.clear();return False
        return self._packet(b"J",json.dumps({"kind":kind,**fields},ensure_ascii=True,separators=(",",":")).encode("ascii"))


class VerifyRoles:
    """Bounded pairing-only verifier. Two actual role/token TLS handshakes
    required; no audio read, PCM forwarding, task/quota, or INBOX acceptance.
    Production listener fixed explicit Chatik host/port, synthetic injections
    only in tests. Close each role immediately after authenticated hello.
    """
    def __init__(self,record,context,*,authorized=lambda:False,status=lambda role:None,
                 listen=listener,peer_ok=private_peer,monotonic=time.monotonic):
        self.record=record;self.context=context;self.authorized=authorized
        self.status=status;self.listen=listen;self.peer_ok=peer_ok;self.clock=monotonic
    def allowed(self):
        try:return self.authorized() is True
        except Exception:return False
    def run(self,*,seconds=120):
        if self.record.state!="configured" or not self.allowed() or type(seconds) not in (int,float) or not 1<=seconds<=120:return None
        opened={};verified=set();end=self.clock()+seconds
        try:
            for role in ("control","voice"):opened[role]=self.listen(self.record.pairing,role)
            while self.allowed() and self.clock()<end and len(verified)<2:
                for role,server in opened.items():
                    if role in verified:continue
                    try:raw,addr=server.accept()
                    except socket.timeout:continue
                    client=raw
                    try:
                        if not self.peer_ok(addr[0]):continue
                        raw.settimeout(3);client=self.context.wrap_socket(raw,server_side=True)
                        if accept_tls_channel(client,role,self.record.pairing,owner_mode="chatik",owner_enabled=True,ready=True,still_allowed=self.allowed):
                            verified.add(role);self.status(role)
                            # Close without receiving audio (voice proof only).
                    except (OSError,ValueError,TimeoutError):pass
                    finally:close_socket(client)
            if self.allowed() and verified=={"voice","control"}:return replace(self.record,state="paired")
            return None
        finally:
            for server in opened.values():close_socket(server)


class RunController(Controller):
    """Current one-owner process's actual task/roster/notice projection input.
    Retain latest actual roster only in CURRENT authenticated control epoch for
    Inbox label evidence. Disconnected snapshot is cleared by parent class.
    """
    def __init__(self,sink):
        super().__init__(sink);self.current_revision=None;self.committed_revision=None;self.notices={};self.notice_tasks=False;self.notice_quota=False
    def quota(self):
        with self.lock:return self.snapshot if self.control_connected else None
    def quota_revision(self,snapshot):
        with self.lock:
            return self.current_revision if self.control_connected and self.snapshot is snapshot else None
    def quota_result(self,snapshot,result):
        with self.lock:
            if self.control_connected and self.snapshot is snapshot:self.committed_revision=self.current_revision if result=="committed" else None
            super().quota_result(snapshot,result)
    def channel(self,role,state,bridge=None):
        with self.lock:
            if role=="control" and state=="disconnected":
                self.current_revision=None;self.committed_revision=None
                # Old transport roster revision is not identity proof after
                # reconnect. Task journal authorizations may stay same process.
                self.notices.clear()
                # Persist invalidation in the ordered protected worker before
                # a subsequent authenticated reconnect can offer old notices.
                if bridge is not None:bridge.refresh_notice_authorization()
            return super().channel(role,state,bridge)
    def authorized_notice(self,notice):
        with self.lock:
            return self.sink.ready() is True and self.control_connected and self.notices.get(notice.event_id)==notice and (
                self.notice_tasks if notice.kind=="task-completed" else (
                    self.notice_quota and self.committed_revision==notice.roster_revision and self.current_revision==notice.roster_revision))
    def notice_status(self,event_id,result):
        if result in ("delivered","read"):
            with self.lock:
                note=self.notices.get(event_id)
                if note is None or not self.authorized_notice(note):result="ignored"
        self.sink.status("notice-result",event_id=event_id,result=result)
    def consume(self,record,bridge,*,now=None):
        if type(record) is dict and record.get("kind")=="notice-consent":
            if not _exact(record,{"kind","tasks","quota"}) or type(record["tasks"]) is not bool or type(record["quota"]) is not bool:raise ValueError("Invalid notice consent")
            with self.lock:
                self.notice_tasks=record["tasks"];self.notice_quota=record["quota"]
                self.notices={k:v for k,v in self.notices.items() if (self.notice_tasks if v.kind=="task-completed" else self.notice_quota)}
                if not bridge.refresh_notice_authorization():raise OSError("Notice revocation unavailable")
            return True
        if type(record) is dict and record.get("kind")=="notice":
            if not _exact(record,{"kind","event_id","notice_type","slot","at","expires","roster_revision"}):raise ValueError("Invalid notice")
            notice=Notice(record["event_id"],record["notice_type"],record["slot"],record["at"],record["expires"],record["roster_revision"])
            current=int(time.time()) if now is None else now
            with self.lock:
                permitted=self.control_connected and (self.notice_tasks if notice.kind=="task-completed" else (
                    self.notice_quota and self.current_revision==notice.roster_revision and self.committed_revision==notice.roster_revision))
                if not notice.at<=current<notice.expires or not permitted:
                    self.notice_status(notice.event_id,"denied");return True
                old=self.notices.get(notice.event_id)
                if old is not None and old!=notice:self.notice_status(notice.event_id,"conflict");return True
                if old is None and len(self.notices)>=4096:self.notice_status(notice.event_id,"full");return True
                self.notices[notice.event_id]=notice
            if bridge.enqueue_notice(notice,owner_confirmed=True) is None:self.notice_status(notice.event_id,"busy")
            return True
        with self.lock:
            result=super().consume(record,bridge,now=now)
            if type(record) is dict and record.get("kind")=="quota" and self.control_connected:
                self.current_revision=record["roster_revision"];self.committed_revision=None
            return result


class DevRunBridge(ChatikInboxBridge):
    def refresh_notice_authorization(self):
        def revoke():
            with self.inbox.lock:
                result=self.inbox._expire_revoke(self.inbox._time())
                if not result:self._storage_lost.set()
                return result
        if self._submit(revoke) is None:
            self._storage_lost.set();return False
        return True
    def start(self,*,owner_confirmed=False,owner_mode="",inbox_confirmed=False,before_workers=lambda:True):
        if inbox_confirmed is not True:raise PermissionError("Explicit DEV Inbox opt-in required")
        self.enable_inbox(owner_confirmed=owner_confirmed,owner_mode=owner_mode)
        try:ChatikBridge.start(self,owner_confirmed=owner_confirmed,owner_mode=owner_mode,before_workers=before_workers)
        except Exception:self.stop();raise


class Runtime:
    """Dependency injection for synthetic source tests; native CLI uses fixed
    functions below, never caller arbitrary paths/providers or native factories.
    """
    def __init__(self,request,sink,source,*,root_factory=app_root,root_prepare=ensure_private_root,
                 provider_factory=PinnedDevOpenSSL,provision=provision_new_pairing,
                 pairing_store=NativePairingStore,inbox_store=open_windows_inbox_store,
                 usb_open=None,usb_resolve=None,verifier=VerifyRoles,bridge_factory=DevRunBridge,parent_alive=lambda:True):
        self.request=request;self.sink=sink;self.source=source
        self.root_factory=root_factory;self.root_prepare=root_prepare;self.provider_factory=provider_factory
        self.provision=provision;self.pairing_store=pairing_store;self.inbox_store=inbox_store
        self.usb_open=usb_open;self.usb_resolve=usb_resolve;self.verifier=verifier;self.bridge_factory=bridge_factory;self.parent_alive=parent_alive
        self.revoked=False
    def allowed(self):
        try:return not self.revoked and self.sink.ready() is True and (self.request["op"]=="run" or self.parent_alive() is True)
        except Exception:return False
    def _command(self,command,kind,extra=()):
        return _exact(command,{"kind","scope_binding","owner_confirmed",*extra}) and command["kind"]==kind and command["scope_binding"]==self.request["scope_binding"] and command["owner_confirmed"] is True and self.allowed()
    def _pair_status(self,record):
        return self.sink.status("pairing-status",**record.public())
    def execute(self):
        op=self.request["op"];root=self.root_factory()
        if op=="provision":
            try:provider=self.provider_factory(self.request["provider_catalog"])
            except Exception:self.sink.status("runtime-error",code="provider-unavailable");return False
            root=self.root_prepare(root)
            public=self.provision(root,self.request["host"],port=self.request["voice_port"],
                certificate_provider=provider,owner_confirmed=True,owner_mode="chatik",new_pairing=True,still_authorized=self.allowed)
            return self.sink.status("pairing-status",**public)
        if op=="status":
            try:(root/NS).lstat()
            except FileNotFoundError:return self.sink.status("runtime-state",state="unpaired")
            with self.pairing_store(root,owner_confirmed=True) as st:return self._pair_status(st.load())
        with self.pairing_store(root,owner_confirmed=True) as st:
            record=st.load()
            if op=="pairing":return self._pairing(root,st,record)
            if op=="run":return self._run(root,st,record)
        return False

    def _pairing(self,root,st,record):
        if not self._pair_status(record):return False
        if record.state=="paired":return True
        if record.state=="pending":
            command=safe_line(self.source)
            if not self._command(command,"usb-configure",("selection","physical_window","ssid","password")) or command["physical_window"] is not True:return False
            if not _exact(command["selection"],{"port"}) or type(command["selection"]["port"]) is not str or not re.fullmatch(r"COM[1-9][0-9]{0,2}",command["selection"]["port"]):
                return False
            opener=self.usb_open;resolver=self.usb_resolve
            if opener is None or resolver is None:
                from usb_pair_native import open_chatik_pairing,resolve_chatik_port
                opener=opener or open_chatik_pairing;resolver=resolver or resolve_chatik_port
            try:
                # The parent selects only COM<n>. Native helper resolves known
                # CH9102 instance internally and revalidates exact ownership.
                selection=resolver(command["selection"]["port"])
                with opener(selection,authorize=self.allowed,owner_confirmed=True,physical_window=True) as usb:
                    gate=PairingGate(record,st.ca_pem(),authorize=self.allowed)
                    status=usb.probe()
                    attempt=gate.prepare(command["ssid"],command["password"],owner_confirmed=True,owner_mode="chatik",physical_window=True,usb_status=status,voice_idle=True)
                    if attempt is None:return False
                    # Dedicated USB worker validates exact selected physical
                    # identity/status again and writes only this CONFIG_CHATIK.
                    reply=usb.write_config(attempt.line)
                    configured=gate.acknowledge(attempt,reply,same_usb_session=True)
                    del attempt,reply,gate
                    if configured is None:
                        self.sink.status("runtime-error",code="usb-uncertain");return False
            except Exception:
                # A write may have reached device; no automatic retry/re-pair.
                self.sink.status("runtime-error",code="usb-uncertain");return False
            finally:command.clear()
            if not st.commit_transition(record,configured):
                self.sink.status("runtime-error",code="protected-store-failed");return False
            record=configured
            if not self._pair_status(record):return False
        # Separate explicit verify action: never starts listeners merely because
        # USB succeeded, parent may choose pause while Dot voice is in use.
        command=safe_line(self.source)
        if not self._command(command,"verify"):return False
        self.sink.status("runtime-state",state="verifying")
        verifier=self.verifier(record,st.tls(),authorized=self.allowed,status=lambda role:self.sink.status("pairing-role",role=role,state="verified"))
        paired=verifier.run()
        if paired is None:
            self.sink.status("runtime-error",code="verification-timeout");return False
        # Initialize brand-new dedicated inbox only now; if prior uncertain
        # commit created it, reopen same binding and require empty ledger.
        try:
            try:inbox=self.inbox_store(root,record.binding,owner_confirmed=True,newly_paired=True)
            except Exception:inbox=self.inbox_store(root,record.binding,owner_confirmed=True)
            with inbox:
                if inbox.load()["rows"]:raise ValueError("Uncommitted pairing Inbox not empty")
        except Exception:
            self.sink.status("runtime-error",code="protected-store-failed");return False
        if not self.allowed() or not st.commit_transition(record,paired):return False
        return self._pair_status(paired)

    def _run(self,root,st,record):
        if record.state!="paired" or not self.allowed():
            self.sink.status("runtime-state",state="unavailable");return False
        controller=RunController(self.sink)
        store=self.inbox_store(root,record.binding,owner_confirmed=True)
        bridge=None
        try:
            inbox=InboxQueue(store,record.binding,authorize=controller.authorized_notice)
            bridge=self.bridge_factory(record.pairing,st.tls(),self.sink,inbox=inbox,
                authorized=self.allowed,owner_inbox_authorized=self.allowed,
                quota_source=controller.quota,quota_revision=controller.quota_revision,
                quota_result=controller.quota_result,notice_status=controller.notice_status,
                channel_status=lambda role,state:controller.channel(role,state,bridge))
            bridge.start(owner_confirmed=True,owner_mode="chatik",inbox_confirmed=True,
                before_workers=lambda:self.sink.status("listening"))
            while self.allowed():
                command=safe_line(self.source)
                if command is None or not controller.consume(command,bridge):break
            return True
        finally:
            self.revoked=True
            if bridge is not None:bridge.stop(owner_revoked=True)
            else:store.close()


def dev_session():
    source,dest=sys.stdin.buffer,sys.stdout.buffer
    if not inherited_pipe(source) or not inherited_pipe(dest):raise PermissionError("Private inherited DEV pipes required")
    request=parse_bootstrap(safe_line(source))
    if request is None or not verify_installed_release(request):raise PermissionError("Pinned owner DEV release required")
    sink=DevSink(dest)
    try:return 0 if Runtime(request,sink,source,parent_alive=lambda:parent_pipe_alive(source)).execute() else 1
    except Exception:
        sink.status("runtime-error",code="unavailable");return 1
    finally:sink.close()


def main(argv=None):
    parser=argparse.ArgumentParser(description="Pinned Chatik V10 owner DEV runtime")
    group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--dev-session",action="store_true")
    group.add_argument("--self-test",action="store_true")
    args=parser.parse_args(argv)
    if args.self_test:
        # Explicit modules (no source discovery inside frozen EXE).
        import test_protocol,test_service,test_inbox,test_protected_inbox_store,test_control_ack_book,test_pairing_contract,test_inbox_service_candidate,test_usb_pair_native,test_bridge_dev_runtime
        suite=unittest.TestSuite([unittest.defaultTestLoader.loadTestsFromModule(x) for x in
            (test_protocol,test_service,test_inbox,test_protected_inbox_store,test_control_ack_book,test_pairing_contract,test_inbox_service_candidate,test_usb_pair_native,test_bridge_dev_runtime)])
        if suite.countTestCases()<76:return 1
        return 0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1
    try:return dev_session()
    except Exception:
        sys.stderr.write("Chatik DEV runtime unavailable: approved pinned parent session required.\n");return 1


if __name__=="__main__":raise SystemExit(main())
