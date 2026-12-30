'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {createOrchestrator}=require('../main/orchestrator')
const {taskDelta}=require('../main/task-meter')
const fixture=()=>{let time=0,c={projectId:'p1',chatId:'c1',chats:[{id:'c1',title:'chat'}],projects:[{id:'p1',name:'project'},{id:'p2',name:'second'}],agents:['codex'],busy:false,activeTaskChatId:null},events=[],auth=true
const o=createOrchestrator({context:()=>c,emit:e=>events.push(e),authorized:()=>auth,resolveProject:id=>c.projects.find(p=>p.id===id),validatePath:p=>p==='index.html',now:()=>time})
return {o,c,events,tick:()=>time+=121000,lock:()=>auth=false}}
test('proposal validates scope, no action and one-time approval',()=>{const {o,c,events}=fixture();const p=o.invoke('propose_action',{action:'send_task',prompt:'hello',agent:'codex',access:'write',chatId:'c1'});assert.equal(events.length,1);assert.equal(p.proposalId,events[0].proposal.id);assert.equal(o.consume(p.proposalId,true).prompt,'hello');assert.equal(o.consume(p.proposalId,true),null);assert.throws(()=>o.invoke('propose_action',{action:'send_task',prompt:'hello'}));assert.throws(()=>o.invoke('propose_action',{action:'open_preview',path:'../private'}));assert.throws(()=>o.invoke('propose_action',{action:'focus_chat',chatId:'unknown'}));assert.throws(()=>o.invoke('propose_action',{action:'send_task',projectId:'p2',access:'read',agent:'codex',prompt:'x'}))})
test('expired, declined, changed context and revoked proposals cannot execute',()=>{const {o,c,tick,lock}=fixture();let p=o.invoke('propose_action',{action:'focus_chat',chatId:'c1'});tick();assert.throws(()=>o.consume(p.proposalId,true));p=o.invoke('propose_action',{action:'focus_chat',chatId:'c1'});assert.equal(o.consume(p.proposalId,false),null);p=o.invoke('propose_action',{action:'focus_chat',chatId:'c1'});c.chatId='another';assert.throws(()=>o.consume(p.proposalId,true));lock();assert.throws(()=>o.invoke('workspace_status'))})
test('cancel is explicitly tied to active work, not voice session',()=>{
 const {o,c}=fixture()
 const propose=turnId=>o.invoke('propose_action',{action:'cancel_task',chatId:'c1',turnId})
 assert.throws(()=>propose())
 c.busy=true;c.activeTaskChatId='c1'
 assert.throws(()=>propose())
 c.task={active:true,id:'turn-1'}
 c.snapshot={canStop:false}
 assert.throws(()=>propose())
 c.snapshot.canStop=true
 assert.throws(()=>propose('stale-turn'))
 const p=propose()
 const approved=o.consume(p.proposalId,true)
 assert.equal(approved.action,'cancel_task')
 assert.equal(approved.turnId,'turn-1')
 assert.equal(c.busy,true)
})
test('quota snapshots are estimates only and reset windows are excluded',()=>{const a=[{kind:'primary',label:'5h',percent:15,until:100},{kind:'secondary',label:'7d',percent:2,until:500}],b=[{...a[0],percent:18},{...a[1],until:600}];assert.deepEqual(taskDelta(a,b),{status:'account-estimate',windows:[{label:'5h',points:3}]});assert.equal(taskDelta(a,b,true).status,'shared');assert.equal(taskDelta(null,b).status,'unavailable');assert.equal(taskDelta(a,[{...a[0],percent:0}]).status,'unavailable')})

test('optional voice chat title is visible, bounded and preserved only on explicit approval',()=>{const {o,events}=fixture();const title='Сайт для салата Цезарь';let p=o.invoke('propose_action',{action:'create_chat',title:'  '+title+'  '});assert.equal(events[0].proposal.title,title);assert.equal(o.consume(p.proposalId,false),null);p=o.invoke('propose_action',{action:'create_chat',title});assert.equal(o.consume(p.proposalId,true).title,title);assert.equal(o.consume(p.proposalId,true),null);p=o.invoke('propose_action',{action:'create_chat'});assert.equal(o.consume(p.proposalId,true).title,undefined);for(const invalid of ['', ' ', 'a\nb', 'a\u0000b', 'x'.repeat(66), 7, null])assert.throws(()=>o.invoke('propose_action',{action:'create_chat',title:invalid}),/Invalid chat title/);assert.equal(events.length,3);p=o.invoke('propose_action',{action:'focus_chat',chatId:'c1',title});assert.equal(o.consume(p.proposalId,true).title,undefined)})
