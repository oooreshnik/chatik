"""Independent native Chatik-only first-pairing provisioner (next candidate).

Explicit owner approval, known app-private Devices root. Stages only new
namespace, no existing pairing replacement/migration/legacy data. Trusted
certificate provider is injected; no network, COM or automatic tool discovery.
Native DPAPI protects device token and encrypted TLS key password only.
"""
from __future__ import annotations
from datetime import datetime,timezone
import ctypes
import ipaddress
import json
import os
from pathlib import Path
import secrets
import shutil
import ssl
import stat
import time
from pairing_contract import (PairingRecord,new_seed,cert_fingerprint,pairing_entropy,HEX64,BINDING_DOMAIN)
from protected_inbox_store import dpapi_current_user,_regular,_identity
from private_tls import _check_windows_acl,load_context
from protocol import DEFAULT_VOICE_PORT

NS="ChatikDeviceBridge-V10"
RECORD_FILE="pairing.dpapi"
LOCK_FILE="pairing.lock"
MAGIC=b"CHATIK-PAIR/1\0"
BOUND=65536


class PairingStorageError(OSError):pass


def _tlvs(raw):
    """Bounded DER definite lengths; no high-tag/indefinite/overlong forms."""
    offset=0
    while offset<len(raw):
        if len(raw)-offset<2:raise ValueError("Invalid DER")
        tag=raw[offset];n=raw[offset+1];offset+=2
        if tag&31==31:raise ValueError("Unsupported DER tag")
        if n&128:
            k=n&127
            if not 1<=k<=3 or offset+k>len(raw) or raw[offset]==0:raise ValueError("Invalid DER length")
            n=int.from_bytes(raw[offset:offset+k],"big");offset+=k
            if n<128:raise ValueError("Noncanonical DER")
        if offset+n>len(raw):raise ValueError("Truncated DER")
        yield tag,raw[offset:offset+n]
        offset+=n


def _one(raw,tag):
    values=list(_tlvs(raw))
    if len(values)!=1 or values[0][0]!=tag:raise ValueError("Invalid certificate structure")
    return values[0][1]


def verify_ca_profile(pem,host,created):
    """Exactly one CA:true DER, exact IPv4 SAN, bounded validity.
    Self-signed CA/pinned server certificate is expected from trusted provider.
    TLS load verifies key match; separate actual TLS bootstrap verifies trust.
    """
    fingerprint=cert_fingerprint(pem)
    der=ssl.PEM_cert_to_DER_cert(pem)
    outer=list(_tlvs(_one(der,0x30)))
    if len(outer)!=3 or [x[0] for x in outer]!=[0x30,0x30,0x03]:raise ValueError("Invalid DER certificate")
    tbs=list(_tlvs(outer[0][1]))
    idx=1 if tbs and tbs[0][0]==0xa0 else 0
    if len(tbs)<idx+7 or [x[0] for x in tbs[idx:idx+6]]!=[0x02,0x30,0x30,0x30,0x30,0x30]:raise ValueError("Invalid TBSCertificate")
    if tbs[idx+2][1]!=tbs[idx+4][1]:raise ValueError("Independent self-issued CA required")
    times=list(_tlvs(tbs[idx+3][1]))
    if len(times)!=2:raise ValueError("Invalid certificate validity")
    def epoch(item):
        tag,raw=item;s=raw.decode("ascii")
        if tag==0x17 and len(s)==13 and s.endswith("Z"):
            year=int(s[:2])+(2000 if int(s[:2])<50 else 1900)
            value=datetime.strptime(f"{year:04d}"+s[2:],"%Y%m%d%H%M%SZ")
        elif tag==0x18 and len(s)==15 and s.endswith("Z"):
            value=datetime.strptime(s,"%Y%m%d%H%M%SZ")
        else:raise ValueError("Invalid certificate UTC time")
        return int(value.replace(tzinfo=timezone.utc).timestamp())
    before,after=map(epoch,times)
    if not before-300<=created<=after-86400 or after-created>800*86400 or not before-300<=int(time.time())<after:
        raise ValueError("Certificate validity out of policy")
    ext=[v for tag,v in tbs[idx+6:] if tag==0xa3]
    if len(ext)!=1:raise ValueError("Certificate extensions required")
    values={}
    for tag,v in _tlvs(_one(ext[0],0x30)):
        if tag!=0x30:raise ValueError("Invalid X509 extension")
        parts=list(_tlvs(v))
        if len(parts) not in (2,3) or parts[0][0]!=0x06 or parts[-1][0]!=0x04 or len(parts)==3 and parts[1] not in ((1,b"\xff"),(1,b"\x00")):
            raise ValueError("Invalid X509 extension fields")
        oid=parts[0][1]
        if oid in values:raise ValueError("Repeated X509 extension")
        values[oid]=parts[-1][1]
    basic=values.get(b"\x55\x1d\x13");san=values.get(b"\x55\x1d\x11")
    if basic is None or san is None:raise ValueError("CA and exact IPv4 SAN required")
    ca=list(_tlvs(_one(basic,0x30)))
    if not ca or ca[0]!=(1,b"\xff"):raise ValueError("CA:true certificate required")
    names=list(_tlvs(_one(san,0x30)))
    if names!=[(0x87,ipaddress.IPv4Address(host).packed)]:raise ValueError("Exact single IPv4 SAN required")
    return fingerprint


