"""Next-candidate independent Chatik-only Inbox durable CAS store.
Only a protected, provisioned binding root. No permission/credential changes,
no default plaintext, no access to legacy Bridge, no directory creation.
Native implementation remains unexercised until approved Windows QA.
"""
from __future__ import annotations
from copy import deepcopy
from dataclasses import dataclass
import ctypes
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import stat
import threading
from inbox import NAMESPACE, HEX64, empty, _validate, ACTIVE

MAGIC=b"CHATIK-INBOX/1\0"
MAX_CLEAR=2*1024*1024
MAX_CIPHER=MAX_CLEAR+65536
DIR_NAME="inbox-v1"
BRIDGE_DIR="ChatikDeviceBridge-V10"
LEDGER_NAME="outbox.dpapi"
LOCK_NAME="writer.lock"


class StoreError(OSError):
    pass


def _binding(binding):
    if type(binding) is not str or not HEX64.fullmatch(binding):raise ValueError("Invalid pairing binding")
    return binding


def entropy(binding):
    """Domain/binding separation. Not a password and never a provider token."""
    return hashlib.sha256((NAMESPACE+":"+_binding(binding)).encode("ascii")).digest()


def _decode(raw,binding):
    if type(raw) is not bytes or not 1<=len(raw)<=MAX_CLEAR:raise StoreError("Invalid protected outbox")
    def pairs(items):
        d={}
        for k,v in items:
            if k in d:raise ValueError("Duplicate key")
            d[k]=v
        return d
    def constant(_):raise ValueError("Nonfinite constant")
    try:
        data=json.loads(raw.decode("utf-8"),object_pairs_hook=pairs,parse_constant=constant)
        _validate(data,binding)
        return data
    except Exception:raise StoreError("Invalid protected outbox") from None


def _encode(data,binding):
    _validate(data,binding)
    raw=json.dumps(data,ensure_ascii=True,separators=(",",":"),allow_nan=False).encode("ascii")
    if len(raw)>MAX_CLEAR:raise StoreError("Outbox bound exceeded")
    return raw


def _monotonic(old,new):
    """Keep immutable IDs/labels/time, attempted fence and terminal tombstones.
    Replacing entire ledger with valid-looking rollback is never a CAS update.
    """
    if new["seq"]!=old["seq"]+1 or len(new["rows"])<len(old["rows"]):return False
    for a,b in zip(old["rows"],new["rows"]):
        if any(a[k]!=b[k] for k in a if k not in ("state","attempted")):return False
        if a["attempted"] and not b["attempted"]:return False
        if a["state"] not in ACTIVE and a!=b:return False
        if a["state"]=="delivered" and b["state"]=="queued":return False
    if any(row["state"]!="queued" or row["attempted"] for row in new["rows"][len(old["rows"]):]):return False
    return True


