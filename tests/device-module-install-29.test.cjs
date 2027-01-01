// Synthetic archive and in-memory adapter only. No filesystem writes, real
// executable, native ACL claim, actual app-data, device or installation.
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {verifyExactManagedArchive,createManagedDeviceProvisioner}=require('../main/device-module-install-29');
const sha=b=>createHash('sha256').update(b).digest('hex');
const request={moduleId:'chatik-bridge',version:'0.1.0-candidate',platform:'win32-x64'},localAppDataRoot='C:\\Users\\Synthetic\\AppData\\Local',profileId='primary',consentId='approvalA',now=1700000000000;
function crc(buf){let n=0xffffffff;for(const byte of buf){n^=byte;for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;}return (n^0xffffffff)>>>0;}
function syntheticPE(){const p=Buffer.alloc(128);p.write('MZ');p.writeUInt32LE(64,0x3c);p.writeUInt32LE(0x4550,64);p.writeUInt16LE(0x8664,68);p.writeUInt16LE(2,86);p.writeUInt16LE(0x20b,88);return p;}
function zip(files){
 const local=[],central=[];let offset=0;
 for(const [name,bytes] of files){
  const nameBytes=Buffer.from(name,'ascii'),c=crc(bytes),l=Buffer.alloc(30),d=Buffer.alloc(46);
  l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(33,12);l.writeUInt32LE(c,14);l.writeUInt32LE(bytes.length,18);l.writeUInt32LE(bytes.length,22);l.writeUInt16LE(nameBytes.length,26);
  d.writeUInt32LE(0x02014b50);d.writeUInt16LE(20,4);d.writeUInt16LE(20,6);d.writeUInt16LE(33,14);d.writeUInt32LE(c,16);d.writeUInt32LE(bytes.length,20);d.writeUInt32LE(bytes.length,24);d.writeUInt16LE(nameBytes.length,28);d.writeUInt32LE(0x20,38);d.writeUInt32LE(offset,42);
  local.push(l,nameBytes,bytes);central.push(d,nameBytes);offset+=l.length+nameBytes.length+bytes.length;
 }
 const dir=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...local,dir,end]);
}
function fixture(exe=syntheticPE(),alter=m=>m){
 const m=alter({schema:1,...request,protocol:'chatik-v10/1',entrypoint:'ChatikBridge.exe',models:[{model:'m5stickc-plus2',support:'supported',capabilities:['ptt-pcm','task-status','codex-quotas']},{model:'m5sticks3',support:'unverified',capabilities:[]}],files:[{name:'ChatikBridge.exe',bytes:exe.length,sha256:sha(exe)}]});
 const manifest=Buffer.from(JSON.stringify(m)),archive=zip([['manifest.json',manifest],['ChatikBridge.exe',exe]]),trustedRelease={...request,protocol:'chatik-v10/1',archiveSha256:sha(archive),archiveBytes:archive.length,manifestSha256:sha(manifest)};
 const input={request,archive,localAppDataRoot,profileId,consentId};
 return {manifest,exe,archive,trustedRelease,input,check:(extra={})=>verifyExactManagedArchive({...input,trustedRelease,...extra})};
}
function repin(f,archive){return {...f.trustedRelease,archiveSha256:sha(archive),archiveBytes:archive.length};}
function memoryAdapter(){
 const calls=[],claims=new Set();let target=null,staging=null,activeHandle=null,context=null;
 const check=h=>assert.equal(h,activeHandle);
 const adapter={
  begin(c){calls.push('begin');context=c;
   if(claims.has(c.consent.consentId))return {state:'refused',noMutation:true,reason:'consent-consumed'};
   if(target)return {state:'refused',noMutation:true,reason:'already-present'};
   claims.add(c.consent.consentId);staging=new Map();activeHandle=Object.freeze({opaque:'stage-handle'});
   return {state:'claimed',handle:activeHandle,scopeDigest:c.scopeDigest,targetFingerprint:c.scope.targetFingerprint,ownerOnly:true,noReparse:true,linkFree:true,sameVolume:true,targetAbsent:true,exclusive:true,journaled:true};
  },
  stageFile(h,{name,bytes,sha256}){check(h);calls.push('write:'+name);assert.ok(!staging.has(name));assert.equal(sha(bytes),sha256);staging.set(name,Buffer.from(bytes));return {state:'written',bytes:bytes.length,sha256,exclusive:true,flushed:true};},
  seal(h){check(h);calls.push('seal');assert.deepEqual([...staging.keys()],['manifest.json','ChatikBridge.exe']);return {state:'sealed',manifestSha256:sha(staging.get('manifest.json')),executableSha256:sha(staging.get('ChatikBridge.exe')),ownerOnly:true,noReparse:true,linkFree:true,exactFiles:true,flushed:true,journaled:true};},
  promote(h,proof){check(h);calls.push('promote');assert.equal(proof.scopeDigest,context.scopeDigest);assert.deepEqual(proof.consent,context.consent);assert.equal(target,null);target=staging;staging=null;return {state:'promoted',committed:true,journaled:true,consentRevalidated:true,targetFingerprint:context.scope.targetFingerprint,noOverwrite:true,flushed:true};},
  rollback(h){check(h);calls.push('rollback');assert.ok(staging);staging=null;return {state:'rolled-back',ownedStageOnly:true,journaled:true};},
  close(h){check(h);calls.push('close');}
 };
 return {adapter,calls,claims,stage:()=>staging,target:()=>target,setTarget:v=>{target=v;}};
}
const grant=({consentId,scopeDigest})=>({approved:true,consentId,scopeDigest,expiresAt:now+1000});
function provision(f,mem,opts={}){
 return createManagedDeviceProvisioner({trustedRelease:f.trustedRelease,adapter:mem.adapter,authorizeOwner:grant,now:()=>now,operationId:()=> 'operationA',...opts});
}
test('exact producer ZIP/manifest/executable pins and synthetic PE gate; no paths returned',()=>{
 const f=fixture(),v=f.check();assert.deepEqual(v,{ok:true,moduleId:'chatik-bridge',version:request.version,archiveSha256:f.trustedRelease.archiveSha256,executableSha256:sha(f.exe)});
 assert.equal(f.check({trustedRelease:null}).ok,false);const e=syntheticPE();e.writeUInt16LE(0x14c,68);assert.equal(fixture(e).check().ok,false);
 assert.equal(fixture(syntheticPE(),m=>({...m,files:[{...m.files[0],sha256:'0'.repeat(64)}]})).check().ok,false);
 assert.equal(fixture(syntheticPE(),m=>({...m,files:[...m.files,{name:'EXTRA.txt',bytes:1,sha256:sha(Buffer.from('x'))}]})).check().ok,false);
 assert.equal(fixture(syntheticPE(),m=>({...m,models:[{...m.models[0],capabilities:['ptt-pcm','task-status','inbox','codex-quotas']},m.models[1]]})).check().ok,false);
});
test('even re-pinned archives with structural alias, trailing, traversal, extra, compression, CRC or symlink tricks fail',()=>{
 const f=fixture();
 const variations=[
  b=>b.writeUInt16LE(8,8), // local compressed
  b=>b.writeUInt16LE(8,6), // data descriptor flag
  b=>b.writeUInt16LE(1,28), // local extra bytes
  b=>b.writeUInt32LE(0,14), // local CRC
  b=>b.writeUInt32LE(0xffffffff,18), // oversized local
  b=>b.write('..\\bad.jsonxx',30,'ascii'), // altered local name
  b=>b.writeUInt32LE(1,b.length-22+16), // wrong CD offset
  b=>b.writeUInt16LE(1,b.length-2), // comment length
  b=>b.writeUInt32LE(0xa1ff0000,b.readUInt32LE(b.length-6)+38), // central link attrs
  b=>b.writeUInt16LE(1,b.readUInt32LE(b.length-6)+30), // central extra
  b=>b.writeUInt32LE(1,b.readUInt32LE(b.length-6)+42), // wrong offset
  b=>{b[50]^=1;}, // manifest payload corruption
 ];
 for(const mutate of variations){const b=Buffer.from(f.archive);mutate(b);assert.equal(f.check({archive:b,trustedRelease:repin(f,b)}).ok,false);}
 for(const b of [Buffer.concat([f.archive,Buffer.from('x')]),zip([['manifest.json',f.manifest],['ChatikBridge.exe',f.exe],['extra.txt',Buffer.from('x')]]),zip([['manifest.json',f.manifest],['../evil.exe',f.exe]]),zip([['manifest.json',f.manifest],['manifest.json',f.exe]]),zip([['ChatikBridge.exe',f.exe],['manifest.json',f.manifest]])])assert.equal(f.check({archive:b,trustedRelease:repin(f,b)}).ok,false);
});
test('no default trusted release/native adapter, invalid scope or Dot/unsafe path never asks or writes',()=>{
 const f=fixture(),mem=memoryAdapter(),auth=[];const authFn=x=>{auth.push(x);return grant(x);};
 const nil=createManagedDeviceProvisioner({adapter:mem.adapter,authorizeOwner:authFn});assert.equal(nil.stage(f.input).reason,'no-trusted-release');
 const p=provision(f,mem,{authorizeOwner:authFn});
 for(const extra of [{localAppDataRoot:'C:\\Dot Bridge\\AppData\\Local'},{localAppDataRoot:'C:\\Users\\Synthetic\\..\\AppData\\Local'},{request:{...request,moduleId:'dot-bridge'}},{request:{...request,version:'0.2.0'}},{archive:Buffer.from('fake')},{profileId:'../../peer'},{consentId:''}])assert.equal(p.stage({...f.input,...extra}).status,'blocked');
 assert.deepEqual(auth,[]);assert.deepEqual(mem.calls,[]);
 assert.equal(provision(f,mem,{adapter:null}).stage(f.input).reason,'no-reviewed-native-adapter');
});
test('explicit scoped owner grant rechecked, only exact pinned files atomically staged inactive',()=>{
 const f=fixture(),mem=memoryAdapter(),auth=[];
 const p=provision(f,mem,{authorizeOwner:c=>{auth.push(c);return grant(c);}});
 const r=p.stage(f.input);assert.deepEqual(r,{status:'staged',reason:'pinned-package-committed-inactive',moduleId:'chatik-bridge',version:request.version,activation:'not-attempted'});
 assert.deepEqual(auth.map(x=>x.phase),['prepare','before-promote']);assert.equal(auth[0].scope.profileId,profileId);assert.equal(auth[0].scope.archiveSha256,f.trustedRelease.archiveSha256);assert.equal(auth[0].scopeDigest,auth[1].scopeDigest);
 assert.deepEqual(mem.calls,['begin','write:manifest.json','write:ChatikBridge.exe','seal','promote','close']);assert.equal(mem.stage(),null);assert.deepEqual(mem.target().get('manifest.json'),f.manifest);assert.deepEqual(mem.target().get('ChatikBridge.exe'),f.exe);
 assert.ok(!JSON.stringify(r).includes('Synthetic'));assert.ok(!JSON.stringify(r).includes(consentId));
});
test('owner denial, replay, expired grant, wrong scope/consent and arbitrary booleans fail closed',()=>{
 const f=fixture();
 for(const auth of [()=>false,()=>true,()=>({approved:true}),c=>({...grant(c),consentId:'not-owner'}),c=>({...grant(c),scopeDigest:'foreign'}),c=>({...grant(c),expiresAt:now}),c=>({...grant(c),expiresAt:now+3600000})]){
  const mem=memoryAdapter(),r=provision(f,mem,{authorizeOwner:auth}).stage(f.input);assert.equal(r.status,'blocked');assert.deepEqual(mem.calls,[]);
 }
 const mem=memoryAdapter();assert.equal(provision(f,mem).stage(f.input).status,'staged');
 const previous=mem.target();assert.equal(provision(f,mem).stage(f.input).reason,'consent-consumed');assert.equal(mem.target(),previous);assert.equal(mem.calls.filter(c=>c==='promote').length,1);
});
test('existing target, foreign ACL, links, wrong scope and unverified begin never write or rollback unknown handle',()=>{
 const f=fixture();const mem=memoryAdapter(),prior=new Map([['sentinel',Buffer.from('existing')]]);mem.setTarget(prior);
 assert.equal(provision(f,mem).stage(f.input).reason,'already-present');assert.equal(mem.target(),prior);assert.deepEqual(mem.calls,['begin']);
 for(const extra of [{ownerOnly:false},{noReparse:false},{linkFree:false},{sameVolume:false},{targetAbsent:false},{exclusive:false},{journaled:false},{scopeDigest:'foreign'},{targetFingerprint:'foreign'}]){
  const m=memoryAdapter(),begin=m.adapter.begin;m.adapter.begin=c=>({...begin(c),...extra});
  assert.equal(provision(f,m).stage(f.input).status,'unknown');assert.deepEqual(m.calls,['begin']);
 }
 const m=memoryAdapter();m.adapter.begin=()=>{throw Error('private root');};assert.equal(provision(f,m).stage(f.input).reason,'begin-unconfirmed');assert.deepEqual(m.calls,[]);
});
test('revoked or replaced approval before atomic rename removes only staging and closes verified handle',()=>{
 const f=fixture();
 for(const revoke of [()=>null,c=>({...grant(c),expiresAt:now+2000})]){
  const mem=memoryAdapter(),p=provision(f,mem,{authorizeOwner:c=>c.phase==='prepare'?grant(c):revoke(c)});
  const r=p.stage(f.input);assert.equal(r.status,'rolled-back');assert.equal(mem.target(),null);assert.equal(mem.stage(),null);assert.deepEqual(mem.calls,['begin','write:manifest.json','write:ChatikBridge.exe','seal','rollback','close']);
 }
});
test('write/seal failure rolls back verified owned stage; no final target overwritten',()=>{
 const f=fixture();for(const kind of ['write','seal','throw']){
  const m=memoryAdapter(),write=m.adapter.stageFile,seal=m.adapter.seal;
  if(kind==='write')m.adapter.stageFile=(h,x)=>({...write(h,x),sha256:'wrong'});
  if(kind==='seal')m.adapter.seal=h=>({...seal(h),exactFiles:false});
  if(kind==='throw')m.adapter.stageFile=()=>{throw Error('private');};
  assert.equal(provision(f,m).stage(f.input).status,'rolled-back');assert.equal(m.target(),null);assert.equal(m.stage(),null);assert.ok(!m.calls.includes('promote'));assert.equal(m.calls.at(-1),'close');
 }
 const m=memoryAdapter();m.adapter.stageFile=()=>{throw Error('failed');};m.adapter.rollback=()=>{throw Error('private');};assert.equal(provision(f,m).stage(f.input).reason,'rollback-unconfirmed');assert.ok(!m.calls.includes('promote'));assert.equal(m.calls.at(-1),'close');
});
test('verified not-promoted rolls back, ambiguous after possible promotion never deletes or retries',()=>{
 const f=fixture();const a=memoryAdapter();a.adapter.promote=()=>({state:'not-promoted',targetUnchanged:true,ownedStageOnly:true,journaled:true});assert.equal(provision(f,a).stage(f.input).status,'rolled-back');assert.equal(a.target(),null);assert.equal(a.stage(),null);
 for(const uncertain of [r=>{throw Error('response lost');},r=>({...r,targetFingerprint:'wrong'}),r=>({...r,consentRevalidated:false}),r=>({state:'promoted',committed:true})]){
  const m=memoryAdapter(),actual=m.adapter.promote;m.adapter.promote=(h,p)=>uncertain(actual(h,p));const p=provision(f,m),r=p.stage(f.input);assert.equal(r.reason,'promotion-unconfirmed');assert.ok(m.target());assert.ok(!m.calls.includes('rollback'));assert.equal(m.calls.at(-1),'close');
  assert.equal(p.stage(f.input).reason,'consent-consumed');assert.equal(m.calls.filter(c=>c==='promote').length,1);
 }
});
