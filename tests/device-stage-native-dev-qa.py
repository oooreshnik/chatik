# Cross-process DEV helper QA: synthetic PE bytes never executed as a module;
# fixture catalog has DevEnabled=False, QA-only isolated temp staging. No real
# appdata, Dot, network, service, physical device, real release or installation.
from __future__ import annotations
import hashlib,json,os,subprocess,sys,time,uuid
from pathlib import Path
REPO=Path(__file__).absolute().parents[1]
sys.path.insert(0,str(REPO/'devices/chatik-bridge'))
from package_candidate import make_candidate_bytes

def sha(b):return hashlib.sha256(b).hexdigest()

def fixture():
    p=bytearray(128);p[:2]=b'MZ';p[0x3c:0x40]=(64).to_bytes(4,'little');p[64:68]=b'PE\0\0';p[68:70]=(0x8664).to_bytes(2,'little');p[86:88]=(2).to_bytes(2,'little');p[88:90]=(0x20b).to_bytes(2,'little')
    e=bytes(p);m,z,pin=make_candidate_bytes('0.0.1-candidate',e)
    return m,z,pin,e

def catalog_source(pin,manifest,exe):
    return ('internal static class DeviceStageNativeCatalog {\n'
        'public const bool DevEnabled=false, QaFixtureEnabled=true;\n'
        f'public const string Version="{pin["version"]}",ArchiveSha="{pin["archiveSha256"]}",ManifestSha="{pin["manifestSha256"]}",ExeSha="{sha(exe)}";\n'
        f'public const int ArchiveBytes={pin["archiveBytes"]},ManifestBytes={len(manifest)},ExeBytes={len(exe)};\n'+'}\n')

def frame(pin,archive,profile='primary',consent='fixture-approval',operation='fixture-operation',binding=None,confirmed=None,expires=None,scope=None,target=None):
    now=int(time.time()*1000);confirmed=now if confirmed is None else confirmed;expires=now+120000 if expires is None else expires
    target=sha(b'chatik-native-install-fixture-target-v1') if target is None else target
    binding=sha(b'fixture-owner-binding') if binding is None else binding
    context={'action':'stage-managed-module','profileId':profile,'scopeBinding':binding,'moduleId':pin['moduleId'],'version':pin['version'],'platform':pin['platform'],'protocol':pin['protocol'],'archiveSha256':pin['archiveSha256'],'manifestSha256':pin['manifestSha256'],'targetFingerprint':target}
    scope=sha(json.dumps(context,separators=(',',':')).encode('ascii')) if scope is None else scope
    header=f'CDI1|{profile}|{binding}|{consent}|{operation}|{scope}|{confirmed}|{expires}|{target}|{len(archive)}\n'.encode('ascii')
    return header+archive,scope

def run():
    if sys.platform!='win32':raise RuntimeError('Windows-only native QA')
    m,z,pin,e=fixture();parent=REPO.parent;out=parent/('chatik-native-dev-fixture-qa-'+uuid.uuid4().hex);out.mkdir(exist_ok=False)
    catalog=out/'SyntheticQaCatalog.cs';catalog.write_text(catalog_source(pin,m,e),encoding='utf-8');exe=out/'ChatikDeviceStageNative-FixtureQA.exe'
    csc=Path(os.environ['SystemRoot'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe';assert csc.is_file()
    result=subprocess.run([str(csc),'/nologo','/target:exe','/platform:x64','/optimize+',f'/out:{exe}',str(REPO/'device-stage-native.cs'),str(REPO/'device-stage-native-dev.cs'),str(catalog)],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=60,check=False);assert result.returncode==0,result.stdout+result.stderr
    def call(data,cmd='--qa-install-fixture'):
        return subprocess.run([str(exe),cmd],input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=60,check=False,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    data,scope=frame(pin,z);r=call(data);assert r.returncode==0,(r.returncode,r.stdout,r.stderr);v=json.loads(r.stdout)
    assert v=={'version':1,'status':'staged','reason':'pinned-package-committed-inactive','moduleId':'chatik-bridge','releaseVersion':pin['version'],'scopeDigest':scope,'operationDigest':sha(b'chatik-operation-v1|fixture-operation'),'archiveSha256':pin['archiveSha256'],'verified':True,'activation':'not-attempted'}
    cases=[frame(pin,bytes([z[0]^1])+z[1:])[0],data+b'x',frame(pin,z,scope='0'*64)[0],frame(pin,z,confirmed=1,expires=2)[0],frame(pin,z,target='0'*64)[0],b'CDI1|bad\n',data[:-1]]
    for invalid in cases:
        r=call(invalid);assert r.returncode!=0,(r.stdout,r.stderr);assert json.loads(r.stdout)['status']=='blocked'
    # This binary's compile-time DevEnabled is FALSE: even the proper frame
    # cannot invoke the real local package route. No actual user path is opened.
    r=call(data,'--install-dev');assert r.returncode==2 and not r.stdout
    r=call(b'','--verify-dev');assert r.returncode==2 and not r.stdout
    print(json.dumps({'status':'synthetic-cross-process-native-dev-only','tests':10,'sourceSha256':sha((REPO/'device-stage-native-dev.cs').read_bytes()),'fixtureHelperSha256':sha(exe.read_bytes())},separators=(',',':')))

if __name__=='__main__':run()