class ProtectedInboxStore:
    """InboxQueue injected store implementation, never exposed to renderer.

    backend.prepare(binding) obtains exclusive writer lease over preprovisioned
    namespace for this binding. backend.read_cipher(lease) bounded encrypted
    bytes (FileNotFoundError only on absent ledger); backend.write_cipher
    atomically commits encrypted bytes and refuses existing file on create.
    Backend protects current user, validates ACL/path and owns lease identity.
    Backend injection is trusted dependency/test seam, not a settings input.
    """
    namespace=NAMESPACE

    def __init__(self,backend,binding,*,owner_confirmed=False,newly_paired=False):
        self.binding=_binding(binding)
        if owner_confirmed is not True:raise PermissionError("Explicit protected Inbox approval required")
        if type(newly_paired) is not bool:raise PermissionError("Fresh pairing flag required")
        for fn in ("prepare","read_cipher","write_cipher","protect","unprotect","release"):
            if not callable(getattr(backend,fn,None)):raise ValueError("Protected backend required")
        self.backend=backend;self.lock=threading.RLock();self.lease=None;self.healthy=False;self.last_seq=-1;self.last_digest=None
        self._entropy=entropy(binding)
        try:
            self.lease=backend.prepare(binding)
            if self.lease is None:raise StoreError("Exclusive protected writer unavailable")
            self.healthy=True
            try:data=self._read()
            except FileNotFoundError:
                # Missing normal ledger is a failure, not empty history. Only a
                # freshly provisioned unique binding can initialize once.
                if not newly_paired:raise StoreError("Protected ledger missing; new pairing required") from None
                data=empty(binding);self._write(data,create=True);data=self._read()
            else:
                if newly_paired:raise StoreError("Fresh binding already has a ledger")
            if newly_paired and data!=empty(binding):raise StoreError("Fresh ledger did not commit")
            self._remember(data)
        except Exception:
            self.close()
            raise StoreError("Protected Chatik Inbox unavailable") from None

    def _remember(self,data):
        self.last_seq=data["seq"]
        self.last_digest=hashlib.sha256(_encode(data,self.binding)).digest()

    def _read(self,*,after_commit=None):
        blob=self.backend.read_cipher(self.lease)
        if type(blob) is not bytes or not len(MAGIC)<len(blob)<=MAX_CIPHER or not blob.startswith(MAGIC):
            raise StoreError("Invalid encrypted outbox")
        raw=self.backend.unprotect(blob[len(MAGIC):],self._entropy)
        data=_decode(raw,self.binding)
        if after_commit is not None:
            if data!=after_commit:raise StoreError("Protected commit verification failed")
        elif self.last_digest is not None and (data["seq"]!=self.last_seq or hashlib.sha256(_encode(data,self.binding)).digest()!=self.last_digest):
            raise StoreError("Outbox changed under exclusive writer")
        return data

    def _write(self,data,*,create=False):
        raw=_encode(data,self.binding)
        cipher=self.backend.protect(raw,self._entropy)
        if type(cipher) is not bytes or not 1<=len(cipher)<=MAX_CIPHER-len(MAGIC) or raw==cipher:
            raise StoreError("Protected store encryption failed")
        if self.backend.write_cipher(self.lease,MAGIC+cipher,create=create) is not True:
            raise StoreError("Protected atomic commit failed")

    def load(self):
        with self.lock:
            if not self.healthy or self.lease is None:raise StoreError("Protected store closed")
            try:
                data=self._read();self._remember(data)
                return deepcopy(data)
            except Exception:
                self.healthy=False
                raise StoreError("Protected ledger read failed") from None

    def replace(self,old_seq,new_ledger):
        with self.lock:
            if not self.healthy or self.lease is None:return False
            if type(old_seq) is not int or old_seq<0:return False
            try:
                old=self._read()
                new=deepcopy(new_ledger);_validate(new,self.binding)
                if old["seq"]!=old_seq or not _monotonic(old,new):return False
                self._write(new)
                # Re-read DPAPI-protected committed bytes under exclusive lease;
                # a partial/uncertain write cannot be reported as durable.
                self._read(after_commit=new)
                self._remember(new)
                return True
            except Exception:
                self.healthy=False
                return False

    def close(self):
        with self.lock:
            self.healthy=False
            lease,self.lease=self.lease,None
            if lease is not None:
                try:self.backend.release(lease)
                except Exception:pass
    def __enter__(self):return self
    def __exit__(self,*_):self.close()


def dpapi_current_user(data,extra,*,decrypt=False):
    """Windows native CurrentUser + UI forbidden + binding entropy.
    No CRYPTPROTECT_LOCAL_MACHINE, no filesystem or account/profile token.
    """
    if os.name!="nt" or type(data) is not bytes or not 1<=len(data)<=MAX_CIPHER or type(extra) is not bytes or len(extra)!=32:
        raise StoreError("DPAPI unavailable")
    from ctypes import wintypes as w
    class Blob(ctypes.Structure):
        _fields_=[("cbData",w.DWORD),("pbData",ctypes.POINTER(ctypes.c_ubyte))]
    crypt=ctypes.WinDLL("crypt32",use_last_error=True,winmode=0x800)
    kernel=ctypes.WinDLL("kernel32",use_last_error=True,winmode=0x800)
    kernel.LocalFree.argtypes=[ctypes.c_void_p];kernel.LocalFree.restype=ctypes.c_void_p
    inbuf=(ctypes.c_ubyte*len(data)).from_buffer_copy(data)
    entbuf=(ctypes.c_ubyte*len(extra)).from_buffer_copy(extra)
    src=Blob(len(data),ctypes.cast(inbuf,ctypes.POINTER(ctypes.c_ubyte)))
    ent=Blob(len(extra),ctypes.cast(entbuf,ctypes.POINTER(ctypes.c_ubyte)))
    dst=Blob()
    fn=crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
    fn.argtypes=[ctypes.POINTER(Blob),ctypes.c_void_p,ctypes.POINTER(Blob),ctypes.c_void_p,ctypes.c_void_p,w.DWORD,ctypes.POINTER(Blob)];fn.restype=w.BOOL
    try:
        if not fn(ctypes.byref(src),None,ctypes.byref(ent),None,None,1,ctypes.byref(dst)):
            raise StoreError("DPAPI failed")
        bound=MAX_CLEAR if decrypt else MAX_CIPHER-len(MAGIC)
        if not dst.pbData or not 1<=dst.cbData<=bound:raise StoreError("DPAPI output bound")
        return ctypes.string_at(dst.pbData,dst.cbData)
    finally:
        ctypes.memset(inbuf,0,len(data));ctypes.memset(entbuf,0,len(extra))
        if dst.pbData:
            if 0<dst.cbData<=MAX_CIPHER:ctypes.memset(dst.pbData,0,dst.cbData)
            kernel.LocalFree(dst.pbData)


