'use strict'
// All identities, provider replies, media bytes and profile homes are synthetic.
// No network, external binaries, live app settings or actual provider credentials.
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {registry}=require('../main/working-profiles')
const {createProfileOnboarding}=require('../main/new-profile-onboarding')
const {SLOT}=require('../main/pro-onboarding')
const runtime=require('../main/codex-runtime'),{inventory,createDownloadCenter}=require('../main/download-center')
const {createMediaPreview}=require('../main/media-preview')
const {createScheduler,snapshotOf}=require('../main/scheduled')
const entitled=()=>true
const IDENTITY={version:1,mascot:'orbit',accent:'mint',theme:'dark'}
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const put=(p,value,mode=0o600)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,value,{mode});return p}
const auth=p=>path.join(p,'codex-home','auth.json')
function tmp(t){const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-qa26-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:3}));return root}
function diskSnapshot(root){const rows={};const visit=d=>{for(const ent of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,ent.name);assert(!ent.isSymbolicLink());if(ent.isDirectory())visit(p);else rows[path.relative(root,p)]=sha(fs.readFileSync(p))}};visit(root);return rows}

test('2.5 -> reopened registry: occupied secondary slot preserves both histories, credential homes and exact binding',async t=>{
 const root=path.join(tmp(t),'Чатик Preview 2.5');fs.mkdirSync(root)
 const primary={ok:true,license:{plan:'pro',expires_at:'2032-01-01'},proxy:{type:'http',host:'primary.invalid',port:1234,login:'only-fixture',password:'only-fixture'}}
 const upstream=require('./fixture-routes-22.cjs')(primary,'DE'),requests=[];let settings={selectedProfile:'primary'},writes=0,probes=0
 const build=(reg,regionAdvisory=false)=>createProfileOnboarding({session:()=>primary,authorized:entitled,regionAdvisory,
  create:a=>reg.handle('create',a,'primary',entitled),canCreate:id=>!reg.list('primary').some(p=>p.id===id),
  load:()=>settings,save:s=>{settings=s;writes++},inspectEnvironment:()=>({version:1,providers:[]}),
  routeRequest:async cmd=>{requests.push(cmd);return upstream.routeRequest(cmd)},verify:async p=>{probes++;return upstream.verify(p)}})
 const r25=registry(root),wizard=build(r25),start=await wizard.handle('create:start'),d=await wizard.handle('create:routes',start)
 assert.equal(d.assigned.length,1)
 const a={draftId:d.draftId,slotId:SLOT},proof=await wizard.handle('create:verify',a);assert.equal(proof.ok,true)
 const out=await wizard.handle('create:complete',{...a,proofId:proof.proofId,name:'Fixture Second',identity:IDENTITY,provider:'codex',confirmed:true})
 assert.equal(out.ok,true);assert.equal(settings.pendingProfileRoute,undefined)
 const id=out.profile.id,second=r25.profileDir(id),pin=structuredClone(r25.get(id).routeBinding)
 assert.equal(pin.id,requests.find(x=>x.action==='bind').routeId)
 put(path.join(root,'workspace-v1.bin'),'fixture-primary-history');put(auth(root),'fixture-primary-only')
 put(path.join(second,'workspace-v1.bin'),'fixture-second-history');put(auth(second),'fixture-second-only')
 const before=diskSnapshot(root),priorSettings=structuredClone(settings),priorWrites=writes,priorProbes=probes,priorRequests=requests.length
 // Simulate 2.6 re-opening the *same* data root, not automatic profile copy or new ID.
 const r26=registry(root),again=build(r26,true);assert.equal(r26.profileDir(id),second)
 const start2=await again.handle('create:start'),denied=await again.handle('create:routes',start2)
 assert.equal(denied.assigned.length,0);assert.match(denied.routeError,/закреплён|занят/)
 await assert.rejects(again.handle('create:verify',{draftId:denied.draftId,slotId:SLOT}))
 await again.handle('create:cancel',{draftId:denied.draftId})
 assert.deepEqual(requests.slice(priorRequests).map(x=>x.action),['offer'])
 assert.equal(probes,priorProbes);assert.equal(writes,priorWrites)
 assert.equal(r26.list('primary').length,2);assert.deepEqual(r26.get(id).routeBinding,pin)
 assert.deepEqual(settings,priorSettings);assert.deepEqual(diskSnapshot(root),before)
 assert(!JSON.stringify(r26.list('primary')).includes('only-fixture'))
})

