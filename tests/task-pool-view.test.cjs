'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {snapshotTaskPool}=require('../main/task-pool-view')
const h=c=>c.repeat(64),profile='primary',root='C:/private/project',projectId='project-1',chatId='chat-1',at=1700000000000
const scope={profile,root,projectId,chatId,agent:'codex',provider:'codex',access:'read',model:'fixture',effort:'high'}
const attempt=(extra={})=>({...scope,id:'attempt-1',turnId:'turn-1',status:'running',createdAt:at,prompt:'PRIVATE PROMPT',...extra})
const recovery=(extra={})=>({...scope,id:'recovery-1',turnId:'turn-1',status:'running',promptHash:h('a'),threadId:'remote-thread',providerTurnId:'remote-turn',accountIdentity:h('b'),createdAt:at,updatedAt:at,messageIndex:2,steps:[],attempts:[],...extra})
const receipt=(extra={})=>recovery({status:'completed',resultHash:h('c'),assistantMessageIndex:3,...extra})
const task=(extra={})=>({id:'task-1',kind:'task',projectId,title:'Private plan',status:'open',priority:'high',attempts:[],createdAt:at,updatedAt:at,...extra})
const schedule=(extra={})=>({...scope,id:'scheduled-1',trigger:'queue',status:'planned',identity:h('b'),prompt:'PRIVATE PROMPT',dueAt:at,createdAt:at,updatedAt:at,strictReceipt:true,...extra})
const goal=(extra={})=>({...scope,id:'goal-1',status:'active',title:'Goal',createdAt:at,updatedAt:at,steps:[{id:'criterion-1',label:'PRIVATE CRITERION',confirmedAt:null}],decisions:[],...extra})
const step=(extra={})=>({id:'step-1',chatId,agent:'codex',model:'fixture',effort:'high',access:'read',status:'pending',verified:false,inputs:[],outputs:[],artifacts:[],prompt:'PRIVATE PROMPT',...extra})
const workflow=(extra={})=>({profile,projectId,root,id:'workflow-1',title:'Workflow',createdAt:at,updatedAt:at,status:'draft',steps:[step(),step({id:'step-2',chatId:'chat-2'})],...extra})
const planner=(entries,p=profile)=>({version:1,profile:p,entries,events:[]})
const workflows=(runs,p=profile)=>({version:1,profile:p,runs,events:[]})
const view=(extra={})=>snapshotTaskPool({profileId:profile,planner:null,scheduled:[],recovery:[],goals:[],workflows:null,...extra})
const row=(v,s)=>v.rows.find(x=>x.source===s)
test('empty journal vs omitted/foreign/invalid sources, strict bounds',()=>{
 assert.equal(view().total,0)
 assert.equal(view().sources.planner.state,'ok')
 assert.equal(snapshotTaskPool({profileId:profile}).sources.planner.state,'not-provided')
 assert.equal(view({planner:planner([task()],'foreign')}).sources.planner.state,'invalid')
 assert.equal(view({recovery:Array.from({length:101},(_,i)=>recovery({id:String(i)}))}).sources.recovery.state,'invalid')
 assert.throws(()=>view({limit:101}),/limit/)
 assert.throws(()=>snapshotTaskPool({profileId:'not a scope'}),/profile/)
})
test('exact own profile, no root prompt identity thread secrets or foreign metadata in DTO; not tasks for ideas',()=>{
 const input={
 planner:planner([task({title:'token=TOPSECRET'}),task({id:'other',kind:'idea'}),task({id:'foreign',profile:'foreign',title:'FOREIGN'})]),
 scheduled:[schedule(),schedule({id:'foreign',profile:'foreign',title:'FOREIGN'})],
 recovery:[recovery({id:'foreign',profile:'foreign',label:'FOREIGN'})],
 goals:[goal({profile:'foreign',title:'FOREIGN'})],
 workflows:workflows([workflow({profile:'foreign',title:'FOREIGN'})])}
 const before=JSON.stringify(input),v=view(input),after=JSON.stringify(v)
 assert.equal(v.rows.length,2)
 assert.equal(row(v,'planner').label,'Задача')
 for(const secret of ['TOPSECRET','PRIVATE PROMPT','FOREIGN','private/project',h('b'),'remote-thread','remote-turn'])assert.ok(!after.includes(secret),secret)
 assert.equal(JSON.stringify(input),before)
 assert.equal(v.sources.scheduled.state,'partial')
 assert.equal(row(v,'scheduled').status,'queued')
 assert.equal(row(v,'scheduled').recordedStatus,'planned')
})
test('stable scoped IDs and deterministic bounded order; non-terminal ahead of completed',()=>{
 const entries=[task({id:'done-1',status:'done',completion:{kind:'manual',at},updatedAt:at+10}),task({id:'open-1',updatedAt:at}),task({id:'open-2',updatedAt:at})]
 const v=view({planner:planner(entries),limit:2})
 assert.equal(v.total,3);assert.equal(v.truncated,true);assert.equal(v.rows.length,2);assert.equal(v.counts.completed,1)
 assert.deepEqual(v.rows.map(x=>x.sourceId),['open-1','open-2'])
 assert.deepEqual(v.rows.map(x=>x.id),view({planner:planner([...entries].reverse()),limit:2}).rows.map(x=>x.id))
 assert.notEqual(v.rows[0].id,snapshotTaskPool({profileId:'other',planner:planner([entries[1]],'other')}).rows[0].id)
})
test('duplicate IDs produce partial source, never ambiguous executable row',()=>{
 const v=view({scheduled:[schedule(),schedule({status:'starting'})]})
 assert.equal(v.total,0);assert.equal(v.sources.scheduled.state,'partial');assert.equal(v.sources.scheduled.skipped,2)
})
test('durable running is NOT confirmed liveness; recovery prepared is not launched; goal hold is separate',()=>{
 const v=view({planner:planner([task({attempts:[attempt()]})]),scheduled:[schedule({status:'starting'})],recovery:[recovery({id:'prep',turnId:'new-turn',status:'prepared'})],goals:[goal({decisions:[{id:'decision',kind:'waiting_approval',state:'open'}]})],workflows:workflows([workflow({status:'running'})])})
 assert.equal(row(v,'planner').status,'active-unverified')
 assert.equal(row(v,'scheduled').status,'active-unverified')
 assert.equal(row(v,'recovery').status,'not-started')
 assert.equal(row(v,'goal').status,'waiting-approval')
 assert.equal(row(v,'workflow').status,'active-unverified')
 for(const r of v.rows)assert.notEqual(r.completionProof,'provider-live')
})
test('schedule strict proof needs exact scope, linked durable terminal receipt; no duplicate recovery card',()=>{
 const v=view({scheduled:[schedule({status:'completed'})],recovery:[receipt({scheduledId:'scheduled-1'})]})
 assert.equal(v.total,1);assert.equal(row(v,'scheduled').status,'completed');assert.equal(row(v,'scheduled').completionProof,'recovery-ledger')
 assert.equal(row(v,'scheduled').related[0].id,'recovery:primary:recovery-1')
 const wrong=view({scheduled:[schedule({status:'completed'})],recovery:[receipt({scheduledId:'scheduled-1',chatId:'different'})]})
 assert.equal(wrong.total,2);assert.equal(row(wrong,'scheduled').status,'conflict');assert.equal(row(wrong,'scheduled').completionProof,null)
 const legacy=view({scheduled:[schedule({status:'completed',strictReceipt:false})]})
 assert.equal(row(legacy,'scheduled').status,'review-required')
 const missing=view({scheduled:[schedule({status:'completed'})]})
 assert.equal(row(missing,'scheduled').status,'review-required')
})
test('recovery terminal without hash cannot be a verified result; exact running owner dedup only',()=>{
 const missing=view({recovery:[recovery({status:'completed'})]});assert.equal(row(missing,'recovery').status,'unknown')
 const together=view({planner:planner([task({attempts:[attempt()]})]),recovery:[recovery()]})
 assert.equal(together.total,1);assert.equal(row(together,'planner').relatedCount,1);assert.equal(row(together,'planner').status,'active-unverified')
 const wrong=view({planner:planner([task({attempts:[attempt()]})]),recovery:[recovery({root:'C:/different'})]})
 assert.equal(wrong.total,2);assert.equal(row(wrong,'planner').related.length,0)
})
test('planner visible completion is manual or exact verified attempt; result-ready open task not done',()=>{
 const manual=view({planner:planner([task({status:'done',completion:{kind:'manual',at}})])})
 assert.equal(row(manual,'planner').status,'completed');assert.equal(row(manual,'planner').completionProof,'user-marked')
 const valid=attempt({status:'result',verified:true})
 const open=view({planner:planner([task({attempts:[valid]})]),recovery:[receipt()]})
 assert.equal(row(open,'planner').status,'review-required');assert.equal(row(open,'planner').completionProof,null)
 const done=view({planner:planner([task({status:'done',attempts:[valid],completion:{kind:'agent',attemptId:valid.id,at}})]),recovery:[receipt()]})
 assert.equal(row(done,'planner').status,'completed');assert.equal(row(done,'planner').completionProof,'planner-receipt')
 const conflict=view({planner:planner([task({status:'done',attempts:[valid],completion:{kind:'agent',attemptId:valid.id,at}})]),recovery:[recovery()]})
 assert.equal(row(conflict,'planner').status,'conflict');assert.equal(row(conflict,'planner').completionProof,null)
 const uncertain=view({planner:planner([task({attempts:[attempt({status:'uncertain'})]})]),recovery:[receipt()]})
 assert.equal(row(uncertain,'planner').status,'review-required');assert.deepEqual(row(uncertain,'planner').issues,['recovery-result-needs-reconciliation'])
})
test('confirmed goal criteria are not an execution receipt and do not claim recovery ownership',()=>{
 const proof=receipt()
 const g=goal({status:'completed',steps:[{id:'criterion-1',confirmedAt:at,evidence:{recordId:proof.id,resultHash:proof.resultHash}}]})
 const v=view({goals:[g],recovery:[proof]})
 assert.equal(v.total,2);assert.equal(row(v,'goal').status,'completed');assert.equal(row(v,'goal').completionProof,'user-confirmed-criteria')
 assert.equal(row(v,'goal').related.length,1)
 assert.equal(row(view({goals:[goal({status:'completed'})]}),'goal').status,'conflict')
})
test('workflow only complete if all steps have their own verified output/result proof',()=>{
 const a=step({status:'completed',verified:true,turnId:'turn-1',outputs:['draft.txt'],artifacts:[{path:'draft.txt',sha256:h('d'),bytes:2}]})
 const b=step({id:'step-2',chatId:'chat-2',status:'completed',verified:true,turnId:'turn-2',summary:'PRIVATE RESULT'})
 const good=view({workflows:workflows([workflow({status:'completed',steps:[a,b]})])})
 assert.equal(row(good,'workflow').completionProof,'workflow-receipts');assert.equal(row(good,'workflow').status,'completed')
 assert.equal(JSON.stringify(good).includes('draft.txt'),false);assert.equal(JSON.stringify(good).includes('PRIVATE RESULT'),false)
 const bad=view({workflows:workflows([workflow({status:'completed',steps:[a,{...b,verified:false}]})])})
 assert.equal(row(bad,'workflow').status,'conflict')
 assert.deepEqual(row(bad,'workflow').progress,{completed:1,total:2})
})
test('same recovery turn claimed by competing planner/workflow owners fails closed and stays visible',()=>{
 const v=view({planner:planner([task({attempts:[attempt()]})]),workflows:workflows([workflow({status:'running',steps:[step({status:'running',turnId:'turn-1'}),step({id:'step-2',chatId:'chat-2'})]})]),recovery:[recovery()]})
 assert.equal(v.total,3)
 for(const r of v.rows){assert.equal(r.status,'conflict');assert.ok(r.issues.includes('multiple-execution-owners'))}
})
test('malformed goal criteria and workflow scope never assert completion',()=>{
 const g=goal({status:'completed',steps:[{id:'same',confirmedAt:at},{id:'same',confirmedAt:at}]})
 assert.equal(row(view({goals:[g]}),'goal').status,'unknown')
 const wf=workflow({projectId:null,root:'',status:'completed',steps:[
  step({status:'completed',verified:true,turnId:'one',summary:'ok'}),
  step({id:'step-2',chatId:'chat-2',status:'completed',verified:true,turnId:'two',summary:'ok'})
 ]})
 assert.equal(row(view({workflows:workflows([wf])}),'workflow').status,'unknown')
})
