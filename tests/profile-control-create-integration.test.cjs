'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {createProfileCommandBroker}=require('../main/profile-command-broker'),{createProfileCommandReceiver}=require('../main/profile-command-receiver')
const next=()=>new Promise(r=>setImmediate(r))
test('signed create-chat broker receipt binds the generated ID once and optional launch is truthful',async t=>{
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-create-broker-'));t.after(()=>{const q=fs.realpathSync.native(base),tmp=fs.realpathSync.native(os.tmpdir());if(path.dirname(q)===tmp&&path.basename(q).startsWith('chatik-create-broker-'))fs.rmSync(q,{recursive:true,force:true})})
 const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString('utf8')}
 // Fixture transport only: broker signature checks still execute; no real userData.
 const A='primary',B=crypto.randomUUID(),profiles=()=>[A,B].map(id=>({id,status:'active',running:true})),homes=[path.join(base,'a'),path.join(base,'b')];homes.forEach(p=>fs.mkdirSync(p))
 const project='project-b',root='fixture-private',records=[],launches=[]
 const r=createProfileCommandReceiver({profileId:B,available:()=>true,prove:async()=>'proof-b',resolve:cmd=>{
  if(cmd.projectId!==project)return null
  const p={projectId:project,root,provider:'codex',busy:false,access:cmd.access}
  if(cmd.kind==='create-chat')return {...p,chatId:null,canCreate:true,stamp:'project-stamp'}
  const c=records.find(c=>c.chatId===cmd.chatId);return c&&{...p,...c,stamp:c.chatId}
 },createChat:async(cmd)=>{const c={chatId:crypto.randomUUID(),projectId:project,root,access:cmd.access,title:cmd.title};records.push(c);return c},launch:async(cmd,t,turnId)=>{
  launches.push(t.chatId);if(cmd.prompt==='FAIL')throw Error('mock launch refused');r.event({kind:'agent-work',phase:'start',chatId:t.chatId,turnId});return {state:'finished',code:'completed'}
 },control:async()=>({state:'finished'})})
 const source=createProfileCommandBroker({base,home:homes[0],profileId:A,safe,transportSafe:safe,profiles,authorized:()=>true,identity:()=> 'source-proof',describe:()=>({projects:[],busy:false}),execute:()=>{throw Error('not receiver')}})
 const target=createProfileCommandBroker({base,home:homes[1],profileId:B,safe,transportSafe:safe,profiles,authorized:()=>true,identity:r.identity,describe:()=>({busy:false,projects:[{projectId:project,name:'Fixture project',canCreate:true,createAccess:['read','write'],chats:records.map(c=>({chatId:c.chatId,title:c.title,access:c.access,status:'idle',canStart:true}))}]}),execute:r.execute})
 await r.refresh();source.configure({enabled:true,senders:[]});target.configure({enabled:true,senders:[A]});source.heartbeat();target.heartbeat()
 const intent=(title,prompt)=>{const d=source.targets()[0];return {targetProfileId:B,targetEpoch:d.epoch,identity:d.identity,projectId:project,chatId:null,kind:'create-chat',access:'write',title,...(prompt?{prompt}:{})}}
 const send=async(title,prompt)=>{const cmd=source.submit(intent(title,prompt),{confirmed:true});await target.poll();await next();await next();return {cmd,result:source.status(cmd.commandId)}}
 const only=await send('Chat only');assert.equal(only.result.state,'finished');assert.equal(only.result.code,'chat-created');assert.equal(only.result.chatId,records[0].chatId);assert.equal(launches.length,0)
 target.heartbeat()
 const ok=await send('Chat and task','MOCK');assert.equal(ok.result.state,'finished');assert.equal(ok.result.code,'completed');assert.equal(ok.result.chatId,records[1].chatId);assert.equal(launches[0],records[1].chatId)
 target.heartbeat()
 const fail=await send('Retained chat','FAIL');assert.equal(fail.result.state,'rejected');assert.equal(fail.result.code,'chat-created-start-rejected');assert.equal(fail.result.chatId,records[2].chatId);assert.equal(records.length,3)
 source.close();target.close()
})
