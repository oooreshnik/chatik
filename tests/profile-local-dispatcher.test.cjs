'use strict'
const assert=require('node:assert/strict')
const {createLocalDispatcher}=require('../main/profile-local-dispatcher')
const wait=()=>new Promise(r=>setImmediate(r))
async function main(){
 let auth=true,scope='root-A',busy=false,active=false,called=[],done=null
 const snapshot=()=>({scopeKey:scope,busy,projects:[{projectId:'p',canCreate:!busy,createAccess:busy?[]:['read','write'],chats:[{chatId:'c',access:'read',canStart:!busy&&!active,canSteer:active,canStop:active,...(active?{turnId:'turn'}:{})}]}]})
 const b=createLocalDispatcher({profileId:'primary',snapshot,authorized:()=>auth,execute:async(i,{guard,report})=>{assert(guard());called.push(i.kind);report('accepted','local-accepted');if(done)await done;return {state:'finished',code:'completed'}}})
 const intent=(k='start')=>{let t=b.target();return {targetProfileId:t.profileId,targetEpoch:t.epoch,identity:t.identity,projectId:'p',chatId:k==='create-chat'?null:'c',kind:k,access:'read',...(k==='start'||k==='steer'?{prompt:'test'}:{}),...(k==='create-chat'?{title:'new'}:{}),...(['stop','steer'].includes(k)?{turnId:'turn'}:{})}}
 let i=intent();assert.throws(()=>b.submit(i));assert.throws(()=>b.submit({...i,targetProfileId:'other'},{confirmed:true}));assert.throws(()=>b.submit({...i,access:'write'},{confirmed:true}));assert.equal(called.length,0)
 let first=b.submit(i,{confirmed:true});assert.equal(first.state,'queued');assert(b.target().busy);assert.throws(()=>b.submit(i,{confirmed:true}));await wait();assert.equal(b.status(first.commandId).state,'finished');assert.deepEqual(called,['start'])
 scope='root-B';assert.throws(()=>b.submit(i,{confirmed:true}));i=intent('create-chat');assert.throws(()=>b.submit({...i,title:'x'.repeat(66)},{confirmed:true}));let c=b.submit(i,{confirmed:true});await wait();assert.equal(b.status(c.commandId).state,'finished')
 active=true;i=intent('steer');assert.throws(()=>b.submit({...i,turnId:'old'},{confirmed:true}));b.submit(i,{confirmed:true});await wait();b.submit(intent('stop'),{confirmed:true});await wait();assert.deepEqual(called,['start','create-chat','steer','stop'])
 active=false;i=intent();auth=false;assert.equal(b.target(),null);assert.throws(()=>b.submit(i,{confirmed:true}));auth=true;assert.throws(()=>b.submit(i,{confirmed:true}));i=intent();let x=b.submit(i,{confirmed:true});b.clear();await wait();assert.equal(b.status(x.commandId),null);assert.equal(called.length,4)
 console.log('PASS current-window command scope/confirmation/receipt, expired epoch, busy/active and revoked auth; no peer ACL or provider')
}
main().catch(e=>{console.error(e);process.exitCode=1})
