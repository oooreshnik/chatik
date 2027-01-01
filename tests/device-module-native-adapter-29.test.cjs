// Synthetic package/pipe only. Cross-process native QA uses a separately compiled fixture catalog.
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),path=require('node:path').win32;
const {createNativeDeviceModuleAdapter29}=require('../main/device-module-native-adapter-29');
const sha=b=>createHash('sha256').update(b).digest('hex');
const localAppDataRoot='C:\\Users\\Synthetic\\AppData\\Local',helperPath='C:\\Chatik\\resources\\ChatikDeviceStageNative.exe',archivePath='C:\\Downloads\\candidate.zip',scopeBinding='1'.repeat(64),profileId='profile.1',NOW=1700000000000;
function crc(b){let n=0xffffffff;for(const x of b){n^=x;for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;}return(n^0xffffffff)>>>0;}
function zip(files){let at=0;const local=[],central=[];for(const [name,b] of files){const n=Buffer.from(name),c=crc(b),l=Buffer.alloc(30),d=Buffer.alloc(46);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(33,12);l.writeUInt32LE(c,14);l.writeUInt32LE(b.length,18);l.writeUInt32LE(b.length,22);l.writeUInt16LE(n.length,26);d.writeUInt32LE(0x02014b50);d.writeUInt16LE(20,4);d.writeUInt16LE(20,6);d.writeUInt16LE(33,14);d.writeUInt32LE(c,16);d.writeUInt32LE(b.length,20);d.writeUInt32LE(b.length,24);d.writeUInt16LE(n.length,28);d.writeUInt32LE(32,38);d.writeUInt32LE(at,42);local.push(l,n,b);central.push(d,n);at+=l.length+n.length+b.length;}const dir=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(2,8);end.writeUInt16LE(2,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(at,16);return Buffer.concat([...local,dir,end]);}
function fixture(opts={}){
 const exe=Buffer.alloc(128);exe.write('MZ');exe.writeUInt32LE(64,0x3c);exe.writeUInt32LE(0x4550,64);exe.writeUInt16LE(0x8664,68);exe.writeUInt16LE(2,86);exe.writeUInt16LE(0x20b,88);
 const request={moduleId:'chatik-bridge',version:'0.1.0-candidate',platform:'win32-x64'},protocol='chatik-v10/1',manifest=Buffer.from(JSON.stringify({schema:1,...request,protocol,entrypoint:'ChatikBridge.exe',models:[{model:'m5stickc-plus2',support:'supported',capabilities:['ptt-pcm','task-status','codex-quotas']},{model:'m5sticks3',support:'unverified',capabilities:[]}],files:[{name:'ChatikBridge.exe',bytes:exe.length,sha256:sha(exe)}]}));
 const archive=zip([['manifest.json',manifest],['ChatikBridge.exe',exe]]),trustedRelease={...request,protocol,archiveSha256:sha(archive),archiveBytes:archive.length,manifestSha256:sha(manifest)},helper=Buffer.from('synthetic pinned helper bytes');
 const calls=[],reads=[];let ids=0,installed=false;
 const receipt=(status,reason,verified,scope='',operation='')=>({code:['verified','staged','not-installed'].includes(status)?0:status==='blocked'?2:1,output:Buffer.from(JSON.stringify({version:1,status,reason,moduleId:request.moduleId,releaseVersion:request.version,scopeDigest:scope,operationDigest:operation,archiveSha256:trustedRelease.archiveSha256,verified,activation:'not-attempted'})+'\r\n')});
 const fakeRun=async({helperPath:hp,mode,input})=>{assert.equal(hp,helperPath);calls.push({mode,input});if(mode==='--verify-dev'){assert.equal(input.length,0);return installed?receipt('verified','pinned-package-observed-inactive',true):receipt('not-installed','active-package-absent',false);}
  const pos=input.indexOf(10),fields=input.subarray(0,pos).toString('ascii').split('|');assert.equal(fields.length,10);assert.equal(fields[0],'CDI1');assert.equal(fields[1],profileId);assert.equal(fields[2],scopeBinding);assert.notEqual(fields[3],fields[4]);assert.equal(fields[6],''+NOW);assert.equal(fields[7],''+(NOW+120000));assert.equal(fields[9],''+archive.length);assert.deepEqual(input.subarray(pos+1),archive);
  const target=path.join(localAppDataRoot,'ChatikDeviceBridge-V10','packages','chatik-bridge',request.version),targetFingerprint=sha(Buffer.from(target));assert.equal(fields[8],targetFingerprint);const scope={action:'stage-managed-module',profileId,scopeBinding,moduleId:request.moduleId,version:request.version,platform:request.platform,protocol,archiveSha256:trustedRelease.archiveSha256,manifestSha256:trustedRelease.manifestSha256,targetFingerprint};assert.equal(fields[5],sha(Buffer.from(JSON.stringify(scope))));installed=true;return receipt('staged','pinned-package-committed-inactive',true,fields[5],sha(Buffer.from('chatik-operation-v1|'+fields[4])));};
 const config={localAppDataRoot,trustedRelease,executableSha256:sha(exe),executableBytes:exe.length,helperPath,helperSha256:sha(helper),helperBytes:helper.length,now:()=>NOW,id:()=>`unique-${++ids}`,readFile:async(p,n)=>{reads.push(p);const b=p===helperPath?helper:archive;assert.equal(n,b.length);return Buffer.from(b);},runNative:fakeRun,...opts};
 return {adapter:createNativeDeviceModuleAdapter29(config),config,calls,reads,receipt,archive,helper,exe,trustedRelease};
}
const args={archivePath,scopeBinding,profileId,ownerConfirmed:true,current:()=>true};
test('no pin, no owner confirmation, wrong binding/paths never read/process',async()=>{
 const f=fixture(),disabled=createNativeDeviceModuleAdapter29({...f.config,trustedRelease:null});assert.equal(disabled.available,false);assert.equal((await disabled.installFromPinnedArchive(args)).status,'blocked');
 for(const x of [{ownerConfirmed:false},{current:()=>false},{scopeBinding:'not-hash'},{profileId:'../../other'},{archivePath:'C:\\Downloads\\foo.exe'},{archivePath:'C:\\Dot\\..\\candidate.zip'}])assert.equal((await f.adapter.installFromPinnedArchive({...args,...x})).status,'blocked');assert.deepEqual(f.calls,[]);assert.deepEqual(f.reads,[]);
});
test('exact inactive installation, ten-field native receipt and independently verified executable path',async()=>{
 const f=fixture();assert.equal(f.adapter.available,true);assert.equal(await f.adapter.inspectModule({scopeBinding}),'not-installed');const result=await f.adapter.installFromPinnedArchive(args);
 assert.deepEqual(result,{ok:true,status:'staged',reason:'pinned-package-committed-inactive',activation:'not-attempted'});assert.deepEqual(f.calls.map(x=>x.mode),['--verify-dev','--install-dev','--verify-dev']);
 const proof=await f.adapter.verifyInstalled({scopeBinding,current:()=>true});assert.equal(proof.ok,true);assert.equal(proof.path,path.join(localAppDataRoot,'ChatikDeviceBridge-V10','packages','chatik-bridge','0.1.0-candidate','ChatikBridge.exe'));assert.equal(proof.sha256,sha(f.exe));assert.equal(proof.bytes,f.exe.length);
});
test('tampered selected ZIP or helper hash never launches installer',async()=>{
 const a=fixture();const altered=Buffer.from(a.archive);altered[50]^=1;const adapter=createNativeDeviceModuleAdapter29({...a.config,readFile:async p=>p===archivePath?altered:a.helper});assert.equal((await adapter.installFromPinnedArchive(args)).reason,'candidate-pin-mismatch');assert.deepEqual(a.calls,[]);
 const b=fixture();const corrupt=createNativeDeviceModuleAdapter29({...b.config,readFile:async p=>p===archivePath?b.archive:Buffer.alloc(b.helper.length,1)});assert.equal((await corrupt.installFromPinnedArchive(args)).status,'unknown');assert.deepEqual(b.calls,[]);
});
test('scope changes during file read or receipt prevent claiming successful install',async()=>{
 const f=fixture();let active=true;const a=createNativeDeviceModuleAdapter29({...f.config,readFile:async p=>{if(p===archivePath){active=false;return f.archive;}return f.helper;}});assert.equal((await a.installFromPinnedArchive({...args,current:()=>active})).status,'blocked');assert.deepEqual(f.calls,[]);
 active=true;const b=createNativeDeviceModuleAdapter29({...f.config,runNative:async input=>{const r=await f.config.runNative(input);active=false;return r;}});assert.equal((await b.installFromPinnedArchive({...args,current:()=>active})).status,'unknown');assert.equal(f.calls.length,1);
});
test('wrong scope/operation/hash, noncanonical or malformed receipt cannot claim installed',async()=>{
 for(const corrupt of [o=>({...o,scopeDigest:'0'.repeat(64)}),o=>({...o,operationDigest:'0'.repeat(64)}),o=>({...o,archiveSha256:'0'.repeat(64)}),o=>({...o,verified:false}),o=>({...o,activation:'started'})]){
  const f=fixture();const a=createNativeDeviceModuleAdapter29({...f.config,runNative:async input=>{const r=await f.config.runNative(input);return {...r,output:Buffer.from(JSON.stringify(corrupt(JSON.parse(r.output)))+'\n')};}});assert.equal((await a.installFromPinnedArchive(args)).status,'unknown');assert.equal(f.calls.length,1);
 }
 const f=fixture(),a=createNativeDeviceModuleAdapter29({...f.config,runNative:async()=>({code:0,output:Buffer.from('{}\n{}\n')})});assert.equal((await a.verifyInstalled({scopeBinding})).status,'unknown');
});
test('no post-staging verification, timeout or wrong read-only pin remains unknown with no auto retry',async()=>{
 const f=fixture(),a=createNativeDeviceModuleAdapter29({...f.config,runNative:async input=>input.mode==='--verify-dev'?{code:null,output:null}:f.config.runNative(input)});assert.equal((await a.installFromPinnedArchive(args)).reason,'post-staging-verification-unconfirmed');assert.equal(f.calls.length,1);
 const b=fixture({runNative:async()=>({code:null,output:null})});assert.equal((await b.adapter.installFromPinnedArchive(args)).status,'unknown');
});
