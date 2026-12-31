'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createProfileCommandReceiver}=require('../main/profile-command-receiver')
const next=()=>new Promise(r=>setImmediate(r))
function fixture({failTask=false,receipt=true,leaseFailure}={}){
 let records=[],launches=[],account='proof-a',available=true,created=0
 const pid='p1',profileId='receiver',root='fixture-private'
 const base={projectId:pid,root,provider:'codex',busy:false}
 const r=createProfileCommandReceiver({profileId,available:()=>available,prove:async()=>account,resolve:cmd=>{
  if(cmd.projectId!==pid)return null
  if(cmd.kind==='create-chat')return {...base,chatId:null,access:cmd.access,canCreate:true,stamp:'project-stamp'}
  const c=records.find(c=>c.chatId===cmd.chatId);return c&&{...base,...c,stamp:'chat-'+c.chatId}
 },createChat:async(cmd,t)=>{
  const c={chatId:'created-'+(++created),projectId:pid,root,access:cmd.access,title:cmd.title};records.push(c);return c
 },launch:async(cmd,t,id)=>{
  launches.push({cmd,t,id});if(leaseFailure)throw leaseFailure
  if(failTask)throw Error('mock launch refused')
  r.event({kind:'agent-work',phase:'start',chatId:t.chatId,turnId:id});return {state:'finished',code:'completed'}
 },control:async()=>({state:'finished'})})
 const logs=[];const report=v=>{logs.push(v);return receipt}
 return {r,logs,records,launches,report,change:()=>account='proof-b',lock:()=>{available=false;r.clear()},cmd:(identity,extra={})=>({targetProfileId:profileId,identity,projectId:pid,chatId:null,kind:'create-chat',access:'write',title:'New creative chat',commandId:'command-one',...extra})}
}
test('create chat only saves exactly once and never invokes provider',async()=>{
 const f=fixture(),id=await f.r.refresh(),cmd=f.cmd(id)
 const out=await f.r.execute(cmd,f.report);assert.equal(out.state,'finished');assert.equal(out.code,'chat-created');assert.equal(out.chatId,'created-1');assert.equal(f.records.length,1);assert.equal(f.launches.length,0)
 assert.equal((await f.r.execute(cmd,f.report)).state,'rejected');assert.equal(f.records.length,1)
})
test('new chat task binds saved chat ID before actual start and terminal',async()=>{
 const f=fixture(),id=await f.r.refresh(),out=await f.r.execute(f.cmd(id,{prompt:'Create a mock artifact'}),f.report)
 assert.equal(out.state,'accepted');assert.equal(out.chatId,'created-1');await next()
 assert.equal(f.logs[0].state,'accepted');assert.equal(f.logs[0].chatId,out.chatId);assert.equal(f.logs[1].state,'started');assert.equal(f.logs[2].state,'finished');assert.equal(f.launches[0].cmd.chatId,out.chatId);assert.equal(f.launches[0].cmd.kind,'start')
})
test('failed or unverified optional task retains created chat and does not retry',async()=>{
 const f=fixture({failTask:true}),id=await f.r.refresh(),cmd=f.cmd(id,{prompt:'Mock'})
 const out=await f.r.execute(cmd,f.report);await next()
 assert.equal(f.logs.at(-1).state,'rejected');assert.equal(f.logs.at(-1).code,'chat-created-start-rejected');assert.equal(f.logs.at(-1).chatId,out.chatId);assert.equal(f.records.length,1)
 assert.equal((await f.r.execute(cmd,f.report)).state,'rejected');assert.equal(f.records.length,1)
 const g=fixture({receipt:false}),gid=await g.r.refresh(),bad=await g.r.execute(g.cmd(gid,{prompt:'Mock'}),g.report)
 assert.equal(bad.code,'chat-created-start-rejected');assert.equal(g.records.length,1);assert.equal(g.launches.length,0)
})
test('lease refusal preserves the saved chat and only returns the public reason',async()=>{
 const error=require('../main/lease-errors').leaseError('lease-bootstrap')
 error.message='private-debug-detail'
 const f=fixture({leaseFailure:error}),id=await f.r.refresh(),cmd=f.cmd(id,{prompt:'Привет'})
 const {chatId}=await f.r.execute(cmd,f.report);await next()
 assert.equal(f.logs.at(-1).code,'lease-bootstrap')
 assert.equal(f.logs.at(-1).chatId,chatId)
 assert.equal(f.logs.at(-1).state,'rejected')
 assert(!JSON.stringify(f.logs).includes(error.message))
 assert.equal(f.launches.length,1)
})
test('scope, invalid title and fresh account changes reject before creation',async()=>{
 const f=fixture(),id=await f.r.refresh()
 assert.equal((await f.r.execute(f.cmd(id,{title:'bad\nname'}),f.report)).state,'rejected')
 assert.equal((await f.r.execute(f.cmd(id,{projectId:'other'}),f.report)).state,'rejected')
 f.change();assert.equal((await f.r.execute(f.cmd(id),f.report)).state,'rejected');assert.equal(f.records.length,0)
})