def _root(app_private_root):
    if os.name!="nt" or not isinstance(app_private_root,Path) or not app_private_root.is_absolute():
        raise PairingStorageError("Windows private Devices root required")
    local=os.environ.get("LOCALAPPDATA")
    if not local or os.path.normcase(os.path.normpath(str(app_private_root)))!=os.path.normcase(os.path.normpath(str(Path(local)/"Chatik"/"Devices"))):
        raise PairingStorageError("Unexpected private Devices root")
    if any(p in (".","..") or ":" in p for p in app_private_root.parts[1:]) or not app_private_root.drive or len(app_private_root.drive)!=2:
        raise PairingStorageError("Unsafe root")
    _dir(app_private_root);return app_private_root


def _ancestors(path):
    for p in (path,*path.parents):
        st=p.lstat()
        if stat.S_ISLNK(st.st_mode) or getattr(st,"st_file_attributes",0)&0x400:
            raise PairingStorageError("Reparse path denied")


def _dir(path):
    _ancestors(path);st=path.lstat();_regular(st,directory=True);_check_windows_acl(path);return _identity(st)


def _file(path,*,empty=False):
    _ancestors(path);st=path.lstat();_regular(st,size_bound=BOUND,allow_empty=empty);_check_windows_acl(path);return _identity(st)


def _read(path):
    ident=_file(path)
    with path.open("rb") as f:
        if _identity(os.fstat(f.fileno()))!=ident:raise PairingStorageError("File identity changed")
        raw=f.read(BOUND+1)
        if len(raw)>BOUND or _file(path)!=ident or _identity(os.fstat(f.fileno()))!=ident:
            raise PairingStorageError("File path changed")
    return raw


def _write_new(path,data):
    if type(data) is not bytes or not 1<=len(data)<=BOUND:raise PairingStorageError("Private file bound")
    with path.open("xb",buffering=0) as f:
        ident=_identity(os.fstat(f.fileno()))
        if _file(path,empty=True)!=ident:raise PairingStorageError("Private ACL/identity failed")
        if f.write(data)!=len(data):raise PairingStorageError("Private write failed")
        f.flush();os.fsync(f.fileno())
        if _file(path)!=ident:raise PairingStorageError("Private path changed")
    return ident


def _move(src,dst,replace=False):
    from ctypes import wintypes as w
    move=ctypes.WinDLL("kernel32",use_last_error=True,winmode=0x800).MoveFileExW
    move.argtypes=[w.LPCWSTR,w.LPCWSTR,w.DWORD];move.restype=w.BOOL
    if not move(str(src),str(dst),0x8|(0x1 if replace else 0)):raise PairingStorageError("Private atomic move failed")


def _encrypt(record):
    raw=json.dumps(record.private(),ensure_ascii=True,separators=(",",":"),allow_nan=False).encode("ascii")
    cipher=dpapi_current_user(raw,pairing_entropy(record.binding))
    result=MAGIC+record.binding.encode("ascii")+cipher
    if len(result)>BOUND:raise PairingStorageError("Pairing record bound")
    return result


