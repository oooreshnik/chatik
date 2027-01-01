"""Consciously pinned local Git OpenSSL dependency for this DEV candidate.
No PATH discovery/download, no arbitrary executable input. Pin catalog filled
from independently inspected local PE executable/import closure.
"""
from __future__ import annotations
import hashlib
import ctypes
import json
import os
from pathlib import Path
import re
import struct
import subprocess

# Populated after local inspection; exact immutable release catalog below.
PINNED={
    "msys-2.0.dll":"f1ec23dd9ea48c9e33f0c28a073d178dfac0019c9b53f28f6cecfff1898818dd",
    "msys-crypto-3.dll":"4177179201422803021348e862c5af19aa2eaba15634a4b36facfcd0984b9df4",
    "msys-ssl-3.dll":"de3b3d85f72cfc1e957bb788a2a652ddca33fd49f97b7bd0019cc1d7ea4b550d",
    "openssl.exe":"e7c10875d990b320a6000653b3a8c12f5aa06442c1937a246d2daeb342b7c9c5",
}
NAME=re.compile(r"[a-z0-9._-]{1,128}\.dll\Z")
MAX_PE=64*1024*1024


def git_bin():
    root=os.environ.get("ProgramFiles")
    if os.name!="nt" or not root:raise OSError("Pinned local DEV crypto unavailable")
    path=Path(root)/"Git"/"usr"/"bin"
    if path!=Path(r"C:\Program Files\Git\usr\bin"):raise OSError("Pinned local DEV crypto unavailable")
    return path


def _provider_acl(path):
    """Fixed ProgramFiles trust boundary: owner/admin/system may modify;
    other principals may only read/execute. No ACL changes or elevated launch.
    Same-account administrator tampering remains outside local DEV trust.
    """
    from ctypes import wintypes as w
    from private_tls import _current_sid
    adv=ctypes.WinDLL("advapi32",use_last_error=True,winmode=0x800)
    kernel=ctypes.WinDLL("kernel32",use_last_error=True,winmode=0x800)
    get=adv.GetNamedSecurityInfoW
    get.argtypes=[w.LPWSTR,w.DWORD,w.DWORD,ctypes.POINTER(ctypes.c_void_p),ctypes.c_void_p,ctypes.POINTER(ctypes.c_void_p),ctypes.c_void_p,ctypes.POINTER(ctypes.c_void_p)];get.restype=w.DWORD
    convert=adv.ConvertSidToStringSidW;convert.argtypes=[ctypes.c_void_p,ctypes.POINTER(ctypes.c_void_p)];convert.restype=w.BOOL
    free=kernel.LocalFree;free.argtypes=[ctypes.c_void_p];free.restype=ctypes.c_void_p
    info=adv.GetAclInformation;info.argtypes=[ctypes.c_void_p,ctypes.c_void_p,w.DWORD,w.DWORD];info.restype=w.BOOL
    ace_fn=adv.GetAce;ace_fn.argtypes=[ctypes.c_void_p,w.DWORD,ctypes.POINTER(ctypes.c_void_p)];ace_fn.restype=w.BOOL
    def sid_text(sid):
        out=ctypes.c_void_p()
        if not sid or not convert(sid,ctypes.byref(out)):raise OSError("Unverified DEV dependency ACL")
        try:return ctypes.wstring_at(out.value)
        finally:free(out)
    trusted={_current_sid(),"S-1-5-18","S-1-5-32-544","S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464"}
    owner,dacl,desc=ctypes.c_void_p(),ctypes.c_void_p(),ctypes.c_void_p()
    if get(str(path),1,0x1|0x4,ctypes.byref(owner),None,ctypes.byref(dacl),None,ctypes.byref(desc))!=0:
        raise OSError("Unverified DEV dependency ACL")
    try:
        if sid_text(owner) not in trusted or not dacl:raise OSError("Unverified DEV dependency owner")
        data=(w.DWORD*3)()
        if not info(dacl,ctypes.byref(data),ctypes.sizeof(data),2):raise OSError("Unverified DEV dependency ACL")
        writes=0x2|0x4|0x10|0x40|0x100|0x10000|0x40000|0x80000|0x40000000|0x10000000
        for i in range(data[0]):
            ace=ctypes.c_void_p()
            if not ace_fn(dacl,i,ctypes.byref(ace)):raise OSError("Unverified DEV dependency ACL")
            typ=ctypes.c_ubyte.from_address(ace.value).value
            flags=ctypes.c_ubyte.from_address(ace.value+1).value
            if typ==1 or flags&0x08:continue
            if typ!=0:raise OSError("Unsupported DEV dependency ACL")
            rights=ctypes.c_uint32.from_address(ace.value+4).value
            if rights&writes and sid_text(ctypes.c_void_p(ace.value+8)) not in trusted:
                raise OSError("Foreign write access to pinned DEV dependency")
    finally:
        if desc:free(desc)


