"""Read-only validation of independently provisioned Chatik TLS files.

Based on the owner's existing private-pairing ACL guard, no legacy imports,
paths, key migration, config discovery, file creation or token storage.
"""
from functools import lru_cache
import csv
import os
from pathlib import Path
import re
import ssl
import stat
import subprocess
from protocol import config_root

@lru_cache(maxsize=1)
def _current_sid():
    import ctypes as c
    from ctypes import wintypes as w
    get_dir=c.WinDLL("kernel32",use_last_error=True).GetSystemDirectoryW
    get_dir.argtypes=[w.LPWSTR,w.UINT];get_dir.restype=w.UINT
    buf=c.create_unicode_buffer(32768);n=get_dir(buf,len(buf))
    if not n or n>=len(buf):raise ValueError("Unsafe Windows ACL")
    who=Path(buf.value)/"whoami.exe"
    result=subprocess.run([str(who),"/user","/fo","csv","/nh"],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=5,check=True,text=True,errors="replace",creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    for row in csv.reader(result.stdout.splitlines()):
        for value in row:
            if re.fullmatch(r"S-1-\d+(?:-\d+)+",value):return value
    raise ValueError("Unsafe Windows ACL")

def _check_windows_acl(path):
    import ctypes as c
    from ctypes import wintypes as w
    adv=c.WinDLL("advapi32",use_last_error=True);kernel=c.WinDLL("kernel32",use_last_error=True)
    get=adv.GetNamedSecurityInfoW
    get.argtypes=[w.LPWSTR,w.DWORD,w.DWORD,c.POINTER(c.c_void_p),c.c_void_p,c.POINTER(c.c_void_p),c.c_void_p,c.POINTER(c.c_void_p)]
    get.restype=w.DWORD
    convert=adv.ConvertSidToStringSidW;convert.argtypes=[c.c_void_p,c.POINTER(c.c_void_p)];convert.restype=w.BOOL
    free=kernel.LocalFree;free.argtypes=[c.c_void_p];free.restype=c.c_void_p
    info=adv.GetAclInformation;info.argtypes=[c.c_void_p,c.c_void_p,w.DWORD,w.DWORD];info.restype=w.BOOL
    ace_fn=adv.GetAce;ace_fn.argtypes=[c.c_void_p,w.DWORD,c.POINTER(c.c_void_p)];ace_fn.restype=w.BOOL
    def sid_text(sid):
        out=c.c_void_p()
        if not sid or not convert(sid,c.byref(out)):raise ValueError("Unsafe Windows ACL")
        try:return c.wstring_at(out.value)
        finally:free(out)
    owner,dacl,desc=c.c_void_p(),c.c_void_p(),c.c_void_p()
    current=_current_sid();trusted={current,"S-1-5-18","S-1-5-32-544"}
    if get(str(path),1,0x1|0x4,c.byref(owner),None,c.byref(dacl),None,c.byref(desc))!=0:
        raise ValueError("Unsafe Windows ACL")
    try:
        if sid_text(owner) not in trusted or not dacl:raise ValueError("Unsafe Windows ACL")
        data=(w.DWORD*3)()
        if not info(dacl,c.byref(data),c.sizeof(data),2):raise ValueError("Unsafe Windows ACL")
        user_allowed=False
        for i in range(data[0]):
            ace=c.c_void_p()
            if not ace_fn(dacl,i,c.byref(ace)):raise ValueError("Unsafe Windows ACL")
            typ=c.c_ubyte.from_address(ace.value).value
            flags=c.c_ubyte.from_address(ace.value+1).value
            if typ==1:continue
            if typ!=0:raise ValueError("Unsafe Windows ACL")
            sid=sid_text(c.c_void_p(ace.value+8))
            if sid not in trusted and sid!="S-1-3-4":raise ValueError("Unsafe Windows ACL")
            if sid==current and not flags&0x08:user_allowed=True
        if not user_allowed:raise ValueError("Unsafe Windows ACL")
    finally:
        if desc:free(desc)

def private_path(path,*,directory):
    if not isinstance(path,Path) or not path.is_absolute():raise ValueError("Private path required")
    for p in (path,*path.parents):
        st=p.lstat()
        if stat.S_ISLNK(st.st_mode) or getattr(st,"st_file_attributes",0)&getattr(stat,"FILE_ATTRIBUTE_REPARSE_POINT",0x400):
            raise ValueError("Unsafe private path")
    st=path.lstat()
    if directory!=stat.S_ISDIR(st.st_mode) or not directory and (not stat.S_ISREG(st.st_mode) or st.st_nlink!=1 or not 1<=st.st_size<=65536):raise ValueError("Unsafe private path")
    if os.name=="nt":_check_windows_acl(path)
    elif st.st_uid!=os.getuid() or stat.S_IMODE(st.st_mode)&0o077:raise ValueError("Unsafe private mode")

def load_context(*,password,app_private_root):
    """Fixed separate namespace, encrypted server key at rest, no key creation."""
    if type(password) is not str or not 16<=len(password)<=256 or any(ord(x)<32 for x in password):raise ValueError("Invalid encrypted TLS key password")
    root=config_root(app_private_root);cert=root/"server-cert.pem";key=root/"server-key.pem"
    private_path(root,directory=True);private_path(cert,directory=False);private_path(key,directory=False)
    with key.open("rb") as file:
        if file.readline(64).rstrip(b"\r\n")!=b"-----BEGIN ENCRYPTED PRIVATE KEY-----":raise ValueError("Encrypted Chatik key required")
    context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);context.minimum_version=ssl.TLSVersion.TLSv1_2
    if hasattr(ssl,"OP_NO_RENEGOTIATION"):context.options|=ssl.OP_NO_RENEGOTIATION
    context.load_cert_chain(str(cert),str(key),password=password)
    private_path(root,directory=True);private_path(cert,directory=False);private_path(key,directory=False)
    return context