def _decrypt(raw):
    if not raw.startswith(MAGIC) or not len(MAGIC)+64<len(raw)<=BOUND:raise PairingStorageError("Invalid private pairing envelope")
    off=len(MAGIC);binding=raw[off:off+64].decode("ascii")
    if not HEX64.fullmatch(binding):raise PairingStorageError("Invalid private binding")
    clear=dpapi_current_user(raw[off+64:],pairing_entropy(binding),decrypt=True)
    def pairs(items):
        d={}
        for k,v in items:
            if k in d:raise ValueError("Duplicate pairing field")
            d[k]=v
        return d
    def constant(_):raise ValueError("Pairing constant denied")
    try:
        record=PairingRecord(**json.loads(clear.decode("utf-8"),object_pairs_hook=pairs,parse_constant=constant))
        if record.binding!=binding:raise ValueError("Binding mismatch")
        return record
    except Exception:raise PairingStorageError("Invalid protected pairing") from None


def _check_material(root,record):
    cert=root/"server-cert.pem";key=root/"server-key.pem"
    pem=_read(cert).decode("ascii")
    if verify_ca_profile(pem,record.host,record.created)!=record.fingerprint or not _read(key).startswith(b"-----BEGIN ENCRYPTED PRIVATE KEY-----"):
        raise PairingStorageError("TLS pairing material mismatch")
    # Staged path not yet fixed active namespace; native ACL/read guard already
    # validated before load. Key/cert match is enforced by OpenSSL.
    context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);context.minimum_version=ssl.TLSVersion.TLSv1_2
    if hasattr(ssl,"OP_NO_RENEGOTIATION"):context.options|=ssl.OP_NO_RENEGOTIATION
    context.load_cert_chain(str(cert),str(key),password=record.key_password)
    if not record.matches_cert(_read(cert).decode("ascii")):raise PairingStorageError("TLS cert changed")
    _file(key)
    return pem,context


def _cleanup_stage(stage,parent):
    # Only own newly generated stage root, explicitly bounded. No recursive
    # cleanup of existing pairing namespace or untrusted reparse/hardlink.
    if stage.parent!=parent or not stage.name.startswith(".chatik-pair-") or stage.resolve(strict=True)!=stage:
        return
    _dir(stage)
    for base,dirs,files in os.walk(stage,followlinks=False):
        for name in dirs:_dir(Path(base)/name)
        for name in files:_file(Path(base)/name,empty=True)
    shutil.rmtree(stage)


def provision_new_pairing(app_private_root,host,*,certificate_provider,port=DEFAULT_VOICE_PORT,
                          owner_confirmed=False,owner_mode="",new_pairing=False,wall=None,still_authorized=lambda:True):
    """Create only first dedicated namespace, never overwrite a prior pairing.
    Provider must be trusted pinned local crypto implementation, receives
    exclusive private stage+synthetic/new key password and host. No renderer
    executable path, PATH probing or external request. Returns public view only.
    """
    args={} if wall is None else {"wall":wall}
    seed=new_seed(host,port=port,owner_confirmed=owner_confirmed,owner_mode=owner_mode,new_pairing=new_pairing,**args)
    if not callable(certificate_provider) or not callable(still_authorized) or still_authorized() is not True:raise ValueError("Approved local certificate provider required")
    parent=_root(app_private_root);target=parent/NS
    try:target.lstat()
    except FileNotFoundError:pass
    else:raise PairingStorageError("Existing pairing must be handled explicitly; no overwrite")
    stage=parent/(".chatik-pair-"+secrets.token_hex(16));stage.mkdir(exist_ok=False)
    moved=False
    try:
        _dir(stage);certificate_provider(stage,seed.host,seed.key_password)
        cert=_read(stage/"server-cert.pem").decode("ascii")
        fp=verify_ca_profile(cert,seed.host,seed.created)
        record=PairingRecord(seed.host,seed.port,seed.token,seed.key_password,seed.binding,fp,seed.created)
        _check_material(stage,record)
        _write_new(stage/RECORD_FILE,_encrypt(record));_write_new(stage/LOCK_FILE,b"0")
        inbox=stage/"inbox-v1";inbox.mkdir();_dir(inbox)
        binding=inbox/record.binding;binding.mkdir();_dir(binding)
        _write_new(binding/"writer.lock",b"0")
        if _decrypt(_read(stage/RECORD_FILE))!=record:raise PairingStorageError("Protected staging verification failed")
        parent_id=_dir(parent);stage_id=_dir(stage)
        # Exact stage contents: no unexpected provider artifacts/links/data.
        if {p.name for p in stage.iterdir()}!={"server-cert.pem","server-key.pem",RECORD_FILE,LOCK_FILE,"inbox-v1"}:
            raise PairingStorageError("Unexpected private staging content")
        if still_authorized() is not True:raise PermissionError("Pairing authorization revoked")
        _move(stage,target)
        moved=True
        if _dir(parent)!=parent_id or _dir(target)!=stage_id:raise PairingStorageError("Provisioned directory identity changed")
        with NativePairingStore(app_private_root,owner_confirmed=True) as store:
            if store.load()!=record:raise PairingStorageError("Protected pairing commit verification failed")
        return record.public()
    finally:
        if not moved and stage.exists():
            try:_cleanup_stage(stage,parent)
            except Exception:pass # leave only isolated private stage for reviewed cleanup


