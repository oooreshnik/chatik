import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {canCompleteConnection} from '../renderer/proxy-onboarding-view.mjs'
const require=createRequire(import.meta.url),{probeFlexible,probeProxy}=require('../main/proxy-connection-check'),{createProfileOnboarding}=require('../main/new-profile-onboarding'),{SLOT}=require('../main/pro-onboarding'),{region,switches}=require('../main/region')
const proxy={type:'http',host:'fixture.invalid',port:1234}
const response=data=>({status:200,text:async()=>JSON.stringify(data)})
test('dual source proof same IP regardless unknown country, strict unchanged; HTTP 407 and IP disagreement denied',async()=>{
 const req=async(_p,url)=>response(url.includes('ipwho.is')?{success:true,ip:'8.8.8.8',country_code:'NL'}:{ip:'8.8.8.8',country:'DE'})
 const p=await probeFlexible(proxy,{request:req,includeAddress:true});assert.equal(p.ok,true);assert.equal(p.country,null);assert.equal(p.address,'8.8.8.8')
 assert.equal((await probeProxy(proxy,{request:async()=>response({ip:'8.8.8.8'})})).ok,false)
 const conflict=await probeFlexible(proxy,{request:async(_p,url)=>response(url.includes('ipwho.is')?{success:true,ip:'9.9.9.9',country_code:'NL'}:{ip:'8.8.8.8',country:'DE'})});assert.equal(conflict.ok,false)
 const auth=await probeFlexible(proxy,{request:async(_p,url)=>{if(url.includes('ipwho.is'))throw Object.assign(Error(),{code:'PROXY_AUTH_REQUIRED'});return response({ip:'8.8.8.8',country:'DE'})}});assert.equal(auth.httpStatus,407)
})
test('actual controller capability-gated flexible offer bind requires explicit warning confirmation, separate proof and policy persistence',async()=>{
 const license={ok:true,license:{plan:'pro',expires_at:'2032-01-01'},proxy},routes=require('./fixture-routes-22.cjs')(license,'DE');license.route.flexible_secondary_available=true
 let created=[],settings={},cmds=[],country=null,conflict=false,bound=false
 const ctl=createProfileOnboarding({session:()=>license,authorized:()=>true,create:a=>(created.push(a),a),load:()=>settings,save:s=>settings=s,canCreate:()=>true,
 routeRequest:async cmd=>{cmds.push(cmd);const x=await routes.routeRequest(cmd);if(!x.ok)return x;if(cmd.action==='bind')bound=true;return {...x,route:{...x.route,region_policy:'flexible',connection_verified:true,geo_status:'country_conflict',health:'region_mismatch'}}},
 verify:async(p,opts)=>{const x=await routes.verify(p);assert.equal(opts.flexible,true);return p===license.proxy?x:{...x,country,address:conflict?'192.0.2.1':x.address}}})
 const d=await ctl.handle('create:routes',await ctl.handle('create:start'));assert.equal(cmds[0].region_policy,'flexible');assert.equal(d.assigned[0].regionPolicy,'flexible')
 const v=()=>ctl.handle('create:verify',{draftId:d.draftId,slotId:SLOT})
 conflict=true;assert.equal((await v()).ok,false);conflict=false;let r=await v();assert.equal(r.status,'connected-region-unconfirmed');assert.equal(r.observedCountry,null);assert.equal(canCompleteConnection(r,'DE'),true)
 const args={draftId:d.draftId,slotId:SLOT,proofId:r.proofId,name:'New workspace',identity:{version:1,mascot:'orbit',accent:'mint',theme:'dark'},provider:'codex',confirmed:true}
 await assert.rejects(ctl.handle('create:complete',args));assert.equal(cmds.length,1);assert.equal(created.length,0)
 const done=await ctl.handle('create:complete',{...args,acceptRegionWarning:true});assert.equal(done.ok,true);assert.equal(cmds[1].accept_region_warning,true);assert.equal(created[0].routeBinding.region_policy,'flexible');assert.equal(created.length,1)
})
test('legacy browser strict unchanged, flexible uses OS/browser default without geographic override flags',()=>{
 const old=region({locale:'de-DE',timezone:'Europe/Berlin'});assert.equal(old.locale,'de-DE');assert(switches(old).some(x=>x.startsWith('--lang=')))
 const flexible=region({routePolicy:'flexible',locale:'de-DE',timezone:'Europe/Berlin'});assert.equal(flexible,null);assert.deepEqual(switches(flexible),['--remote-debugging-pipe'])
})
