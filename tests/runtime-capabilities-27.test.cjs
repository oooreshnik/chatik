'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {EventEmitter}=require('node:events'),{PassThrough,Writable}=require('node:stream')
const cap=require('../main/runtime-capabilities'),cli=require('../main/codex'),runtime=require('../main/codex-runtime')
const ROOT=path.resolve('fixture-project'),HOME=path.resolve('fixture-home')
const THREAD='018f0000-1111-7222-8333-000000000001',MODEL='fixture-model'
const account={account:{type:'chatgpt',email:'private-fixture@example.invalid',workspaceName:'private-workspace',planType:'plus'},userId:'private-id'}
const model={model:MODEL,hidden:false,isDefault:true,displayName:'fixture private catalog name',supportedReasoningEfforts:[{reasoningEffort:'high'},{reasoningEffort:'persistent'}]}
const feature={name:'goals',enabled:true,stage:'stable'}
const defaults={
 'initialize':{codexHome:HOME,userAgent:'fixture'},
 'account/read':account,
 'config/read':{config:{model_provider:'openai',model:MODEL,private:'never-return-config'}},
 'model/list':{data:[model],nextCursor:null},
 'experimentalFeature/list':{data:[feature],nextCursor:null},
 'thread/read':{thread:{id:THREAD,modelProvider:'openai',model:MODEL,ephemeral:false,cwd:ROOT,preview:'private-thread'}},
 'thread/goal/get':{goal:{threadId:THREAD,status:'active',objective:'private-goal'}}
}
function response(method,p,override,n){const o=override[method];return typeof o==='function'?o(p,n):o===undefined?defaults[method]:o}
const equal=(a,b)=>a===b
async function inspect(overrides={},args={}){
 const calls=[]
 const value=await cap.inspect({root:ROOT,threadId:THREAD,selectedModel:MODEL,runtimeVersion:'0.180.0',samePath:equal,now:()=>12345,
  request:async(method,params)=>{calls.push([method,params]);return response(method,params,overrides,calls.filter(x=>x[0]===method).length)},...args})
 return {value,calls}
}
const states=x=>[x.goal.state,x.persistence.state]
test('successful scoped runtime reads discover native capability but not a native execution grant',async()=>{
 const {value,calls}=await inspect()
 assert.deepEqual(states(value),['observed','observed'])
 assert.equal(value.accountVerified,true);assert.equal(value.model,MODEL)
 assert.equal(value.expiresAt-value.checkedAt,cap.TTL)
 assert.equal(value.goal.execution,'local-checklist');assert.equal(value.persistence.execution,'manual-confirmed-recovery')
 assert.deepEqual(calls.map(x=>x[0]),['account/read','config/read','model/list','experimentalFeature/list','thread/read','thread/goal/get','account/read'])
 assert.deepEqual(calls[2][1],{modelProvider:'openai',includeHidden:false,limit:100})
 assert.deepEqual(calls[4][1],{threadId:THREAD,includeTurns:false})
 assert(calls.filter(x=>x[0]==='account/read').every(x=>x[1].refreshToken===false))
 for(const secret of ['private','fixture-project',THREAD,'accountIdentity'])assert(!JSON.stringify(value).includes(secret))
})
test('model name, display label and default effort never imply persistent support',async()=>{
 const name='gpt-6.3-persistent-goal-best'
 const {value}=await inspect({'model/list':{data:[{...model,model:name,displayName:name,defaultReasoningEffort:'persistent',supportedReasoningEfforts:[{reasoningEffort:'high'}]}]}},{selectedModel:name,threadId:null})
 assert.deepEqual(states(value),['requires-thread','not-advertised'])
 assert.equal(value.model,name)
})
test('actual explicit provider default requires exactly one visible catalog row',async()=>{
 const {value}=await inspect({'config/read':{config:{model_provider:null,model:null}}},{selectedModel:'',threadId:null})
 assert.equal(value.model,MODEL);assert.equal(value.persistence.state,'observed')
 const ambiguous=await inspect({'config/read':{config:{model_provider:null,model:null}},'model/list':{data:[model,{...model,model:'other'}]}},{selectedModel:''})
 assert.deepEqual(states(ambiguous.value),['unknown','unknown'])
 const duplicate=await inspect({'model/list':{data:[model,{...model,hidden:true}]}})
 assert.equal(duplicate.value.accountVerified,false)
})
test('wrong provider or missing explicit config field, invalid account, prevent model probe',async()=>{
 for(const bad of [{model_provider:'custom'},{}]){
  const {value,calls}=await inspect({'config/read':{config:bad}})
  assert.deepEqual(states(value),['unknown','unknown']);assert(!calls.some(x=>x[0]==='model/list'))
 }
 const {value,calls}=await inspect({'account/read':{account:{type:'apiKey'}}})
 assert.equal(value.accountVerified,false);assert.equal(calls.length,1)
})
test('missing/incompatible effort array does not claim unsupported or positive',async()=>{
 for(const efforts of [undefined,[],[{reasoningEffort:true}],['persistent']]){
  const {value}=await inspect({'model/list':{data:[{...model,supportedReasoningEfforts:efforts}]}})
  assert.equal(value.persistence.state,'unknown')
 }
})
test('feature disablement, absent feature, or scoped project override prevents goal reads',async()=>{
 for(const f of [{data:[{...feature,enabled:false}]},{data:[]},{data:[{...feature,stage:'removed'}]}]){
  const {value,calls}=await inspect({'experimentalFeature/list':f})
  assert.equal(value.goal.state,'not-advertised');assert(!calls.some(x=>x[0]==='thread/goal/get'))
 }
 const {value}=await inspect({'config/read':{config:{model_provider:'openai',model:MODEL,features:{goals:false}}}})
 assert.equal(value.goal.state,'not-advertised')
})
test('enabled flag alone is insufficient without matching existing provider thread and goal response',async()=>{
 const noThread=await inspect({}, {threadId:null});assert.equal(noThread.value.goal.state,'requires-thread')
 for(const patch of [{id:THREAD.replace(/1$/,'2')},{modelProvider:'custom'},{model:'other'},{cwd:path.resolve('other-project')},{ephemeral:true}]){
  const {value,calls}=await inspect({'thread/read':{thread:{...defaults['thread/read'].thread,...patch}}})
  assert.equal(value.goal.state,'unknown');assert(!calls.some(x=>x[0]==='thread/goal/get'))
 }
 for(const g of [{},{goal:{threadId:'other',status:'active'}},{goal:{threadId:THREAD,status:'fabricated'}}]){
  const {value}=await inspect({'thread/goal/get':g});assert.equal(value.goal.state,'unknown')
 }
 assert.equal((await inspect({'thread/goal/get':{goal:null}})).value.goal.state,'observed')
})
test('partial/failed read-only Goal method stays unknown while separately observed persistent remains descriptive',async()=>{
 const {value}=await inspect({'thread/goal/get':()=>{throw Error('sensitive remote error')}})
 assert.deepEqual(states(value),['unknown','observed']);assert(!JSON.stringify(value).includes('sensitive'))
})
test('pagination reaches selected row, but cyclic or duplicate catalog is not usable',async()=>{
 const {value,calls}=await inspect({'model/list':p=>p.cursor?{data:[model],nextCursor:null}:{data:[{...model,model:'other'}],nextCursor:'page-2'}})
 assert.equal(value.persistence.state,'observed')
 assert.equal(calls.filter(x=>x[0]==='model/list').length,2)
 const bad=await inspect({'model/list':()=>({data:[model],nextCursor:'repeat'})})
 assert.deepEqual(states(bad.value),['unknown','unknown'])
})
test('account or workspace change during read invalidates all positives, never exposes identity',async()=>{
 for(const changed of [{...account,userId:'different'},{...account,account:{...account.account,workspaceName:'different'}},{...account,account:{...account.account,planType:'free'}}]){
  const {value}=await inspect({'account/read':(_,n)=>n===1?account:changed})
  assert.deepEqual(states(value),['unknown','unknown']);assert.equal(value.accountVerified,false);assert.equal(value.model,null)
 }
 let live=true
 await assert.rejects(inspect({'model/list':()=>{live=false;return defaults['model/list']}},{stillBound:()=>live}),/Контекст/)
})
function appServer(override={},notification=null){
 const child=new EventEmitter(),calls=[],counts={},stdout=new PassThrough()
 child.stdout=stdout;child.stderr=new PassThrough();child.killed=false;child.kill=()=>{child.killed=true;return true}
 child.stdin=new Writable({write(chunk,_,cb){
  const m=JSON.parse(String(chunk));calls.push(m);counts[m.method]=(counts[m.method]||0)+1;cb()
  if(m.id===undefined)return
  const result=response(m.method,m.params,override,counts[m.method])
  setImmediate(()=>{
   if(child.killed)return
   if(notification?.method===m.method)stdout.write(JSON.stringify(notification.message)+'\n')
   if(result===Symbol.for('no-response'))return
   if(result===Symbol.for('too-large')){stdout.write('x'.repeat(2*1024*1024+1));return}
   const packet=result instanceof Error?{id:m.id,error:{code:-32601,message:result.message}}:{id:m.id,result}
   const data=Buffer.from(JSON.stringify(packet)+'\n')
   stdout.write(data.subarray(0,11));stdout.write(data.subarray(11))
  })
 }})
 return {child,calls}
}
async function probe(server,args={}){
 return cap.probeAppServer({child:server.child,home:HOME,root:ROOT,threadId:THREAD,selectedModel:MODEL,runtimeVersion:'0.180.0',samePath:equal,timeout:1000,...args})
}
test('real read-only stdio protocol sender issues initialize and permitted reads only, then kills child',async()=>{
 const server=appServer(),result=await probe(server)
 assert.deepEqual(states(result),['observed','observed'])
 assert.equal(server.child.killed,true)
 assert.deepEqual(server.calls.map(x=>x.method),['initialize','initialized','account/read','config/read','model/list','experimentalFeature/list','thread/read','thread/goal/get','account/read'])
 assert(server.calls.every(x=>!/(?:turn\/|goal\/set|enablement|login|thread\/resume|thread\/start)/.test(x.method)))
})
test('wrong CODEX_HOME, malformed/oversize transport, unexpected tool request and account-change notice cannot produce positives',async()=>{
 const fixtures=[appServer({'initialize':{codexHome:'wrong',userAgent:'test'}}),appServer({'model/list':Symbol.for('too-large')}),appServer({}, {method:'model/list',message:{id:91,method:'item/commandExecution/requestApproval'}}),appServer({}, {method:'model/list',message:{method:'account/updated',params:{}}})]
 for(const server of fixtures){const result=await probe(server);assert.deepEqual(states(result),['unknown','unknown']);assert.equal(server.child.killed,true)}
})
test('RPC unsupported is not a native capability; abort invalidates all',async()=>{
 const unsupported=appServer({'thread/goal/get':Error('not implemented private')})
 const v=await probe(unsupported);assert.deepEqual(states(v),['unknown','observed']);assert(!JSON.stringify(v).includes('private'))
 const controller=new AbortController(),server=appServer({'model/list':()=>{controller.abort();return Symbol.for('no-response')}})
 const aborted=await probe(server,{signal:controller.signal});assert.deepEqual(states(aborted),['unknown','unknown']);assert(server.child.killed)
})
// Through actual Codex controller entrypoint: synthetic CLI process/verified
// executable receipt, no real account, no network and no production file.
test('controller uses runtime-resolved CLI, base, proxy, selected home and exact guarded arguments',async t=>{
 // Windows TEMP can use a short 8.3 alias. The controller requires a canonical auth path.
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-cap27-')),home=path.join(base,'codex-home'),project=path.join(base,'project')
 fs.mkdirSync(home);fs.mkdirSync(project);fs.writeFileSync(path.join(home,'auth.json'),'fixture only')
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
 const prev={resolve:runtime.resolve,checked:runtime.checked}
 t.after(()=>Object.assign(runtime,prev))
 const proxy='http://fixture.invalid:1',env=()=>({HTTPS_PROXY:proxy,CODEX_HOME:home})
 const row={bin:path.join(base,'bin','codex.exe'),version:'0.180.0',env:env()}
 let resolveCalls=0
 runtime.resolve=async(b,e,opt)=>{resolveCalls++;assert.equal(b,base);assert.equal(e.HTTPS_PROXY,proxy);assert.equal(opt.root,base);return row}
 runtime.checked=r=>{assert.equal(r,row);return r.bin}
 const server=appServer({initialize:{codexHome:home,userAgent:'synthetic'},'thread/read':{thread:{...defaults['thread/read'].thread,cwd:project}}})
 let launches=0
 const c=cli.controller({base,env,isAuthorized:()=>true,launch:(bin,args,opts)=>{launches++;assert.equal(bin,row.bin);assert.equal(opts.cwd,base);assert.equal(opts.env,row.env);assert.deepEqual(args,[...runtime.fileStore,'app-server','--listen','stdio://']);assert.equal(opts.shell,false);return server.child}})
 const result=await c.handle('codex:capabilities',{model:MODEL,root:project,threadId:THREAD,stillBound:()=>true})
 assert.deepEqual(states(result),['observed','observed']);assert.equal(resolveCalls,1);assert.equal(launches,1);assert.equal(c.busy(),false)
 const wrong=await c.handle('codex:capabilities',{model:MODEL,root:project,threadId:THREAD,stillBound:()=>false})
 assert.deepEqual(states(wrong),['unknown','unknown']);assert.equal(launches,1)
})
test('capability IPC is scoped and raw codex operation is blocked before generic CLI dispatch',()=>{
 const source=fs.readFileSync(path.join(__dirname,'..','main','workspace.js'),'utf8')
 const start=source.indexOf("if(op==='recovery:goal-capabilities'){"),end=source.indexOf("if(typeof op==='string'&&op.startsWith('recovery:'))",start)
 assert(start>=0&&end>start)
 const branch=source.slice(start,end)
 for(const marker of ['v.renderer!==owner','owner!==win()?.webContents','a.profile!==scheduleProfile','a.chatId!==v.chatId','a.projectId!==v.projectId','await verifyRoute()','codexCtl.busy()','env().HTTPS_PROXY===beforeRoute','artifactView===v','db===beforeDB','if(!valid())throw','threadId:thread'])assert(branch.includes(marker),marker)
 assert(source.indexOf("['codex:recovery-probe','codex:capabilities'].includes(op)")<source.indexOf("op.startsWith('codex:')"))
 const pack=require('../package.json');assert(pack.build.files.includes('main/runtime-capabilities.js'))
})
test('workspace guard enforces actual entrypoint route and current renderer/chat/profile epoch before and after the probe',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'cap27-workspace-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const source=fs.readFileSync(path.join(__dirname,'..','main','workspace.js'),'utf8'),start=source.indexOf("if(op==='recovery:goal-capabilities'){"),end=source.indexOf("if(typeof op==='string'&&op.startsWith('recovery:'))",start),branch=source.slice(start,end)
 const vm=require('node:vm'),owner={isDestroyed:()=>false},project={id:'project-id'},chat={id:'chat-id',root,projectId:project.id,codexThread:THREAD},db={root,chats:[chat]},view={db,renderer:owner,epoch:'epoch',root,projectId:project.id,chatId:chat.id}
 const args={profile:'secondary-fixture',projectId:project.id,root,chatId:chat.id,epoch:'epoch',model:MODEL}
 let route='proxy-a',checks=0,probes=0,busy=false
 const box={op:'recovery:goal-capabilities',a:args,e:{sender:owner},internal:false,session:null,isAuthorized:()=>true,localTest:()=>true,lightSession:()=>null,db,artifactView:view,pm:{active:()=>project},win:()=>({webContents:owner}),scheduleProfile:args.profile,require:n=>{assert.equal(n,'./runtime-capabilities');return cap},scheduleBusy:()=>busy,admission:{size:0},chatWork:{count:()=>0},workflow:{active:()=>false},worktrees:{isPending:()=>false},fs,env:()=>({HTTPS_PROXY:route}),job:null,background:new Map(),lab:{busy:()=>false},terminals:{size:0},importJob:null,downloadCenter:{busy:()=>false},verifyRoute:async()=>{checks++},codexCtl:{busy:()=>false,handle:async(op,p)=>{probes++;assert.equal(op,'codex:capabilities');assert.equal(p.threadId,THREAD);assert.equal(p.root,root);assert.equal(p.model,MODEL);assert(p.stillBound());return {observed:true}}}}
 const run=()=>vm.runInNewContext('(async()=>{'+branch+'})()',box)
 assert.equal((await run()).observed,true);assert.equal(checks,1);assert.equal(probes,1)
 for(const change of [{profile:'other'},{chatId:'other'},{projectId:'other'},{epoch:'old'},{model:'bad model'},{threadId:'renderer-cannot-inject'}]){
  box.a={...args,...change};await assert.rejects(run());assert.equal(probes,1)
 }
 box.a=args;box.e={sender:{isDestroyed:()=>false}};await assert.rejects(run());assert.equal(probes,1)
 box.e={sender:owner};busy=true;await assert.rejects(run());busy=false
 box.verifyRoute=async()=>{route='proxy-b'};await assert.rejects(run());assert.equal(probes,1)
 route='proxy-a';box.verifyRoute=async()=>{}
 box.codexCtl.handle=async(_op,p)=>{assert(p.stillBound());box.artifactView={...view,epoch:'changed'};assert(!p.stillBound());return {observed:true}}
 await assert.rejects(run(),/Контекст/)
})