class NativePairingStore:
    """Exclusive protected native pairing state transition, no real device I/O."""
    def __init__(self,app_private_root,*,owner_confirmed=False):
        if owner_confirmed is not True:raise PermissionError("Explicit Chatik pairing access required")
        import msvcrt
        self.app=_root(app_private_root);self.root=self.app/NS;self.root_id=_dir(self.root)
        self.lock_path=self.root/LOCK_FILE;self.lock_id=_file(self.lock_path)
        self.file=None;self.good=False
        fp=self.lock_path.open("r+b",buffering=0)
        try:
            if _identity(os.fstat(fp.fileno()))!=self.lock_id:raise PairingStorageError("Pairing lock identity changed")
            fp.seek(0);msvcrt.locking(fp.fileno(),msvcrt.LK_NBLCK,1)
            self.file=fp;self.good=True
            self.record=self._read()
        except BaseException:
            self.good=False;fp.close();self.file=None
            raise PairingStorageError("Protected pairing unavailable") from None
    def _guard(self):
        if not self.good or self.file is None or self.file.closed or _dir(self.root)!=self.root_id or _file(self.lock_path)!=self.lock_id or _identity(os.fstat(self.file.fileno()))!=self.lock_id:
            raise PairingStorageError("Pairing writer lease unavailable")
    def _read(self):
        self._guard()
        record=_decrypt(_read(self.root/RECORD_FILE))
        pem=_read(self.root/"server-cert.pem").decode("ascii")
        if verify_ca_profile(pem,record.host,record.created)!=record.fingerprint:raise PairingStorageError("Pairing cert mismatch")
        _file(self.root/"server-key.pem");return record
    def load(self):
        try:
            record=self._read()
            if record!=self.record:raise PairingStorageError("Pairing changed under exclusive writer")
            return record
        except Exception:
            self.good=False;raise PairingStorageError("Protected pairing unavailable") from None
    def tls(self):
        record=self.load()
        context=load_context(password=record.key_password,app_private_root=self.app)
        if self.load()!=record:raise PairingStorageError("Pairing changed during TLS load")
        return context
    def ca_pem(self):
        record=self.load();pem=_read(self.root/"server-cert.pem").decode("ascii")
        if not record.matches_cert(pem):raise PairingStorageError("Pairing cert mismatch")
        return pem
    def commit_transition(self,expected,updated):
        """Trusted parent only: expected gate's exact physical OK / actual TLS
        result. No arbitrary renderer command or generic document writes.
        """
        from dataclasses import replace
        try:
            current=self.load()
            if current!=expected or not isinstance(updated,PairingRecord) or (current.state,updated.state) not in (("pending","configured"),("configured","paired")) or updated!=replace(current,state=updated.state):
                return False
            path=self.root/RECORD_FILE;old_id=_file(path)
            temp=self.root/("pending-"+secrets.token_hex(16)+".tmp");ident=None
            try:
                ident=_write_new(temp,_encrypt(updated));self._guard()
                if _file(path)!=old_id or _file(temp)!=ident:raise PairingStorageError("Pairing path changed")
                _move(temp,path,replace=True)
                if _file(path)!=ident or self._read()!=updated:raise PairingStorageError("Pairing transition verify failed")
                self.record=updated;return True
            finally:
                if ident is not None:
                    try:
                        if _file(temp)==ident:temp.unlink()
                    except Exception:pass
        except Exception:
            self.good=False;return False
    def close(self):
        import msvcrt
        self.good=False;fp,self.file=self.file,None
        if fp is not None:
            try:fp.seek(0);msvcrt.locking(fp.fileno(),msvcrt.LK_UNLCK,1)
            finally:fp.close()
    def __enter__(self):return self
    def __exit__(self,*_):self.close()