def binding_root(app_private_root,binding):
    """Exact separate namespace. No path creation/scan."""
    if not isinstance(app_private_root,Path) or not app_private_root.is_absolute():
        raise ValueError("Explicit private Chatik Devices root required")
    return app_private_root/BRIDGE_DIR/DIR_NAME/_binding(binding)


def _identity(st):
    # Missing stable file identity is not a trusted handle.
    if not st.st_ino:raise StoreError("File identity unavailable")
    return (st.st_dev,st.st_ino)


def _regular(st,*,directory=False,size_bound=MAX_CIPHER,allow_empty=False):
    if stat.S_ISLNK(st.st_mode) or getattr(st,"st_file_attributes",0)&getattr(stat,"FILE_ATTRIBUTE_REPARSE_POINT",0x400):
        raise StoreError("Reparse path denied")
    if directory:
        if not stat.S_ISDIR(st.st_mode):raise StoreError("Private directory required")
    elif not stat.S_ISREG(st.st_mode) or st.st_nlink!=1 or not (0 if allow_empty else 1)<=st.st_size<=size_bound:
        raise StoreError("Private file invalid")


@dataclass(frozen=True)
class _Lease:
    root:Path
    lock_path:Path
    lock_file:object
    root_identity:tuple
    lock_identity:tuple


