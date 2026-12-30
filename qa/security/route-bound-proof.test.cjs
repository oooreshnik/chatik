'use strict'
// Independent security checks, synthetic route and execute callbacks only.
const test=require('node:test'),assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {createProfileOnboarding}=require('../../main/new-profile-onboarding')
const {SLOT}=require('../../main/pro-onboarding')
function wizard({badExit=false,changedPassword=false}={}){
 const primary={ok:true,license:{plan:'pro',country:'DE',expires_at:'2035-01-01'},proxy:{type:'http',host:'primary.invalid',port:1234,login:'p',password:'synthetic-a'},route:{protocol:2,id:randomUUID(),country:'DE',slot:1,bound:true,profile_id:'primary'}}
 const second={type:'http',host:'second.invalid',port:1234,login:'s',password:'synthetic-b'},routeId=randomUUID()
 let bound=false,created=0,probes=0,store={}
 const w=createProfileOnboarding({session:()=>primary,authorized:()=>true,load:()=>store,save:s=>store=s,
  routeRequest:async cmd=>{
   if(cmd.action==='bind')bound=true
   return {...primary,proxy:{...second,password:bound&&changedPassword?'changed':second.password},route:{protocol:2,id:routeId,country:'DE',slot:2,bound,profile_id:cmd.profileId}}
  },
  verify:async p=>{probes++;return {ok:true,country:'DE',address:p.host===primary.proxy.host||bound&&badExit?'192.0.2.1':'192.0.2.2'}},
  create:data=>{created++;return data}})
 const run=async()=>{
  const {draftId}=await w.handle('create:start')
  const offer=await w.handle('create:routes',{draftId});assert.equal(offer.assigned.length,1)
  const {proofId}=await w.handle('create:verify',{draftId,slotId:SLOT});assert.ok(proofId)
  return w.handle('create:complete',{draftId,slotId:SLOT,proofId,provider:'codex',name:'Test secondary',confirmed:true})
 }
 return {run,counts:()=>({created,probes,store})}
}
test('bound route with changed actual exit cannot create a profile',async()=>{
 const x=wizard({badExit:true});await assert.rejects(x.run());assert.equal(x.counts().created,0)
})
test('bound route with changed password cannot silently inherit prior proof',async()=>{
 const x=wizard({changedPassword:true})
 try{await x.run()}catch{assert.equal(x.counts().created,0);return}
 // Accept only if both actual bound and primary routes were freshly checked.
 assert.ok(x.counts().probes>=4)
})
test('valid bound route rechecks actual exits before local commit',async()=>{
 const x=wizard();const r=await x.run();assert.ok(r.ok);assert.equal(x.counts().created,1);assert.ok(x.counts().probes>=4)
 assert.equal(x.counts().store.pendingProfileRoute,undefined)
})