test('known Windows AppData lineage detects pinned 2.4 and stable sibling CLI without scanning lookalike folders',t=>{
 const appData=tmp(t),root=path.join(appData,'Чатик Preview 2.5'),stable=path.join(appData,'nestdesk-desktop'),old=path.join(appData,'Чатик Preview 2.4'),fake=path.join(appData,'Чатик Preview 2.5-copy')
 fs.mkdirSync(root)
 const r=registry(root),id=r.handle('create',{name:'Secondary'},'primary',entitled).id,secondary=r.profileDir(id)
 const packageBin=base=>path.join(base,runtime.managedName,runtime.vendor,'bin','codex.exe')
 const good=put(packageBin(old),'never execute this test stub',0o700),stableBin=put(packageBin(stable),'fixture',0o700),bad=put(packageBin(fake),'fixture',0o700)
 for(const base of [root,secondary]){
  const rows=runtime.candidates({base,root,appData,platform:'win32',arch:'x64',env:{Path:''}})
  const bins=rows.map(x=>x.bin)
  assert(bins.includes(good),'current-preview must find exact 2.4 sibling package')
  assert(bins.includes(stableBin),'current-preview must find exact stable sibling package')
  assert(!bins.includes(bad),'unknown lookalike AppData root not eligible')
  assert.equal(rows.find(x=>x.bin===good).managed,true)
  assert(!fs.existsSync(auth(base)),'passive discovery cannot create credentials')
 }
 assert.throws(()=>runtime.candidates({base:fake,root,appData,platform:'win32',arch:'x64',env:{Path:''}}),{code:'home'})
 const unknown=runtime.candidates({base:fake,root:fake,appData,platform:'win32',arch:'x64',env:{Path:''}})
 assert(!unknown.some(x=>x.bin===stableBin||x.bin===good),'unrecognized root cannot use other profile packages')
})

test('shared executable probe still verifies per use and preserves separate auth homes; no external execution',async t=>{
 const appData=tmp(t),root=path.join(appData,'Чатик Preview 2.5'),old=path.join(appData,'Чатик Preview 2.4');fs.mkdirSync(root)
 const r=registry(root),id=r.handle('create',{name:'Secondary'},'primary',entitled).id,second=r.profileDir(id)
 const bin=put(path.join(old,runtime.managedName,runtime.vendor,'bin','codex.exe'),'mock binary never executes',0o700)
 put(auth(root),'fixture-primary');put(auth(second),'fixture-secondary')
 const before=diskSnapshot(appData),verification=[],calls=[]
 // Only test seam replaces binary hash check. Existing real provenance tests
 // cover rejection of corrupted/hardlinked executable; this test is not a native runtime proof.
 t.mock.method(runtime,'verifyManaged',async target=>{verification.push(target);return []})
 const row={bin,source:'shared',managed:true},env={CODEX_HOME:'foreign',OPENAI_API_KEY:'synthetic-secret',CHATGPT_TOKEN:'synthetic-private',HTTPS_PROXY:'http://127.0.0.1:1'}
 const run=async(exe,args,opts)=>{assert.equal(exe,bin);assert.equal(opts.shell,false);assert.equal(opts.env.CODEX_HOME,path.join(opts.cwd,'codex-home'));assert.equal(opts.env.OPENAI_API_KEY,undefined);calls.push({cwd:opts.cwd,args});return {stdout:args[0]==='--version'?'codex-cli '+runtime.version:'--listen stdio://'}}
 for(const base of [root,second]){
  const result=await runtime.probe(row,base,env,{execute:run})
  assert.equal(result.bin,bin);assert.equal(result.env.CODEX_HOME,path.join(base,'codex-home'));assert.equal(result.version,runtime.version)
 }
 assert.deepEqual(verification,[bin,bin]);assert.equal(calls.length,4)
 assert.equal(sha(fs.readFileSync(auth(root))),sha('fixture-primary'));assert.equal(sha(fs.readFileSync(auth(second))),sha('fixture-secondary'))
 assert.deepEqual(diskSnapshot(appData),before)
})

