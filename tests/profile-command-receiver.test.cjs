'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createProfileCommandReceiver}=require('../main/profile-command-receiver')
const next=()=>new Promise(r=>setImmediate(r))
function mk(profileId,root){
 let account='provider-account-'+profileId,current=true,busy=false,turn,started=[],proofs=0
 const r=createProfileCommandReceiver({profileId,available:()=>current,prove:async()=>{proofs++;return account},resolve:cmd=>cmd.projectId==='project-'+profileId&&cmd.chatId==='chat-'+profileId?{root,stamp:root,projectId:cmd.projectId,chatId:cmd.chatId,access:'write',provider:'codex',busy,active:!!turn,turnId:turn}:null,launch:async(cmd,t,id)=>{busy=true;turn=id;started.push({cmd,t,id});r.event({kind:'agent-work',phase:'start',chatId:t.chatId,turnId:id});return new Promise(f=>{r.finish=()=>{busy=false;r.event({kind:'agent-work',phase:'end',chatId:t.chatId,turnId:id,status:'completed'});turn=null;f({state:'finished',code:'provider-completed'})}})},control:async(cmd)=>{assert.equal(cmd.turnId,turn);return {state:'accepted',code:'stop-requested'}}})
 const command=(identity,extra={})=>({targetProfileId:profileId,projectId:'project-'+profileId,chatId:'chat-'+profileId,identity,kind:'start',access:'write',prompt:'safe fixture',...extra})
 return {r,command,started,change:()=>account+='-changed',lock:()=>{current=false;r.clear()},proofs:()=>proofs}
}
test('two target profiles dispatch independently with real event receipts',async()=>{
 const A=mk('A','isolated-a'),B=mk('B','isolated-b'),logsA=[],logsB=[]
 const ai=await A.r.refresh(),bi=await B.r.refresh();assert.notEqual(ai,bi)
 assert.notEqual(ai,'provider-account-A');assert(A.r.matchesProof('provider-account-A',ai));assert(!A.r.matchesProof('different-account',ai))
 const a=await A.r.execute(A.command(ai),x=>logsA.push(x)),b=await B.r.execute(B.command(bi),x=>logsB.push(x))
 assert.equal(a.state,'accepted');assert.equal(b.state,'accepted');await next()
 assert.equal(logsA[0].state,'started');assert.equal(logsB[0].state,'started')
 assert.equal(A.started[0].t.root,'isolated-a');assert.equal(B.started[0].t.root,'isolated-b')
 assert.notEqual(a.turnId,b.turnId);assert.equal(A.proofs(),2)
 const stopLogs=[];const stop=await A.r.execute(A.command(ai,{kind:'stop',access:'read',turnId:a.turnId,prompt:undefined}),x=>stopLogs.push(x))
 assert.equal(stop.state,'accepted');assert.equal(B.started.length,1)
 A.r.finish();B.r.finish();await next();assert.equal(logsA.at(-1).state,'finished');assert.equal(logsB.at(-1).state,'finished');assert.equal(stopLogs[0].code,'task-ended')
})
test('scope, access, account changes and locked profiles fail closed',async()=>{
 const A=mk('A','a'),ai=await A.r.refresh()
 assert.equal((await A.r.execute(A.command(ai,{chatId:'wrong'}),()=>{})).state,'rejected')
 assert.equal((await A.r.execute(A.command(ai,{access:'read'}),()=>{})).state,'rejected')
 A.change();assert.equal((await A.r.execute(A.command(ai),()=>{})).state,'rejected')
 assert.equal(A.started.length,0);assert.notEqual(A.r.identity(),ai);A.lock();assert.equal(A.r.identity(),null)
})