class WindowsInboxBackend:
    """Native primitives for a provisioned per-pairing root only.

    Existing root/lock must already be private owner-authorized and protected.
    Strict ACL (current user/system/admin, inherited nontrusted allows denied)
    and non-reparse ancestors, single-link file identity before/after read.
    An exclusive msvcrt first-byte writer guard plus atomic Win32 move prevents
    cooperating owners from racing. This is not a defense against arbitrary
    code running as the same Windows account/admin. Native QA pending.
    """
    def __init__(self,app_private_root):
        if os.name!="nt":raise StoreError("Windows protected outbox only")
        local=os.environ.get("LOCALAPPDATA")
        if not local or not isinstance(app_private_root,Path) or not app_private_root.is_absolute():
            raise StoreError("Protected Chatik Devices root required")
        expected=Path(local)/"Chatik"/"Devices"
        if os.path.normcase(os.path.normpath(str(app_private_root)))!=os.path.normcase(os.path.normpath(str(expected))) or not re.fullmatch(r"[A-Za-z]:",app_private_root.drive):
            raise StoreError("Unexpected Chatik Devices root")
        # No dot segments, alternate data streams, UNC, or reparse traversal.
        if any(x in (".","..") or ":" in x for x in app_private_root.parts[1:]):raise StoreError("Unsafe private path")
        self.app_root=app_private_root;self._lease=None

    def _acl(self,path):
        # Shared helper belongs to this new Chatik candidate (no old imports).
        from private_tls import _check_windows_acl
        _check_windows_acl(path)

    def _ancestors(self,path):
        for p in (path,*path.parents):
            st=p.lstat()
            if stat.S_ISLNK(st.st_mode) or getattr(st,"st_file_attributes",0)&getattr(stat,"FILE_ATTRIBUTE_REPARSE_POINT",0x400):
                raise StoreError("Unsafe path")

    def _directory(self,path):
        self._ancestors(path);st=path.lstat();_regular(st,directory=True);self._acl(path);return _identity(st)

    def _file(self,path,*,bound=MAX_CIPHER,allow_empty=False):
        self._ancestors(path);st=path.lstat();_regular(st,size_bound=bound,allow_empty=allow_empty);self._acl(path);return _identity(st)

    def _check(self,lease):
        if not isinstance(lease,_Lease) or lease is not self._lease or lease.lock_file.closed:
            raise StoreError("Protected writer lease unavailable")
        if self._directory(lease.root)!=lease.root_identity or self._file(lease.lock_path,bound=64)!=lease.lock_identity or _identity(os.fstat(lease.lock_file.fileno()))!=lease.lock_identity:
            raise StoreError("Protected writer path changed")

    def prepare(self,binding):
        import msvcrt
        if self._lease is not None:raise StoreError("Protected writer already owned")
        root=binding_root(self.app_root,binding)
        # No mkdir, chmod, ACL alteration or lock creation. Trusted future
        # physical pairing service provisions its new private binding only.
        self._directory(root.parent.parent);self._directory(root.parent)
        root_ident=self._directory(root)
        lock=root/LOCK_NAME;lock_ident=self._file(lock,bound=64)
        fd=lock.open("r+b",buffering=0)
        try:
            if _identity(os.fstat(fd.fileno()))!=lock_ident:raise StoreError("Writer lock changed")
            fd.seek(0);msvcrt.locking(fd.fileno(),msvcrt.LK_NBLCK,1)
            lease=_Lease(root,lock,fd,root_ident,lock_ident);self._lease=lease
            self._check(lease);return lease
        except Exception:
            self._lease=None;fd.close();raise StoreError("Exclusive writer unavailable") from None

    def read_cipher(self,lease):
        self._check(lease);path=lease.root/LEDGER_NAME
        ident=self._file(path) # missing ledger escapes as FileNotFoundError
        with path.open("rb") as f:
            fst=os.fstat(f.fileno());_regular(fst)
            if _identity(fst)!=ident:raise StoreError("Ledger handle changed")
            value=f.read(MAX_CIPHER+1)
            if len(value)>MAX_CIPHER or self._file(path)!=ident or _identity(os.fstat(f.fileno()))!=ident:
                raise StoreError("Ledger path changed")
        self._check(lease);return value

    def write_cipher(self,lease,value,*,create=False):
        if type(value) is not bytes or not len(MAGIC)<len(value)<=MAX_CIPHER or not value.startswith(MAGIC):
            raise StoreError("Encrypted outbox required")
        self._check(lease);path=lease.root/LEDGER_NAME
        try:old_identity=self._file(path)
        except FileNotFoundError:
            if not create:raise StoreError("Missing current ledger") from None
            old_identity=None
        else:
            if create:raise StoreError("Existing private ledger")
        temp=lease.root/("pending-"+secrets.token_hex(16)+".tmp")
        temp_identity=None
        try:
            # Empty new file first; validate inherited ACL before writing any
            # encrypted content. Private provisioned root must inherit securely.
            with temp.open("xb",buffering=0) as f:
                temp_identity=_identity(os.fstat(f.fileno()))
                if self._file(temp,allow_empty=True)!=temp_identity:raise StoreError("Temporary private file invalid")
                if f.write(value)!=len(value):raise StoreError("Incomplete protected write")
                f.flush();os.fsync(f.fileno())
                if self._file(temp)!=temp_identity:raise StoreError("Temporary file changed")
            self._check(lease)
            if old_identity is not None and self._file(path)!=old_identity:raise StoreError("Current ledger changed")
            if self._file(temp)!=temp_identity:raise StoreError("Temporary ledger changed")
            # Move only these checked paths within explicit validated root.
            # MOVEFILE_WRITE_THROUGH and no REPLACE when initializing.
            from ctypes import wintypes as w
            move=ctypes.WinDLL("kernel32",use_last_error=True,winmode=0x800).MoveFileExW
            move.argtypes=[w.LPCWSTR,w.LPCWSTR,w.DWORD];move.restype=w.BOOL
            if not move(str(temp),str(path),0x8|(0 if create else 0x1)):
                raise StoreError("Protected atomic replace failed")
            if self._file(path)!=temp_identity:raise StoreError("Committed file identity changed")
            self._check(lease);return True
        finally:
            # Only own newly written temp, never recursive deletion or other
            # directories. If tampered/replaced, leave it for approved cleanup.
            if temp_identity is not None:
                try:
                    if self._file(temp,allow_empty=True)==temp_identity:temp.unlink()
                except (OSError,ValueError):pass

    def protect(self,clear,extra):return dpapi_current_user(clear,extra)
    def unprotect(self,cipher,extra):return dpapi_current_user(cipher,extra,decrypt=True)

    def release(self,lease):
        import msvcrt
        if lease is not self._lease:return
        self._lease=None
        try:
            lease.lock_file.seek(0);msvcrt.locking(lease.lock_file.fileno(),msvcrt.LK_UNLCK,1)
        finally:lease.lock_file.close()


def open_windows_inbox_store(app_private_root,binding,*,owner_confirmed=False,newly_paired=False):
    """No hidden activation. Requires authorized separately provisioned root."""
    if owner_confirmed is not True:raise PermissionError("Explicit Chatik Inbox approval required")
    return ProtectedInboxStore(WindowsInboxBackend(app_private_root),binding,owner_confirmed=True,newly_paired=newly_paired)
