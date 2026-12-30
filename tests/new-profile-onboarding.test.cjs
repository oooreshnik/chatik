'use strict'
const assert=require('node:assert/strict')
const {createProfileOnboarding}=require('../main/new-profile-onboarding')
const {SLOT}=require('../main/pro-onboarding')
async function run(){
 let now=1000,authorized=true,license={ok:true,license:{expires_at:'2032-01-01',plan:'pro',country:'DE'},profile:{country_name:'Germany'},proxy:{type:'http',host:'fixture.example',port:1234,login:'factory-private',password:'factory-private'}},created=[],verifyCount=0,outcome={ok:true,country:'DE'}
 const fixture=require('./fixture-routes-22.cjs')(license,'DE')
 let mode='ok',settings={},bound
 const draft=createProfileOnboarding({load:()=>settings,save:s=>settings=s,routeRequest:async cmd=>{
  if(mode==='missing')return {ok:false,error:'NO_SECOND'}
  const result=await fixture.routeRequest(cmd)
  if(mode==='duplicate')return {...result,proxy:license.proxy}
  if(mode==='legacy')return license
  if(cmd.action==='bind')bound=cmd.profileId
  return result
 },session:()=>license,authorized:()=>authorized,create:a=>{created.push(a);return {id:String(created.length),...a}},verify:async route=>{if(route===license.proxy)return fixture.verify(route);assert.equal(route.host,'second.invalid');verifyCount++;return {...await outcome,address:mode==='one-ip'?'::ffff:192.0.2.1':'192.0.2.2'}},inspectEnvironment:()=>({version:1,providers:[]}),now:()=>now})
 const start=async()=>draft.handle('create:routes',await draft.handle('create:start')),identity={version:1,mascot:'orbit',accent:'mint',theme:'dark'},complete=(d,p,extra={})=>draft.handle('create:complete',{draftId:d.draftId,slotId:SLOT,proofId:p?.proofId,name:'New workspace',identity,provider:'codex',confirmed:true,...extra}),verify=d=>draft.handle('create:verify',{draftId:d.draftId,slotId:SLOT})
 for(mode of ['missing','duplicate','legacy']){
  const denied=await start();assert.equal(denied.assigned.length,0);assert.match(denied.routeError,/поддержку/);await assert.rejects(verify(denied))
 }
 mode='one-ip';assert.equal((await verify(await start())).reason,'duplicate-address')
 mode='ok';let d=await start(); assert.equal(d.required,true);assert.equal(d.creation,true);assert.equal(d.sharedAssignedRoute,false);assert.equal(d.assigned[0].number,2);assert.equal(created.length,0);assert(!JSON.stringify(d).includes('factory-private'))
 await assert.rejects(complete(d,null));assert.equal(created.length,0)
 let p=await verify(d);assert.equal(p.ok,true);await assert.rejects(complete(d,p,{confirmed:false}));assert.equal(created.length,0)
 await draft.handle('create:cancel',{draftId:d.draftId});await assert.rejects(complete(d,p));assert.equal(created.length,0)
 d=await start();outcome={ok:true,country:'US'};assert.equal((await verify(d)).status,'region-mismatch')
 outcome={ok:true,country:'DE'};p=await verify(d);now+=120001;await assert.rejects(complete(d,p));assert.equal(created.length,0)
 d=await start();p=await verify(d);license={...license};await assert.rejects(complete(d,p));assert.equal(created.length,0)
 d=await start();p=await verify(d);authorized=false;await assert.rejects(complete(d,p));await assert.rejects(start());assert.equal(created.length,0)
 authorized=true;d=await start();let release;outcome=new Promise(r=>release=r);const old=verify(d);await draft.handle('create:cancel',{draftId:d.draftId});release({ok:true,country:'DE'});await assert.rejects(old)
 d=await start();outcome={ok:true,country:'DE'};p=await verify(d);const [result,rejected]=await Promise.all([complete(d,p),assert.rejects(complete(d,p))]);assert.equal(bound,result.profile.id);assert.equal(settings.pendingProfileRoute,undefined);assert.equal(result.ok,true);assert.equal(result.profile.name,'New workspace');assert.equal(result.profile.desiredProvider,'codex');assert.deepEqual(result.profile.identity,identity);assert.equal(created.length,1);await assert.rejects(complete(d,p));assert.equal(created.length,1)
 console.log('PASS new profile wizard: no create on start/verify, private route, explicit confirm, cancel, expiry, mismatch, reauthorization, late verification, exact one-time creation and selected identity/provider')
}
run().catch(e=>{console.error(e);process.exitCode=1})
