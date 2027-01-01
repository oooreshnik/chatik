"""Build DEV-only native installer helper with one root-reviewed candidate pin.
Never installs or runs the candidate; compiled helper runs only --self-test.
Requires explicit expected version and three independently reviewed SHA-256 values;
never reads a downloaded untrusted pin as authority or changes app catalog.
"""
from __future__ import annotations
import argparse,hashlib,io,json,os,re,stat,subprocess,sys,uuid,zipfile
from pathlib import Path
REPO=Path(__file__).absolute().parent
SHA=re.compile(r'[a-f0-9]{64}\Z');VERSION=re.compile(r'[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}-candidate\Z')
MAX_ARCHIVE=128*1024*1024;MAX_MANIFEST=64*1024;MAX_EXE=64*1024*1024

def sha(b):return hashlib.sha256(b).hexdigest()

def exact_file(p,max_size):
    s=p.lstat()
    if not stat.S_ISREG(s.st_mode) or getattr(s,'st_file_attributes',0)&0x400 or s.st_nlink!=1 or not 1<=s.st_size<=max_size:raise ValueError('Unsafe candidate file')
    with p.open('rb') as f:b=f.read(max_size+1)
    t=p.lstat();assert len(b)==s.st_size and (s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns)==(t.st_dev,t.st_ino,t.st_size,t.st_mtime_ns,t.st_ctime_ns),'Candidate file changed'
    return b

def validated(dir_path,v,a,m,e):
    if not VERSION.fullmatch(v) or not all(SHA.fullmatch(x) for x in (a,m,e)):raise ValueError('Explicit reviewed version and SHA-256 pins required')
    parent=REPO.parent/(REPO.name+'-bridge-candidates');d=dir_path.absolute()
    if d.name!='candidate' or d.parent.parent!=parent or d.resolve(strict=True)!=d or not d.parent.name.startswith(v+'-'):raise ValueError('Only exact isolated candidate-build output is accepted')
    for component in (parent,d.parent,d):
        st=component.lstat()
        if not stat.S_ISDIR(st.st_mode) or getattr(st,'st_file_attributes',0)&0x400:raise ValueError('Unsafe candidate directory')
    archive=exact_file(d/f'chatik-bridge-{v}-win32-x64.zip',MAX_ARCHIVE);manifest=exact_file(d/'manifest.json',MAX_MANIFEST)
    if sha(archive)!=a or sha(manifest)!=m:raise ValueError('Reviewed package/manifest pin mismatch')
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        names=z.namelist();assert names==['manifest.json','ChatikBridge.exe'] and z.testzip() is None,'Invalid flat package'
        assert all(i.create_system==0 and i.external_attr==0x20 and i.compress_type==zipfile.ZIP_STORED and not i.extra and not i.comment and not i.flag_bits for i in z.infolist()),'Noncanonical zip'
        assert z.read('manifest.json')==manifest and 1<=z.getinfo('ChatikBridge.exe').file_size<=MAX_EXE,'Manifest/executable bounds';exe=z.read('ChatikBridge.exe')
    data=json.loads(manifest);assert json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode('utf-8')==manifest,'Noncanonical manifest'
    assert data['schema']==1 and data['moduleId']=='chatik-bridge' and data['version']==v and data['platform']=='win32-x64' and data['protocol']=='chatik-v10/1' and data['entrypoint']=='ChatikBridge.exe' and data['files']==[{'name':'ChatikBridge.exe','bytes':len(exe),'sha256':e}] and sha(exe)==e,'Reviewed executable/manifest mismatch'
    from struct import unpack_from
    off=unpack_from('<I',exe,0x3c)[0];assert exe[:2]==b'MZ' and 64<=off<=len(exe)-26 and exe[off:off+4]==b'PE\0\0' and unpack_from('<H',exe,off+4)[0]==0x8664 and unpack_from('<H',exe,off+24)[0]==0x20b,'Not x64 PE'
    return {'version':v,'archiveSha256':a,'archiveBytes':len(archive),'manifestSha256':m,'manifestBytes':len(manifest),'executableSha256':e,'executableBytes':len(exe)}

def build(pins):
    if sys.platform!='win32':raise ValueError('Windows-only build')
    out=REPO.parent/('chatik-native-dev-helper-'+uuid.uuid4().hex);out.mkdir(exist_ok=False)
    src=out/'ReviewedDevCatalog.cs';src.write_text('internal static class DeviceStageNativeCatalog {\n'
        'public const bool DevEnabled=true, QaFixtureEnabled=false;\n'
        f'public const string Version="{pins["version"]}",ArchiveSha="{pins["archiveSha256"]}",ManifestSha="{pins["manifestSha256"]}",ExeSha="{pins["executableSha256"]}";\n'
        f'public const int ArchiveBytes={pins["archiveBytes"]},ManifestBytes={pins["manifestBytes"]},ExeBytes={pins["executableBytes"]};\n'+'}\n',encoding='utf-8')
    exe=out/'ChatikDeviceStageNative.exe';csc=Path(os.environ['SystemRoot'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe';assert csc.is_file(),'Preinstalled csc unavailable'
    originals=[REPO/'device-stage-native.cs',REPO/'device-stage-native-dev.cs'];frozen={x.name:exact_file(x,1024*1024) for x in originals}
    for name,b in frozen.items():
        with (out/name).open('xb') as f:f.write(b)
    sources=[out/x.name for x in originals]+[src];result=subprocess.run([str(csc),'/nologo','/target:exe','/platform:x64','/optimize+',f'/out:{exe}',*[str(s) for s in sources]],stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=False,timeout=60);assert result.returncode==0,'Native compilation failed'
    proof=subprocess.run([str(exe),'--self-test'],stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=False,timeout=90,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0));assert proof.returncode==0 and proof.stdout.strip()==b'native-stage-self-test ok count=22 junction=tested hardlink=tested','Native kernel QA failed'
    assert all(exact_file(x,1024*1024)==frozen[x.name] for x in originals),'Native source changed during build'
    receipt={'status':'reviewed-dev-helper-built-not-installed','nativeTests':22,**pins,'helperPath':str(exe),'helperSha256':sha(exe.read_bytes()),'helperBytes':exe.stat().st_size,'sourceSha256':{s.name:sha(s.read_bytes()) for s in sources}}
    (out/'helper-build-receipt.json').write_text(json.dumps(receipt,separators=(',',':')),encoding='utf-8');return receipt

def main():
    if not __debug__:raise RuntimeError("Optimized Python cannot build a reviewed DEV helper")
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--candidate-dir',required=True,type=Path);p.add_argument('--version',required=True);p.add_argument('--expected-archive-sha256',required=True);p.add_argument('--expected-manifest-sha256',required=True);p.add_argument('--expected-exe-sha256',required=True);args=p.parse_args()
    print(json.dumps(build(validated(args.candidate_dir,args.version,args.expected_archive_sha256,args.expected_manifest_sha256,args.expected_exe_sha256)),separators=(',',':')))

if __name__=='__main__':main()
