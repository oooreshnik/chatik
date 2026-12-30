'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createProfileOnboarding}=require('../main/new-profile-onboarding'),{SLOT}=require('../main/pro-onboarding')
function fixture(){
 const license={ok:true,license:{plan:'pro',expires_at:'2032-01-01'},proxy:{type:'http',host:'primary.invalid',port:1234,login:'fixture',password:'one'}}
 const routes=require('./fixture-routes-22.cjs')(license,'DE')
 let mode='normal',bound=false,created=[],settings={},authorization=true,checks=0
 const ctl=createProfileOnboarding({session:()=>license,authorized:()=>authorization,create:a=>(created.push(a),a),canCreate:id=>!created.some(x=>x.id===id),load:()=>settings,save:s=>settings=s,inspectEnvironment:()=>({version:1,providers:[]}),
 routeRequest:async cmd=>{const x=await routes.routeRequest(cmd);if(cmd.action==='bind'){bound=true;if(mode==='password')return {...x,proxy:{...x.proxy,password:'changed'}}}return x},
 verify:async proxy=>{
  const result=await routes.verify(proxy)
  if(proxy!==license.proxy){checks++;if(bound&&mode==='duplicate')return {...result,address:'::ffff:192.0.2.1'};if(bound&&mode==='region')return {...result,country:'US'};if(bound&&mode==='auth')authorization=false}
  return result
 }})
 return {ctl,created,settings:()=>settings,checks:()=>checks,set:x=>mode=x,retry:()=>{bound=false;authorization=true;mode='normal'}}
}
async function prepare(f){const a=await f.ctl.handle('create:start'),d=await f.ctl.handle('create:routes',a),proof=await f.ctl.handle('create:verify',{draftId:d.draftId,slotId:SLOT});assert.equal(proof.ok,true);return {d,proof}}
const complete=(f,d,proof)=>f.ctl.handle('create:complete',{draftId:d.draftId,slotId:SLOT,proofId:proof.proofId,name:'New workspace',identity:{version:1,mascot:'orbit',accent:'mint',theme:'dark'},provider:'codex',confirmed:true})
for(const mode of ['password','duplicate','region','auth'])test('post-bind '+mode+' denies registry creation, recovery ID preserved',async()=>{
 const f=fixture(),{d,proof}=await prepare(f);f.set(mode)
 await assert.rejects(complete(f,d,proof));assert.equal(f.created.length,0);const marker=f.settings().pendingProfileRoute;assert(marker?.profileId)
 if(mode!=='password')assert.equal(f.checks(),2,'actual second exit verified after binding')
 f.retry();await f.ctl.handle('create:cancel',{draftId:d.draftId})
 const again=await prepare(f),result=await complete(f,again.d,again.proof)
 assert.equal(result.profile.id,marker.profileId);assert.equal(f.created.length,1);assert.equal(f.settings().pendingProfileRoute,undefined)
})