test('real pinned-layout verifier rejects incomplete and hardlinked sibling package before any probe or auth home',async t=>{
 const appData=tmp(t),root=path.join(appData,'Чатик Preview 2.5'),old=path.join(appData,'Чатик Preview 2.4');fs.mkdirSync(root)
 const r=registry(root),id=r.handle('create',{name:'Secondary'},'primary',entitled).id,second=r.profileDir(id)
 const bin=put(path.join(old,runtime.managedName,runtime.vendor,'bin','codex.exe'),'tampered fixture',0o700)
 let calls=0;const execute=async()=>{calls++;assert.fail('unverified binary was about to execute')}
 const row={bin,source:'shared',managed:true}
 for(const base of [root,second])await assert.rejects(runtime.probe(row,base,{}, {execute}),{code:'damaged'})
 fs.linkSync(bin,path.join(old,'hardlink.exe'))
 await assert.rejects(runtime.probe(row,second,{}, {execute}),{code:'unsafe'})
 assert.equal(calls,0);assert(!fs.existsSync(path.dirname(auth(root))));assert(!fs.existsSync(path.dirname(auth(second))))
})

test('passive Download Center reuses already-detected shared package without queuing reinstall or touching profile state',async t=>{
 const appData=tmp(t),root=path.join(appData,'Чатик Preview 2.5'),old=path.join(appData,'Чатик Preview 2.4');fs.mkdirSync(root)
 const r=registry(root),id=r.handle('create',{name:'Secondary'},'primary',entitled).id,second=r.profileDir(id)
 put(path.join(old,runtime.managedName,runtime.vendor,'bin','codex.exe'),'fixture',0o700)
 const saved=process.env.APPDATA;process.env.APPDATA=appData;t.after(()=>{if(saved===undefined)delete process.env.APPDATA;else process.env.APPDATA=saved})
 const before=diskSnapshot(appData);let downloads=0,confirms=0
 for(const base of [root,second]){
  const inspect=()=>inventory({base,root,env:{Path:''},home:appData,platform:'win32',arch:'x64',dirs:()=>[]})
  const detected=inspect().find(x=>x.id==='codex');assert.equal(detected.status,'detected')
  assert.match(detected.note,/не подтверждены/,'file presence is not provenance or auth verification')
  const dc=createDownloadCenter({inspect,eligible:entitled,disk:()=>5*1024**3,confirm:async()=>{confirms++;return true},installCodex:async()=>{downloads++}})
  const p=await dc.handle('download-center:prepare',{ids:['codex']});assert.equal(p.reserve,0);assert.deepEqual(p.install,[])
  await assert.rejects(dc.handle('download-center:start',{planId:p.planId}),/Plan unavailable/)
 }
 assert.equal(downloads,0);assert.equal(confirms,0);assert.deepEqual(diskSnapshot(appData),before)
})

