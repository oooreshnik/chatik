'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto')
const {createRequire}=require('node:module')
const {EventEmitter}=require('node:events')
const {PassThrough,Writable}=require('node:stream')
const {queryOnChild}=require('../main/codex')
const {runLocalPlanner29,validLocalRun29}=require('../main/local-planner-run-29')
const proofAPI=require('../main/owner-execution-proof-29')
const {createPlanner}=require('../main/planner')
const {snapshotTaskPool}=require('../main/task-pool-view')
const {codex}=require('../main/agents')
const profile='primary',projectId='project',chatId='chat',root=process.platform==='win32'?'C:\\synthetic\\project':'/synthetic/project'
const h=c=>c.repeat(64),now=()=>Date.now(),env={HTTPS_PROXY:'http://synthetic.invalid',CODEX_HOME:root},bin=path.join(root,'codex.exe')
const request={id:'task',revision:1,profile,projectId,chatId,agent:'codex',model:'fixture-model',effort:'high',access:'read',prompt:'Reviewed synthetic prompt',autoClose:false}
const account=(user='fixture-user')=>({userId:user,account:{type:'chatgpt',email:'fixture@example.invalid',workspaceName:'Fixture'}})
const rates=()=>({accountId:'fixture-acct',ordinaryUsageAllowed:true,rateLimits:{limitId:'codex',primary:{usedPercent:23,windowDurationMins:300,resetsAt:Math.floor((now()+3600000)/1000)}}})
function response(m){return m==='config/read'?{config:{model_provider:null}}:m==='modelProvider/list'?{defaultProviderId:'openai',data:[{id:'openai',baseUrl:null,settings:{type:'openai'}}]}:m==='account/read'?account():rates()}
function childFixture({alter,turn=false}={}){
 const child=new EventEmitter(),calls=[],events=[]
 child.stdout=new PassThrough();child.stderr=new PassThrough()
 let killed=false
 const send=m=>{if(!killed)child.stdout.write(JSON.stringify(m)+'\n')}
 const stop=()=>{if(killed)return;killed=true;child.stdout.end();child.stderr.end();child.emit('close')}
 child.kill=()=>{stop();return true}
 const fallback=m=>{
  if(m.method==='initialize')return {}
  if(['thread/start','thread/resume'].includes(m.method))return {thread:{id:'remote-thread'},cwd:root,sandbox:{type:'readOnly'},approvalPolicy:'never'}
  if(m.method==='turn/start')return {turn:{id:'remote-turn'}}
  return response(m.method)
 }
 child.stdin=new Writable({write(chunk,_e,done){
  const m=JSON.parse(String(chunk));calls.push(m)
  if(m.id!==undefined)Promise.resolve().then(()=>alter?alter(m,{send,calls,fallback:()=>fallback(m)}):fallback(m)).then(result=>{
   if(killed)return;send({id:m.id,result})
   if(turn&&m.method==='turn/start')setImmediate(()=>send({method:'turn/completed',params:{threadId:'remote-thread',turn:{id:'remote-turn',status:'completed'}}}))
  },()=>send({id:m.id,error:{code:-1,message:'synthetic failure'}}))
  done()
 }})
 child.stdin.on('finish',()=>setImmediate(stop))
 return {child,calls,events,methods:()=>calls.map(x=>x.method)}
}
const proofSeq=['initialize','initialized','config/read','modelProvider/list','account/read','account/rateLimits/read','account/read']
function scope(pinned){return {...pinned,authorized:true,online:true,routeVerified:true,ownerSelected:true,routeCheckedAt:now()}}
async function readProof(pinned,alter){
 const fixture=childFixture({alter}),proof=await queryOnChild(fixture.child,false,new AbortController().signal,2000,null,null,{scope:()=>scope(pinned)})
 assert.deepEqual(fixture.methods(),proofSeq)
 assert(proofAPI.executionProofMatches29(proof,pinned,now()))
 return proof
}
function entry(){return {id:'task',kind:'task',status:'open',projectId,title:'Fixture',body:'Body',revision:1,createdAt:now()-2000,updatedAt:now()-1000,attempts:[],completion:null}}
test('actual private queryOnChild execution branch yields branded proof and never legacy fallback',async()=>{
 const p={profileId:profile,epoch:'epoch',routeStamp:h('a'),contextStamp:h('b')},x=childFixture()
 const proof=await queryOnChild(x.child,false,new AbortController().signal,2000,null,null,{scope:()=>scope(p)})
 assert.deepEqual(x.methods(),proofSeq);assert(proofAPI.executionProofMatches29(proof,p,now()))
 const invalid=childFixture();await assert.rejects(queryOnChild(invalid.child,false,new AbortController().signal,2000,null,null,{}));assert.deepEqual(invalid.methods(),[])
 for(const alter of [m=>m.method==='config/read'?{config:{model_provider:'gateway'}}:response(m.method),m=>m.method==='account/rateLimits/read'?{...rates(),ordinaryUsageAllowed:false}:response(m.method)]){
  const y=childFixture({alter});await assert.rejects(queryOnChild(y.child,false,new AbortController().signal,2000,null,null,{scope:()=>scope(p)}));assert(!y.methods().includes('thread/start'));assert(!y.calls.some(x=>x.method==='account/rateLimits/read'&&Object.keys(x.params).length===0))
 }
})
test('actual local run adapter does not authorize preview data, decline or changed proof',async()=>{
 const pinnedScope={profileId:profile,epoch:'epoch',routeStamp:h('a'),contextStamp:h('b')},e=entry(),actualPool=snapshotTaskPool({profileId:profile,planner:{version:1,profile,entries:[e]}})
 let prepare=0,start=0,confirm=0,reads=0
 const adapter={ownerProfileId:profile,pinnedScope,readFacts:()=>({scope:{...pinnedScope,authorized:true,selected:true,idle:true},entry:e,pool:actualPool}),readStrictProof:()=>readProof(pinnedScope),confirmNative:async()=>{confirm++;return false},prepareNative:()=>{prepare++},startNative:()=>{start++},discardNative:()=>{}}
 const declined=await runLocalPlanner29(request,adapter);assert.equal(declined.state,'cancelled');assert.equal(confirm,1);assert.equal(prepare,0);assert.equal(start,0)
 const change=await runLocalPlanner29(request,{...adapter,confirmNative:async()=>true,readStrictProof:()=>readProof(pinnedScope,++reads>1?(m,{fallback})=>m.method==='account/read'?account('different'):fallback():undefined)})
 assert.equal(change.state,'unavailable');assert.equal(prepare,0);assert.equal(start,0)
 assert.equal(validLocalRun29({...request,consent:true}),false)
 assert.equal((await runLocalPlanner29({...request,profile:'peer'},adapter)).state,'unavailable')
})
// Execute actual workspace helper, exact native Planner scope/dispatch and
// exact agentArgs+gate block against synthetic DB and fake app-server. No app
// launch, credentials, real filesystem, external account, or provider call.
function workspaceFixture({decline=false,changeAfterDialog=false,changeDuringChild=false}={}){
 const filename=path.join(__dirname,'..','main','workspace.js'),source=fs.readFileSync(filename,'utf8').replace(/\r\n/g,'\n')
 const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i,a);return source.slice(i,j)}
 const helper=slice(' let plannerProof=null\n',' async function plannerSnapshot(){')
 const scopeFn=slice(' function plannerScope(ref){',' function plannerArtifacts(')
 const native=slice(" const planner=require('./planner').createPlanner(",' let workflowBinding=null')
 const gateBlock=slice('       const agentArgs={','       task=(codex?agents.codex:engine.start)(')
 const chat={id:chatId,projectId,root,title:'Fixture chat',codexAccess:'read',messages:[],codexThread:null},project={id:projectId,name:'Fixture project',root,status:'active'}
 const db={root,projectRegistry:[project],projects:[root],chats:[chat],studio:{},github:{},planner:{version:1,profile,entries:[entry()],events:[]},recoveryJournal:[]}
 const stats={dialogs:0,strictReads:0,nativeDispatches:0,turns:0,saves:0},fakeFS={realpathSync:{native:x=>x},statSync:()=>({isDirectory:()=>true,dev:1,ino:2})}
 let route=env.HTTPS_PROXY,auth=h('c'),activeCount=0,context,actualChild
 const dispatch=async(_e,op,a,internal)=>{
  try{
  assert.equal(op,'send');assert.equal(internal,true);assert(a.plannerRef.ownerRunId);stats.nativeDispatches++
  const attempt=db.planner.entries[0].attempts[0]
  assert.equal(attempt.status,'starting');assert.equal(attempt.id,a.plannerRef.attemptId)
  const reply={role:'assistant',turnId:a.turnId,text:''},activity={ended:false},control={},recoveryId='recovery'
  chat.messages.push({role:'user',text:a.prompt},reply)
  db.recoveryJournal.push({id:recoveryId,turnId:a.turnId,chatId,profile,status:'dispatching',accountIdentity:a.plannerRef.identity})
  activeCount=1
  Object.assign(context,{codex:true,parallel:false,overlap:false,stopped:false,providerEnd:null,chat,reply,activity,control,job:control,cwd:root,folder:root,model:'fixture',a,plannerRef:a.plannerRef,childEnv:env,thread:chat.codexThread||undefined,providerThread:null,turnId:a.turnId,recoveryId,selected:{model:a.codexModel,effort:a.effort},writable:false,images:[],bridge:null,subagentBridge:null,makePrompt:()=>a.prompt,contextValid:()=>true})
  context.chatWork.get=()=>activity
  const args=vm.runInContext('makeActualAgentArgs29()',context)
  actualChild=childFixture({turn:true,alter:(m,{calls,fallback})=>changeDuringChild&&m.method==='account/read'&&calls.filter(x=>x.method==='account/read').length>=3?account('changed'):fallback()})
  let terminal
  const task=codex({...args,launch:()=>actualChild.child,emit:data=>{
   if(data.kind==='session'){chat.codexThread=data.value;context.providerThread=data.value;db.recoveryJournal[0].status='running';a.plannerRef.onStarted()}
   if(data.kind==='provider-terminal')terminal=data
  }})
  const error=await task.done
  if(error)stats.fixtureError=error
  stats.turns=actualChild.calls.filter(x=>x.method==='turn/start').length
  activeCount=0;context.job=null
  return {profile,projectId,chatId,turnId:a.turnId,verified:!error&&terminal?.status==='completed',status:!error&&terminal?.status==='completed'?'completed':'uncertain',summary:!error?'Fixture result':'Uncertain'}
  }catch(err){stats.fixtureError=String(err?.message||err);throw err}
 }
 context=vm.createContext({require:createRequire(filename),userDir:root,crypto,fs:fakeFS,path,process,Date,JSON,console,db,workProfile:{id:profile,name:'Fixture owner'},scheduleProfile:profile,quotaEpoch:1,job:null,background:new Map(),lab:{busy:()=>false},terminals:new Map(),importJob:null,downloadCenter:{busy:()=>false},chatWork:{count:()=>activeCount,get:()=>null},subagentHarness:{count:()=>0,pending:()=>false},workflow:{active:()=>false},worktrees:{isPending:()=>false},controlAvailable:()=>true,isAuthorized:()=>true,localTest:()=>true,lightSession:()=>null,env:()=>({...env,HTTPS_PROXY:route}),windAuthStamp:()=>auth,childAccountStamp:()=>h('d'),digestRecovery:s=>crypto.createHash('sha256').update(String(s)).digest('hex'),verifyRoute:async()=>{},codexCtl:{busy:()=>false,selection:(model,effort)=>({model,effort}),readOwnerExecutionProof:async cap=>{stats.strictReads++;const x=childFixture();return queryOnChild(x.child,false,new AbortController().signal,2000,null,null,cap)}},pm:{view:()=>db.projectRegistry},scheduleEligibility:()=>({ok:true,stamp:'scope-stamp'}),scheduleBusy:()=>false,save:()=>{stats.saves++},inform:()=>{},dispatch,win:()=>({}),dialog:{showMessageBox:async(_w,d)=>{stats.dialogs++;assert(d.detail.includes(request.prompt));if(changeAfterDialog)auth=h('e');return {response:decline?0:1}}},cli:{binary:()=>bin}})
 vm.runInContext(helper+'\n'+scopeFn+'\n'+native+'\nfunction makeActualAgentArgs29(){'+gateBlock+'\nreturn agentArgs}\n',context)
 const run=()=>{context.input=request;return vm.runInContext('runLocalPlan29(input)',context)}
 return {run,db,stats,child:()=>actualChild}
}
test('actual workspace selected local task through native dialog, durable planner journal and actual guarded agents turn',async()=>{
 const f=workspaceFixture(),r=await f.run()
 assert.equal(r.state,'recorded',JSON.stringify({r,stats:f.stats}));assert.equal(r.attemptStatus,'result');assert.equal(f.stats.dialogs,1);assert.equal(f.stats.strictReads,3);assert.equal(f.stats.nativeDispatches,1);assert.equal(f.stats.turns,1)
 assert.equal(f.db.planner.entries[0].attempts.length,1);assert.equal(f.db.planner.entries[0].attempts[0].status,'result')
 assert.equal(f.child().calls.filter(x=>x.method==='turn/start').length,1)
 assert.equal((await f.run()).state,'unavailable');assert.equal(f.stats.turns,1)
})
test('actual workspace decline and identity metadata change after dialog never append native attempt or launch',async()=>{
 for(const mode of [{decline:true},{changeAfterDialog:true}]){
  const f=workspaceFixture(mode),r=await f.run()
  assert(['cancelled','unavailable'].includes(r.state),JSON.stringify(r))
  assert.equal(f.stats.dialogs,1);assert.equal(f.stats.nativeDispatches,0);assert.equal(f.db.planner.entries[0].attempts.length,0);assert.equal(f.stats.turns,0)
 }
})
test('actual workspace gate blocks changed account on turn pipe without repeated provider effect',async()=>{
 const f=workspaceFixture({changeDuringChild:true}),r=await f.run()
 assert.equal(r.state,'review-required',JSON.stringify(r));assert.equal(f.stats.nativeDispatches,1);assert.equal(f.stats.turns,0);assert.equal(f.db.planner.entries[0].attempts[0].status,'uncertain')
 assert.equal((await f.run()).state,'unavailable');assert.equal(f.stats.nativeDispatches,1)
})
