import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {createRequire} from 'node:module'
import {countryPresentation,connectionPresentation,canCompleteConnection,routeFacts,providerHealthPresentation} from '../renderer/proxy-onboarding-view.mjs'
const require=createRequire(import.meta.url),{probeProxy}=require('../main/proxy-connection-check'),{country}=require('../main/geo-country'),{createProfileOnboarding}=require('../main/new-profile-onboarding'),{SLOT}=require('../main/pro-onboarding')
const proxy={type:'http',host:'fixture.invalid',port:1234,login:'only-fixture',password:'only-fixture'}
test('actual CONNECT 407 is typed and blocked, no direct fallback',async()=>{
 let calls=0
 const server=http.createServer()
 server.on('connect',(_r,socket)=>{calls++;socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')})
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 try{
  const result=await probeProxy({...proxy,host:'127.0.0.1',port:server.address().port})
  assert.equal(result.ok,false);assert.equal(result.reason,'proxy-auth-required');assert.equal(result.httpStatus,407);assert.equal(calls,1)
  assert(!JSON.stringify(result).includes('only-fixture'));assert.match(connectionPresentation({...result,status:'unavailable'}).title,/407/)
 }finally{await new Promise(r=>server.close(r))}
})
test('unknown or pseudo ISO countries, mismatch, expired proof and 407 never authorize UI',()=>{
 const now=Date.now(),good={ok:true,status:'verified',proofId:'p',expiresAt:now+10000,observedCountry:'DE',expectedCountry:'DE'}
 assert.equal(canCompleteConnection(good,'DE',now),true)
 for(const x of [{...good,observedCountry:'NL'},{...good,observedCountry:'ZZ'},{...good,observedCountry:'EU',expectedCountry:'EU'},{...good,expectedCountry:null},{...good,httpStatus:407},{...good,expiresAt:now},{...good,ok:false}])assert.equal(canCompleteConnection(x,'DE',now),false)
 assert.equal(country('AA'),null);assert.equal(country('EU'),null);assert.equal(country('DE'),'DE');assert.equal(countryPresentation('AA').code,null)
 assert.equal(connectionPresentation({...good,expectedCountry:null}).tone,'error')
 const facts=routeFacts({health:{status:'verified'},assigned:{country:'DE',number:2},observation:{status:'unavailable',httpStatus:407}})
 assert.deepEqual(facts.map(x=>x.label),['Статус провайдера','Серверное назначение','Наблюдаемый GeoIP'])
 assert.match(facts[0].value,/Сервер сообщил/);assert.match(facts[1].value,/Германия/);assert.match(facts[2].value,/не подтверждена/)
 assert.equal(providerHealthPresentation({status:'constructor',checkedAt:1}).status,'unknown')
 assert(!JSON.stringify(routeFacts({health:{status:'<secret>',password:'private'},assigned:{country:'DE',proxy:'private'}})).includes('private'))
})
test('main wizard optional provider diagnostics and actual region proof remain separate; failed bound verification revokes exact proof',async()=>{
 const license={ok:true,license:{plan:'pro',expires_at:'2032-01-01'},proxy},routes=require('./fixture-routes-22.cjs')(license,'DE')
 let mode='unknown',bound=false,created=[],settings={}
 const ctl=createProfileOnboarding({session:()=>license,authorized:()=>true,create:a=>(created.push(a),a),canCreate:()=>true,load:()=>settings,save:s=>settings=s,inspectEnvironment:()=>({version:1,providers:[]}),
 routeRequest:async cmd=>{const x=await routes.routeRequest(cmd);if(cmd.action==='bind')bound=true;return {...x,route:{...x.route,health:'verified',healthCheckedAt:Date.now(),untrusted:'do-not-render'}}},
 verify:async p=>{const x=await routes.verify(p);if(p===license.proxy)return x;if(mode==='unknown')return {...x,country:'AA'};if(bound&&mode==='407')return {ok:false,reason:'proxy-auth-required',httpStatus:407};return x}})
 const d=await ctl.handle('create:routes',await ctl.handle('create:start'))
 assert.equal(d.assigned[0].providerHealth.status,'verified');assert.equal(d.assigned[0].country,'DE');assert(!JSON.stringify(d).includes('do-not-render'))
 const verify=()=>ctl.handle('create:verify',{draftId:d.draftId,slotId:SLOT})
 let result=await verify();assert.equal(result.ok,false);assert.equal(result.observedCountry,null)
 mode='normal';result=await verify();assert.equal(result.ok,true)
 const args={draftId:d.draftId,slotId:SLOT,proofId:result.proofId,name:'New workspace',identity:{version:1,mascot:'orbit',accent:'mint',theme:'dark'},provider:'codex',confirmed:true}
 mode='407';await assert.rejects(ctl.handle('create:complete',args));assert.equal(created.length,0);assert(settings.pendingProfileRoute)
 const status=await ctl.handle('create:status',{draftId:d.draftId});assert.equal(status.proof,null);assert.equal(status.connection.httpStatus,407);assert.equal(status.connection.expectedCountry,'DE')
 await assert.rejects(ctl.handle('create:complete',args));assert.equal(created.length,0)
})

test('explicit negative provider diagnostic blocks proof despite matching observed GeoIP; absent health remains compatible',async()=>{
 const {createProOnboarding}=require('../main/pro-onboarding')
 for(const health of ['auth_required','region_mismatch',undefined]){
  const license={license:{plan:'pro',country:'NL'},proxy,route:{id:'fixture',health}},wizard=createProOnboarding({profileId:'primary',load:()=>({}),save:()=>{},rename:()=>true,current:s=>s===license,verify:async()=>({ok:true,country:'NL'})})
  wizard.bind(license,{version:1,profileId:'primary',status:'pending'})
  const result=await wizard.checkRoute({slotId:SLOT})
  if(health){assert.equal(result.ok,false);assert.equal(result.geoipConfirmed,true);assert.equal(result.observedCountry,'NL');assert.equal(wizard.status().proof,null)}
  else{assert.equal(result.ok,true);assert(result.proofId)}
 }
})
