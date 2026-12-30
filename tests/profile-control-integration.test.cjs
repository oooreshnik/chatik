'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {createProfileCommandBroker,createRootLease}=require('../main/profile-command-broker')
const {createProfileCommandReceiver}=require('../main/profile-command-receiver')
const next=()=>new Promise(r=>setImmediate(r))
test('signed broker dispatches two profile receivers concurrently, scoped control and overlapping-root guard',async t=>{
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-control-integration-'))
 t.after(()=>{const q=fs.realpathSync.native(base),tmp=fs.realpathSync.native(os.tmpdir());if(path.dirname(q)===tmp&&path.basename(q).startsWith('chatik-control-integration-'))fs.rmSync(q,{recursive:true,force:true})})
 const key=crypto.randomBytes(32),safe={isEncryptionAvailable:()=>true,encryptString(text){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv),body=Buffer.concat([c.update(text,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),body])},decryptString(bytes){const d=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));d.setAuthTag(bytes.subarray(12,28));return Buffer.concat([d.update(bytes.subarray(28)),d.final()]).toString('utf8')}}
 const ids=['primary',crypto.randomUUID(),crypto.randomUUID()],profiles=()=>ids.map(id=>({id,status:'active',running:true}))
 const home=id=>{const p=path.join(base,id);fs.mkdirSync(p);return p}
 const make=(id,n,root)=>{
  const pid='project-'+n,cid='chat-'+n,acquire=createRootLease({base,safe,transportSafe:safe,profileId:id,authorized:()=>true})
  let turn=null,finish=null,release=null,launches=0
  const receiver=createProfileCommandReceiver({profileId:id,available:()=>true,prove:async()=>('account-'+n),resolve:cmd=>cmd.projectId===pid&&cmd.chatId===cid?{projectId:pid,chatId:cid,root,stamp:root,access:'write',provider:'codex',busy:!!turn,active:!!turn,turnId:turn}:null,launch:async(cmd,target,idTurn)=>{
   release=acquire({canonicalRoot:target.root,profileId:id,kind:'send',readonly:false});turn=idTurn;launches++
   receiver.event({kind:'agent-work',phase:'start',turnId:turn,chatId:cid})
   try{const result=await new Promise(f=>{finish=f});receiver.event({kind:'agent-work',phase:'end',chatId:cid,turnId:turn,status:result.code==='cancelled'?'cancelled':'completed'});return result}finally{release();turn=null;finish=null}
  },control:async cmd=>{assert.equal(cmd.turnId,turn);if(cmd.kind==='stop'){finish({state:'finished',code:'cancelled'});return {state:'accepted',code:'stop-requested'}}return {state:'finished',code:'steer-delivered'}}})
  const broker=createProfileCommandBroker({base,home:home(id),profileId:id,safe,transportSafe:safe,profiles,authorized:()=>true,identity:receiver.identity,describe:()=>({projects:[{projectId:pid,name:'Project '+n,chats:[{chatId:cid,title:'Chat '+n,access:'write',status:turn?'working':'idle',canStart:!turn,canSteer:false,canStop:!!turn,...(turn?{turnId:turn}:{})}]}],busy:!!turn}),execute:receiver.execute})
  return {id,pid,cid,receiver,broker,get root(){return root},set root(v){root=v},get turn(){return turn},get launches(){return launches},finish:()=>finish({state:'finished',code:'completed'})}
 }
 const ra=path.join(base,'work-a'),rb=path.join(base,'work-b');fs.mkdirSync(ra);fs.mkdirSync(rb)
 const A=make(ids[1],'a',ra),B=make(ids[2],'b',rb)
 const source=createProfileCommandBroker({base,home:home(ids[0]),profileId:ids[0],safe,transportSafe:safe,profiles,authorized:()=>true,identity:()=> 'source-session',describe:()=>({projects:[],busy:false}),execute:()=>{throw Error('not a receiver')}})
 await A.receiver.refresh();await B.receiver.refresh()
 source.configure({enabled:true,senders:[]});A.broker.configure({enabled:true,senders:[ids[0]]});B.broker.configure({enabled:true,senders:[ids[0]]})
 source.heartbeat();A.broker.heartbeat();B.broker.heartbeat()
 const payload=(r,extra={})=>{const p=source.targets().find(t=>t.profileId===r.id);assert(p);return {targetProfileId:r.id,targetEpoch:p.epoch,identity:p.identity,projectId:r.pid,chatId:r.cid,kind:'start',access:'write',prompt:'Mock fixture only',...extra}}
 const startA=source.submit(payload(A),{confirmed:true}),startB=source.submit(payload(B),{confirmed:true})
 assert.equal(startA.state,'queued');assert.equal(startB.state,'queued')
 await Promise.all([A.broker.poll(),B.broker.poll()]);await next();await next()
 assert.equal(source.status(startA.commandId).state,'started');assert.equal(source.status(startB.commandId).state,'started')
 assert.equal(A.launches,1);assert.equal(B.launches,1);assert.notEqual(A.turn,B.turn)
 A.broker.heartbeat();B.broker.heartbeat()
 const stopA=payload(A,{kind:'stop',access:'read',turnId:A.turn});delete stopA.prompt
 const stop=source.submit(stopA,{confirmed:true});await A.broker.poll();await next();await next()
 assert.equal(source.status(startA.commandId).state,'finished');assert.equal(source.status(stop.commandId).state,'finished');assert.equal(source.status(stop.commandId).code,'stop-confirmed')
 assert.equal(source.status(startB.commandId).state,'started');B.finish();await next();await next()
 assert.equal(source.status(startB.commandId).state,'finished')
 A.broker.heartbeat();B.broker.heartbeat();B.root=ra
 const c1=source.submit(payload(A),{confirmed:true}),c2=source.submit(payload(B),{confirmed:true})
 await A.broker.poll();await next();await next();await B.broker.poll();await next();await next()
 assert.equal(source.status(c1.commandId).state,'started');assert.equal(source.status(c2.commandId).state,'rejected');assert.equal(B.launches,1)
 A.finish();await next()
 source.close();A.broker.close();B.broker.close()
})
