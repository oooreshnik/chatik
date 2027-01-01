// Synthetic-only; no real release catalog, app-data, device or Dot Bridge access.
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path').win32;
const {createHash}=require('node:crypto');
const {planManagedDeviceModule,verifyManagedDeviceModuleBundle,inspectManagedDeviceModule}=require('../main/device-module-29');
const sha=b=>createHash('sha256').update(b).digest('hex');
const base='C:\\Users\\Synthetic\\AppData\\Local',profileId='primary',now=1700000000000;
const request={moduleId:'chatik-bridge',version:'0.1.0-candidate',platform:'win32-x64'};
const binary=Buffer.from('synthetic executable bytes'),archive=Buffer.from('synthetic package archive'),license=Buffer.from('synthetic license');
const file=(name,b)=>({name,bytes:b.length,sha256:sha(b)});
const modelManifest=()=>({schema:1,...request,protocol:'chatik-v10/1',entrypoint:'ChatikBridge.exe',models:[{model:'m5stickc-plus2',support:'supported',capabilities:['ptt-pcm','task-status','codex-quotas']},{model:'m5sticks3',support:'unverified',capabilities:[]}],files:[file('ChatikBridge.exe',binary),file('LICENSE.txt',license)]});
function fixture(manifest=modelManifest()){
 const manifestBytes=Buffer.from(JSON.stringify(manifest)),release={...request,protocol:'chatik-v10/1',manifestSha256:sha(manifestBytes),archiveBytes:archive.length,archiveSha256:sha(archive)};
 const input={request,localAppDataRoot:base,release,profileId,now},plan=planManagedDeviceModule(input),target=plan.target;
 assert.equal(plan.ok,true);
 const map=new Map(),calls=[];let id=0;
 const add=(p,o)=>map.set(p,{realPath:p,identity:''+(++id),...o});
 const d=(p)=>add(p,{kind:'directory'}),f=(name,b)=>add(path.join(target,name),{kind:'file',bytes:b.length,buffer:b});
 const dirSegments=target.slice(3).split('\\');let current=target.slice(0,3);d(current);
 for(const name of dirSegments){current=path.join(current,name);d(current);}
 f('manifest.json',manifestBytes);f('ChatikBridge.exe',binary);f('LICENSE.txt',license);
 const fsAdapter={
  inspectPath(p){calls.push(['inspect',p]);const o=map.get(p);return o?{kind:o.kind,realPath:o.realPath,identity:o.identity,bytes:o.bytes}:{kind:'missing'};},
  readValidatedFile(p,opts){calls.push(['read',p]);const o=map.get(p);assert.equal(o.kind,'file');assert.equal(o.identity,opts.expectedIdentity);assert.ok(o.buffer.length<=opts.maxBytes);return o.buffer;},
  listValidatedDirectory(p,opts){calls.push(['list',p]);assert.equal(map.get(p).kind,'directory');assert.equal(map.get(p).identity,opts.expectedIdentity);const names=[...map.keys()].filter(k=>path.dirname(k)===p).map(k=>path.basename(k));assert.ok(names.length<=opts.maxEntries);return names;}
 };
 return {input:{...input,fsAdapter},plan,target,release,manifestBytes,map,calls,fsAdapter,add,d,f,status:(extra={})=>inspectManagedDeviceModule({...input,fsAdapter,...extra})};
}
const bad=s=>{assert.equal(s.status,'unknown');assert.equal(s.dto,null);};
test('no pinned production release, untrusted requests or adapter never inspect live paths',()=>{
 const f=fixture();
 bad(inspectManagedDeviceModule({...f.input,release:undefined}));assert.deepEqual(f.calls,[]);
 assert.equal(planManagedDeviceModule({request,localAppDataRoot:base}).reason,'no-trusted-release');
 for(const extra of [{request:{...request,moduleId:'dot-bridge'}},{request:{...request,version:'0.2.0'}},{request:{...request,platform:'linux-x64'}},{request:{...request,target:base}},{release:{...f.release,protocol:'M5MIC/1'}},{release:{...f.release,archiveSha256:'fake'}},{release:{...f.release,archiveBytes:2**40}},{release:{...f.release,url:'https://example.test/'}},{fsAdapter:undefined},{profileId:'../../peer'},{now:NaN}])bad(f.status(extra));
 assert.deepEqual(f.calls,[]);
});
test('plan exact fixed namespace and active release, rejects unsafe roots before fs calls',()=>{
 const f=fixture();assert.equal(f.target,path.join(base,'ChatikDeviceBridge-V10','packages','chatik-bridge',request.version));
 assert.equal(f.plan.archiveSha256,sha(archive));assert.equal(f.plan.manifestSha256,sha(f.manifestBytes));
 for(const x of ['relative','C:relative','C:\\Users\\Synthetic\\AppData\\Local\\Dot','C:\\Dot Bridge\\AppData\\Local','C:\\Users\\Synthetic\\..\\AppData\\Local','C:\\Users\\Synthetic.\\AppData\\Local','C:\\Users\\NUL\\AppData\\Local','C:\\Users\\User:stream\\AppData\\Local','C:/Users/Synthetic/AppData/Local','\\\\server\\share\\AppData\\Local','\\\\?\\C:\\Users\\Synthetic\\AppData\\Local','C:\\Users\\Synthetic\\AppData\\Roaming'])bad(f.status({localAppDataRoot:x}));
 assert.deepEqual(f.calls,[]);
});
test('pure archive and manifest pins; wrong digest/size/alternate release rejected',()=>{
 const f=fixture(),input={request,release:f.release,archive,manifestBytes:f.manifestBytes};
 assert.equal(verifyManagedDeviceModuleBundle(input).ok,true);
 for(const v of [{archive:Buffer.from('corrupted package')},{archive:'text'},{manifestBytes:Buffer.concat([f.manifestBytes,Buffer.from(' ')])},{request:{...request,version:'0.0.1'}},{release:undefined}])assert.equal(verifyManagedDeviceModuleBundle({...input,...v}).ok,false);
});
test('verified exact package tree yields only a bounded installation DTO, no model connection',async()=>{
 const f=fixture(),s=f.status();assert.equal(s.status,'installed');
 assert.deepEqual(s.dto,{version:1,source:'chatik-main-devices',profileId,observedAt:now,module:{managed:true,installed:true},devices:[]});
 assert.ok(!JSON.stringify(s).includes('Synthetic'));assert.ok(!JSON.stringify(s).includes(sha(archive)));
 const {buildDevicesView}=await import('../renderer/devices-settings.mjs');
 const v=buildDevicesView({profileId,now,observation:s.dto,trustedMain:true});
 assert.equal(v.module.state,'installed');assert.ok(v.devices.every(x=>x.connection==='unknown'&&x.compatibility==='unverified'));
 assert.ok(f.calls.filter(c=>c[0]!=='inspect').every(c=>c[1]===f.target||path.dirname(c[1])===f.target));
});
test('absent managed namespace/selected version means absent; missing app root or damaged install means unknown',()=>{
 const a=fixture();a.map.delete(path.join(base,'ChatikDeviceBridge-V10'));assert.equal(a.status().status,'not-installed');assert.equal(a.status().dto.module.installed,false);
 const b=fixture();b.map.delete(b.target);assert.equal(b.status().status,'not-installed');assert.ok(b.calls.every(c=>c[0]==='inspect'));
 const c=fixture();c.map.delete(base);bad(c.status());
 const d=fixture();d.map.delete(path.join(d.target,'manifest.json'));bad(d.status());
});
test('manifest/protocol/model/capabilities/flat paths pinned and allowlisted; even repinned malformed manifest fails',()=>{
 const invalid=[
  m=>({...m,moduleId:'dot-bridge'}),m=>({...m,version:'0.2.0'}),m=>({...m,protocol:'M5MIC/1'}),m=>({...m,platform:'linux-x64'}),m=>({...m,entrypoint:'evil.exe'}),
  m=>({...m,models:[m.models[0],{...m.models[1],support:'supported'}]}),m=>({...m,models:[{...m.models[0],capabilities:['ptt-pcm','remote-exec']},m.models[1]]}),
  m=>({...m,models:[{...m.models[0],capabilities:['ptt-pcm','task-status','inbox','codex-quotas']},m.models[1]]}),m=>({...m,models:[{...m.models[0],capabilities:['ptt-pcm','task-status']},m.models[1]]}),m=>({...m,models:[m.models[1],m.models[0]]}),m=>({...m,models:[{...m.models[0],token:'secret'},m.models[1]]}),m=>({...m,files:[...m.files,file('..\\Dot',binary)]}),
  m=>({...m,files:[...m.files,file('foo/bar.txt',binary)]}),m=>({...m,files:[...m.files,file('file.txt:ads',binary)]}),m=>({...m,files:[...m.files,file('NUL.txt',binary)]}),
  m=>({...m,files:[...m.files,file('LICENSE.TXT',binary)]}),m=>({...m,files:[...m.files,file('manifest.json',binary)]}),m=>({...m,files:[...m.files,{...m.files[0],name:'fake.dll',symlink:'C:\\Dot'}]}),
  m=>({...m,files:[{...m.files[0],bytes:2**40}]}),m=>({...m,files:[{...m.files[0],sha256:'bad'}]}),m=>({...m,files:[m.files[1]]}),m=>({...m,script:'do something'})
 ];
 for(const edit of invalid){const f=fixture(edit(modelManifest()));bad(f.status());assert.equal(verifyManagedDeviceModuleBundle({request,release:f.release,archive,manifestBytes:f.manifestBytes}).ok,false);assert.equal(f.calls.filter(c=>c[0]==='read').length,1);}
});
test('canonical manifest rejects duplicate keys or noncanonical JSON even with a matching pin',()=>{
 for(const prefix of ['{\"schema\":2,','{ ']){
  const f=fixture(),m=Buffer.from(prefix+f.manifestBytes.toString('utf8').slice(1)),release={...f.release,manifestSha256:sha(m)};
  f.f('manifest.json',m);bad(f.status({release}));
  assert.equal(verifyManagedDeviceModuleBundle({request,release,archive,manifestBytes:m}).ok,false);
 }
});
test('manifest/file tamper, missing/extra unknown package files, oversized size and errors are unknown',()=>{
 for(const tamper of [
  f=>f.f('manifest.json',Buffer.concat([f.manifestBytes,Buffer.from(' ')])),f=>f.f('ChatikBridge.exe',Buffer.alloc(binary.length,65)),f=>f.f('unexpected.dll',binary),f=>f.map.delete(path.join(f.target,'LICENSE.txt')),
  f=>f.map.get(path.join(f.target,'manifest.json')).bytes=2**40,f=>f.fsAdapter.readValidatedFile=()=>{throw Error('private C:\\secret');},f=>f.fsAdapter.listValidatedDirectory=()=>['manifest.json','ChatikBridge.exe','ChatikBridge.exe']
 ]){const f=fixture();tamper(f);bad(f.status());assert.ok(!JSON.stringify(f.status()).includes('secret'));}
});
test('unsafe root/file aliases, junctions and changed identities fail closed before any unsafe reads',()=>{
 const cases=[
  [f=>base,'link'],[f=>path.join(base,'ChatikDeviceBridge-V10'),'link'],[f=>f.target,'link'],[f=>path.join(f.target,'manifest.json'),'link'],[f=>path.join(f.target,'ChatikBridge.exe'),'link'],[f=>path.join(f.target,'LICENSE.txt'),'other']
 ];
 for(const [get,type] of cases){const f=fixture(),p=get(f);f.map.get(p).kind=type;bad(f.status());assert.ok(!f.calls.some(c=>c[0]==='read'&&c[1]===p));}
 const f=fixture();f.map.get(f.target).realPath='C:\\Dot Bridge';bad(f.status());assert.equal(f.calls.filter(c=>c[0]==='read').length,0);
 const g=fixture(),orig=g.fsAdapter.readValidatedFile;g.fsAdapter.readValidatedFile=(p,o)=>{const b=orig(p,o);g.map.get(p).identity='changed';return b;};bad(g.status());
 const h=fixture();h.fsAdapter.readValidatedFile=()=>Buffer.alloc(1);bad(h.status());
});