def _safe_file(path):
    if not path.is_file() or path.resolve(strict=True)!=path:
        raise OSError("Pinned DEV dependency path mismatch")
    for p in (path,*path.parents):
        if getattr(p.lstat(),"st_file_attributes",0)&0x400:
            raise OSError("Pinned DEV dependency reparse path")
    for p in (path,path.parent,path.parent.parent,path.parent.parent.parent):_provider_acl(p)
    st=path.lstat()
    if not 1<=st.st_size<=MAX_PE or st.st_nlink!=1:raise OSError("Pinned DEV dependency invalid")
    return st


def _read(path):
    st=_safe_file(path)
    with path.open("rb") as f:
        data=f.read(MAX_PE+1)
        if len(data)!=st.st_size or len(data)>MAX_PE or os.fstat(f.fileno()).st_ino!=st.st_ino or _safe_file(path).st_ino!=st.st_ino:
            raise OSError("Pinned DEV dependency changed")
    return data


def pe_imports(data):
    """Bounded PE import+delay import closure, no executing candidate here."""
    if len(data)<64 or data[:2]!=b"MZ":raise ValueError("Invalid PE")
    pe=struct.unpack_from("<I",data,0x3c)[0]
    if pe+24>len(data) or data[pe:pe+4]!=b"PE\0\0":raise ValueError("Invalid PE")
    count,optlen=struct.unpack_from("<H",data,pe+6)[0],struct.unpack_from("<H",data,pe+20)[0]
    opt=pe+24
    if not 1<=count<=96 or opt+optlen+40*count>len(data):raise ValueError("Invalid PE sections")
    magic=struct.unpack_from("<H",data,opt)[0]
    if magic==0x20b:dd=opt+112;num=opt+108;imagebase=struct.unpack_from("<Q",data,opt+24)[0]
    elif magic==0x10b:dd=opt+96;num=opt+92;imagebase=struct.unpack_from("<I",data,opt+28)[0]
    else:raise ValueError("Invalid PE optional header")
    if dd>opt+optlen or num+4>opt+optlen:raise ValueError("Invalid PE directories")
    directories=min(struct.unpack_from("<I",data,num)[0],(opt+optlen-dd)//8)
    sections=[]
    for i in range(count):
        off=opt+optlen+40*i
        vsize,rva,rawsize,raw=struct.unpack_from("<IIII",data,off+8)
        if rawsize and raw+rawsize>len(data):raise ValueError("Invalid PE section")
        sections.append((rva,max(vsize,rawsize),raw,rawsize))
    def offset(rva,n=1):
        for start,size,raw,rawsize in sections:
            if start<=rva<start+size and rva-start+n<=rawsize:return raw+rva-start
        raise ValueError("Unmapped PE RVA")
    def dll(rva):
        start=offset(rva);end=data.find(b"\0",start,min(start+132,len(data)))
        if end<0:raise ValueError("Invalid import name")
        name=data[start:end].decode("ascii").lower()
        if not NAME.fullmatch(name) or "/" in name or "\\" in name:raise ValueError("Unsafe import name")
        return name
    names=set()
    for idx,desc_len,name_field in ((1,20,12),(13,32,4)):
        if idx>=directories:continue
        rva,size=struct.unpack_from("<II",data,dd+8*idx)
        if not rva:continue
        if not desc_len<=size<=1024*1024:raise ValueError("Invalid import directory size")
        start=offset(rva,desc_len)
        found=False
        for i in range(min(size//desc_len+1,4096)):
            off=start+desc_len*i
            if off+desc_len>len(data):raise ValueError("Truncated import descriptor")
            fields=data[off:off+desc_len]
            if not any(fields):found=True;break
            name_rva=struct.unpack_from("<I",fields,name_field)[0]
            if idx==13 and not (struct.unpack_from("<I",fields,0)[0]&1):
                name_rva-=imagebase
            names.add(dll(name_rva))
        if not found:raise ValueError("Unterminated import table")
    return names


def inspect_local_imports():
    """Local read-only audit for release maintainer, never downloads/provider use.
    Exe and all adjacent directly/transitively imported DLLs. Non-adjacent
    imports must be Windows system DLLs/API-set names. Dynamic providers/config
    disabled to private empty paths at execution.
    """
    base=git_bin();system=Path(os.environ.get("SystemRoot",""))/"System32"
    if not system.is_dir():raise OSError("Windows system directory unavailable")
    pending=["openssl.exe"];pins={}
    while pending:
        name=pending.pop()
        if name in pins:continue
        if len(pins)>=128:raise OSError("DEV dependency closure bound")
        data=_read(base/name);pins[name]=hashlib.sha256(data).hexdigest()
        for dll in pe_imports(data):
            if (base/dll).exists():pending.append(dll)
            elif dll.startswith(("api-ms-win-","ext-ms-win-")):continue
            elif not (system/dll).is_file():raise OSError("Unknown DEV executable dependency")
    return dict(sorted(pins.items()))


def catalog_id():
    return hashlib.sha256(json.dumps(PINNED,sort_keys=True,separators=(",",":")).encode("ascii")).hexdigest()


class PinnedDevOpenSSL:
    def __init__(self,expected_catalog):
        if type(expected_catalog) is not str or not PINNED or expected_catalog!=catalog_id():
            raise PermissionError("Pinned DEV crypto catalog required")
        self.base=git_bin();self.verify()
    def verify(self):
        if inspect_local_imports()!=PINNED:raise OSError("Pinned local DEV crypto dependency changed")
    def __call__(self,stage,host,password):
        """Trusted provisioning stage only, never persistent provider credentials.
        All tool bytes fixed; private password over stdin. Exact executable and
        imported adjacent DLL hashes checked before and after generation.
        """
        self.verify()
        expected=Path(os.environ.get("LOCALAPPDATA",""))/"Chatik"/"Devices"
        if not isinstance(stage,Path) or not stage.is_absolute() or stage.parent!=expected or not stage.name.startswith(".chatik-pair-") or stage.resolve(strict=True)!=stage:
            raise ValueError("Protected staging root required")
        from protocol import ChatikPairing
        ChatikPairing(host,18655,"a"*64)
        if type(password) is not str or not 16<=len(password)<=256 or any(ord(x)<32 or ord(x)>126 for x in password):
            raise ValueError("Private TLS password invalid")
        # No shell/current user config/provider module loading. Fixed testable
        # empty openssl.cnf disables system/user config and dynamic engines.
        config=stage/"fixture-openssl.cnf";modules=stage/"fixture-openssl-modules"
        with config.open("xb") as f:f.write(b"[req]\ndistinguished_name=dn\n[dn]\n")
        modules.mkdir()
        rand=stage/"fixture-random"
        system=Path(os.environ["SystemRoot"])/"System32"
        env={"SystemRoot":os.environ["SystemRoot"],"WINDIR":os.environ["SystemRoot"],
             "PATH":str(self.base)+os.pathsep+str(system),"OPENSSL_CONF":str(config),
             "OPENSSL_MODULES":str(modules),"OPENSSL_ENGINES":str(modules),
             "HOME":str(stage),"TMP":str(stage),"TEMP":str(stage),"RANDFILE":str(rand)}
        try:
            # Add explicit extensions without any untrusted config inputs.
            result=subprocess.run([str(self.base/"openssl.exe"),"req","-x509","-newkey","rsa:2048","-sha256",
                "-keyout",str(stage/"server-key.pem"),"-out",str(stage/"server-cert.pem"),"-days","730",
                "-subj",f"/CN={host}","-addext","basicConstraints=critical,CA:TRUE",
                "-addext","keyUsage=critical,digitalSignature,keyEncipherment,keyCertSign,cRLSign",
                "-addext","extendedKeyUsage=serverAuth","-addext",f"subjectAltName=IP:{host}","-passout","stdin"],
                input=(password+"\n").encode("ascii"),env=env,cwd=stage,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20,
                creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
            if result.returncode!=0:raise OSError("Pinned DEV certificate generation failed")
            self.verify()
        finally:
            # Only own generated empty config/modules/rand paths in stage.
            for path in (config,rand):
                try:
                    if path.is_file() and path.resolve(strict=True)==path:path.unlink()
                except OSError:pass
            try:modules.rmdir()
            except OSError:pass