test('two profile preview instances: identical relative media names stay separate, revoke and navigation/drafts remain local',async t=>{
 const home=tmp(t),roots=[path.join(home,'primary'),path.join(home,'secondary')],html='<html><body><video src="clip.webm"></video></body></html>'
 const file=(root,value)=>{const bytes=Buffer.alloc(4096,value);bytes.writeUInt32BE(0x1a45dfa3);put(path.join(root,'index.html'),html);put(path.join(root,'clip.webm'),bytes);return bytes}
 const bodies=[file(roots[0],17),file(roots[1],42)],views=roots.map(root=>{const m=createMediaPreview(),site=m.site,p=site.open(root,'index.html',html,()=>true);return {m,site,p}})
 t.after(()=>views.forEach(x=>x.m.revoke()))
 const get=(v,start,end)=>v.site.handle(new Request(new URL('clip.webm',v.p.url),{headers:{range:`bytes=${start}-${end}`}}))
 const both=await Promise.all(views.map(v=>get(v,100,199)))
 for(let i=0;i<2;i++){assert.equal(both[i].status,206);assert.deepEqual(Buffer.from(await both[i].arrayBuffer()),bodies[i].subarray(100,200))}
 assert.equal((await views[0].site.handle(new Request(new URL('clip.webm',views[1].p.url)))).status,404)
 const {localPreviewHistory}=await import('../renderer/preview-navigation.mjs'),{chatActivity}=await import('../renderer/chat-activity.mjs')
 const history=[localPreviewHistory(),localPreviewHistory()],activity=[chatActivity(),chatActivity()]
 for(let i=0;i<2;i++){history[i].record('index.html');history[i].record('clip.webm');activity[i].remember(roots[i],'same-chat-id',{text:'draft-'+i,files:[]})}
 history[0].commit(history[0].peek(-1));assert.equal(history[0].current(),'index.html');assert.equal(history[1].current(),'clip.webm')
 views[0].m.revoke();activity[0].clear();assert.equal((await get(views[0],0,15)).status,404)
 const b=await get(views[1],0,15);assert.equal(b.status,206);assert.deepEqual(Buffer.from(await b.arrayBuffer()),bodies[1].subarray(0,16))
 assert.equal(activity[1].restore(roots[1],'same-chat-id').text,'draft-1')
})

test('parallel profiles schedule same job id; crash recovery marks only claimed job uncertain and never redelivers',async()=>{
 let now=Date.UTC(2026,0,1),release,signalStarted;const started=new Promise(resolve=>signalStarted=resolve),delivered=[],stores={a:[],b:[]}
 const draft={root:'/project',projectId:'same-project',chatId:'same-chat',agent:'codex',model:'fixture',effort:'high',access:'write',prompt:'fixture',consent:true,trigger:'timer',dueAt:now+60000}
 const make=profile=>createScheduler({profile,now:()=>now,id:()=> 'same-job',read:()=>stores[profile],write:v=>{stores[profile]=structuredClone(v)},emit:()=>{},eligible:()=>({ok:true,stamp:'valid'}),
  snapshot:async()=>snapshotOf({type:'chatgpt',email:profile+'@example.invalid'},[{kind:'primary',durationMins:300,percent:10,until:now+5*3600000},{kind:'secondary',durationMins:10080,percent:10,until:now+7*86400000}],now),
  deliver:async r=>{delivered.push(profile+':'+r.chatId);if(profile==='a'){signalStarted();await new Promise(resolve=>release=resolve)}return {id:r.chatId,messages:[{role:'assistant',text:'fixture result'}]}}})
 const a=make('a'),b=make('b');await a.handle('scheduled:create',draft);await b.handle('scheduled:create',draft);now+=60000
 const inflight=a.tick();await started;await b.tick()
 assert.deepEqual(delivered,['a:same-chat','b:same-chat']);assert.equal(a.list()[0].status,'starting');assert.equal(b.list()[0].status,'completed')
 const restartedA=make('a'),restartedB=make('b');restartedA.recover();restartedB.recover()
 assert.equal(restartedA.list()[0].status,'uncertain');assert.equal(restartedB.list()[0].status,'completed')
 await Promise.all([restartedA.tick(),restartedB.tick()]);assert.equal(delivered.length,2)
 release();await inflight;await Promise.all([restartedA.tick(),restartedB.tick()]);assert.equal(delivered.length,2)
})
