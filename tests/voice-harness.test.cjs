'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {makeSnapshot,greeting}=require('../main/voice-harness'),{createOrchestrator}=require('../main/orchestrator'),{createVoiceAutoConfirm}=require('../main/voice-auto-confirm')
const scope={profileId:'profile',projectId:'project',chatId:'chat',root:'C:/fixture',sessionId:'session',windowId:'window',accountStamp:'account',dispatcher:true,localOnly:true}
const chat={id:'chat',root:scope.root,projectId:'project',messages:[{role:'user',text:'PRIVATE-USER-CONTENT'},{role:'assistant',turnId:'old-turn',text:'PRIVATE-ASSISTANT-CONTENT',elapsed:100}],liveWork:[{root:scope.root,chatId:'chat',turnId:'turn',event:{type:'command',phase:'completed',output:'PRIVATE-OUTPUT'}},{root:scope.root,chatId:'foreign',turnId:'turn',event:{type:'image-view',phase:'completed',filename:'FOREIGN'}}]}
const active={chatId:'chat',root:scope.root,turnId:'turn',provider:'codex',status:'editing',action:'file',started:true,control:{stop(){},steer(){}},startedAt:1,updatedAt:2}
test('snapshot exact one chat, no prompts, paths or foreign events; status and permissions real',()=>{
 const s=makeSnapshot({scope,chat,task:active,pending:2,subagents:[{id:'child',chatId:'chat',parentTurnId:'turn',status:'running',providerStarted:true},{id:'foreign',chatId:'x',parentTurnId:'turn',status:'completed'}]})
 assert.equal(s.task.id,'turn');assert.equal(s.status,'editing');assert(s.canStop&&s.canSteer);assert.equal(s.pending,2);assert.equal(s.subagents.length,1);assert.equal(s.recent.length,1)
 const json=JSON.stringify(s);assert(!json.includes('PRIVATE')&&!json.includes('FOREIGN')&&!json.includes(scope.root)&&!json.includes(scope.sessionId))
 assert.equal(makeSnapshot({scope,chat:{...chat,id:'x'},task:active}).bound,false)
 const done=makeSnapshot({scope,chat});assert.equal(done.status,'completed');assert(!done.canStop)
 assert(greeting(s,'x').summary.includes('изменения'))
})
test('voice proposals bind exact current turn, stale and foreign controls denied; recovery requires exact row',()=>{
 let task=active,rows=[],events=[]
 const snapshot=()=>makeSnapshot({scope,chat,task,recovery:rows})
 const o=createOrchestrator({context:()=>{const s=snapshot();return{projectId:'project',chatId:'chat',chats:[chat,{id:'foreign'}],projects:[{id:'project',name:'P'}],agents:['codex'],busy:!!task,snapshot:s,task:s.task}},emit:e=>events.push(e),authorized:()=>true,resolveProject:id=>id==='project'?{name:'P'}:null,validatePath:()=>true})
 assert.throws(()=>o.invoke('propose_action',{action:'cancel_task',chatId:'foreign'}))
 assert.throws(()=>o.invoke('propose_action',{action:'cancel_task',chatId:'chat',turnId:'foreign'}))
 const p=o.invoke('propose_action',{action:'steer_task',chatId:'chat',turnId:'turn',prompt:'clarify'})
 assert.equal(o.peek(p.proposalId).turnId,'turn');assert.equal(o.pendingCount(),1)
 task={...active,turnId:'new-turn'};assert.throws(()=>o.consume(p.proposalId,true))
 const p2=o.invoke('propose_action',{action:'cancel_task',chatId:'chat',turnId:'new-turn'})
 assert.equal(o.consume(p2.proposalId,true).turnId,'new-turn');assert.equal(o.consume(p2.proposalId,true),null)
 task=null;rows=[{profile:'profile',projectId:'project',chatId:'chat',root:scope.root,id:'recovery',revision:'rev',status:'waiting-quota'}]
 assert.throws(()=>o.invoke('propose_action',{action:'continue_task',chatId:'chat',recoveryId:'recovery',recoveryRevision:'wrong'}))
 const p3=o.invoke('propose_action',{action:'continue_task',chatId:'chat',recoveryId:'recovery',recoveryRevision:'rev'});rows[0].revision='new';assert.throws(()=>o.consume(p3.proposalId,true))
})
test('dispatcher local grant requires authoritative localOnly and cannot authorize peer/unsafe action',async()=>{
 let selected={...scope}
 const g=createVoiceAutoConfirm({scope:()=>selected,confirm:async()=>true})
 const s={liveSessionId:scope.sessionId,root:scope.root,chat:scope.chatId,dispatcher:true}
 const p={action:'draft_task',projectId:scope.projectId,chatId:scope.chatId,agent:'codex',access:'read',prompt:'draft'}
 assert.equal((await g.enable(true)).enabled,true);assert(g.permits(p,s))
 for(const action of ['send_task','cancel_task','steer_task','continue_task','peer','remember'])assert(!g.permits({...p,action},s))
 assert(!g.permits({...p,chatId:'foreign'},s));g.revoke();selected={...selected,localOnly:false};assert.equal((await g.enable(true)).eligible,false)
})
