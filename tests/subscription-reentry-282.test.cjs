'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const Module=require('node:module'),{randomUUID}=require('node:crypto')
const route=require('../main/route'),release=require('../main/release-contract')
const {SLOT,prepareRecord,makeReentry,resumeReentry,createProOnboarding}=require('../main/pro-onboarding')
const {probeFlexible}=require('../main/proxy-connection-check')
const fixtureKey='synthetic-key'
const pin={id:randomUUID(),country:'DE'},proxy={type:'http',host:'fixture.invalid',port:1234}
const record={version:1,profileId:'primary',status:'done',route:pin.id,observedCountry:'DE',desiredProvider:'codex'}
const oldSettings={licenseKey:fixtureKey,routeEnc:JSON.stringify(proxy),routeRequired:true,assignedRoute:pin,proOnboarding:record,lastVerifiedPlan:'pro'}
const reply={ok:true,license:{plan:'pro',country:'DE',expires_at:'2035-01-01'},proxy,
 route:{protocol:2,id:pin.id,profile_id:'primary',slot:1,bound:true,country:'DE',connection_verified:true}}
const seal=x=>'fixture-sealed:'+Buffer.from(x).toString('base64'),unseal=x=>Buffer.from(x.slice('fixture-sealed:'.length),'base64').toString('utf8')
function setupFixture(stored=oldSettings){
 let settings=structuredClone(stored),handlers={},saves=0,viaCalls=0,directCalls=0,answer=reply,transportFault,control
 const original=Module._load
 Module._load=function(name,...args){if(name==='electron')return {ipcMain:{handle:(channel,f)=>handlers[channel]=f},app:{},shell:{}};return original.call(this,name,...args)}
 let make
 try{delete require.cache[require.resolve('../main/setup')];make=require('../main/setup')}finally{Module._load=original}
 const request=async(p,url,opts)=>{
  viaCalls++;assert.deepEqual(p,proxy)
  assert.equal(JSON.parse(opts.body).route_id,pin.id)
  if(transportFault)throw transportFault
  return {text:async()=>JSON.stringify(answer)}
 }
 const validate=route.licensing({endpoint:'https://fixture.invalid/v1/license/validate',load:()=>settings,deferSave:true,save:()=>assert.fail('automatic write'),enc:x=>x,dec:x=>x,request,
  direct:async()=>{directCalls++;return {text:async()=>JSON.stringify(answer)}}})
 control=make({loadSettings:()=>settings,saveSettings:s=>{settings=structuredClone(s);saves++},validate:key=>validate(key,'fixture-device'),authorize:()=>true,sealReentry:seal,unsealReentry:unseal,
  proOnboarding:{profileId:'primary',regionAdvisory:release.regionAdvisory(require('../package.json').version),verify:async()=>({ok:true,country:'NL',address:'8.8.8.8'}),rename:()=>true}})
 const event={sender:{isDestroyed:()=>true}}
 return {call:(channel,...args)=>handlers[channel](event,...args),get settings(){return settings},get counters(){return {saves,viaCalls,directCalls}},
  answer:x=>answer=x,fault:x=>transportFault=x,control}
}

test('explicit subscription-change clears saved credential, retains sealed reentry; same key only after server validation resumes completed profile',async()=>{
 const f=setupFixture()
 assert.equal((await f.call('setup:license',null)).onboardingRequired,false)
 await f.call('setup:reset')
 assert.equal(f.settings.licenseKey,undefined);assert.equal(f.settings.proOnboarding,undefined)
 assert.equal(JSON.stringify(f.settings.subscriptionReentry).includes(fixtureKey),false)
 assert.deepEqual(f.settings.assignedRoute,pin)
 const snap=structuredClone(f.settings)
 assert.equal((await f.call('setup:license',null)).ok,false)
 assert.deepEqual(f.settings,snap)
 f.fault(new Error('offline synthetic'));const fail=await f.call('setup:license',fixtureKey)
 assert.equal(fail.code,'ROUTE_UNAVAILABLE');assert.equal(fail.retryable,true);assert.deepEqual(f.settings,snap)
 f.fault(Object.assign(new Error('407 fixture'),{code:'PROXY_AUTH_REQUIRED'}));assert.equal((await f.call('setup:license',fixtureKey)).code,'PROXY_AUTH_REQUIRED')
 assert.deepEqual(f.settings,snap)
 f.fault(undefined);f.answer({ok:false,error:'ACCOUNT_CHANGED'})
 assert.equal((await f.call('setup:license',fixtureKey)).code,'ACCOUNT_CHANGED');assert.deepEqual(f.settings,snap)
 for(const error of ['NO_VERIFIED_PROXY','NO_PROXY_AVAILABLE','PRIMARY_INVALID','SECOND_UNVERIFIED','SECOND_INVALID']){
  f.answer({ok:false,error});assert.equal((await f.call('setup:license',fixtureKey)).code,'SERVER_ROUTE_UNAVAILABLE');assert.deepEqual(f.settings,snap)
 }
 f.answer(reply)
 assert.equal((await f.call('setup:license',fixtureKey.toUpperCase())).onboardingRequired,false)
 assert.deepEqual(f.settings.proOnboarding,record);assert.equal(f.settings.subscriptionReentry,undefined)
 assert.deepEqual(f.settings.assignedRoute,pin);assert.equal(f.counters.directCalls,0)
 f.control.clear()
})

test('different key, wrong route, auth required, failed proof or unverified response never restore the completed onboarding',()=>{
 const r=makeReentry(oldSettings,'primary',seal)
 const snapshot={routeEnc:oldSettings.routeEnc,assignedRoute:pin,subscriptionReentry:r}
 const status=(key,response,open=unseal)=>{
  const prior=resumeReentry(snapshot,'primary',key,response,open)
  return prepareRecord({profileId:'primary',plan:'pro',key,prior}).status
 }
 assert.equal(status(fixtureKey,reply),'done')
 for(const [key,response,open] of [
  ['another-key',reply], [fixtureKey,{...reply,route:{...reply.route,id:randomUUID()}}],
  [fixtureKey,{...reply,route:{...reply.route,bound:false}}],
  [fixtureKey,{...reply,route:{...reply.route,health:'auth_required'}}],
  [fixtureKey,{...reply,route:{...reply.route,connection_verified:false}}],
  [fixtureKey,{...reply,license:{plan:'light'}}],[fixtureKey,{ok:false}],
  [fixtureKey,reply,()=>null], [fixtureKey,reply,()=>{throw Error('invalid seal')}]
 ])assert.equal(status(key,response,open),'pending')
 assert.equal(makeReentry({...oldSettings,proOnboarding:{...record,status:'pending'}},'primary',seal),null)
 assert.equal(makeReentry(oldSettings,'primary',()=>null),null)
 assert.equal(resumeReentry({subscriptionReentry:r},'primary',fixtureKey,reply,unseal).proOnboarding,undefined)
})

test('a different computer first activates independently; GeoIP pending profile is advisory only with genuine dual-source proof',async()=>{
 const f=setupFixture({})
 const entered=await f.call('setup:license',fixtureKey)
 assert.equal(entered.ok,true);assert.equal(entered.onboardingRequired,true)
 assert.equal(f.counters.directCalls,1);assert.deepEqual(f.settings.assignedRoute,pin)
 const status=await f.call('setup:pro-onboarding','status')
 assert.equal(status.required,true);assert.equal(status.regionAdvisory,true)
 // The same installation has now persisted its authorized primary route.
 // A transient transport outage after restart cannot cause credential loss
 // or direct fallback; a recovered assigned route resumes normal onboarding.
 const existing=structuredClone(f.settings);f.control.clear()
 f.fault(new Error('synthetic outage after initial activation'))
 assert.equal((await f.call('setup:license',null)).code,'ROUTE_UNAVAILABLE');assert.deepEqual(f.settings,existing)
 assert.equal((await f.call('setup:license','different-fixture-key')).code,'ROUTE_UNAVAILABLE');assert.deepEqual(f.settings,existing)
 f.fault(undefined);assert.equal((await f.call('setup:license',fixtureKey)).onboardingRequired,true)
 assert.equal(f.counters.directCalls,1);assert.deepEqual(f.settings.assignedRoute,pin)
 f.control.clear()
 for(const [version,expected] of [['2.8.2-preview.1',true],['2.8.2',false],['2.8.1-preview.1',false],['2.8.2-preview.2',false]]){
  for(const kind of ['mismatch','egress-conflict','http407','unreachable','auth-required']){
   const license={...reply,route:{...reply.route,health:kind==='auth-required'?'auth_required':'region_mismatch'}}
   const check=createProOnboarding({profileId:'primary',regionAdvisory:release.regionAdvisory(version),current:s=>s===license,load:()=>({}),save:()=>{},rename:()=>true,verify:async(p,{flexible})=>{
    if(!flexible)return kind==='mismatch'?{ok:true,country:'NL'}:{ok:false}
    return probeFlexible(p,{includeAddress:true,request:async(_,endpoint)=>{
     if(kind==='unreachable')throw Error('offline')
     return {status:kind==='http407'?407:200,text:async()=>JSON.stringify({success:true,ip:kind==='egress-conflict'&&endpoint.includes('ipwho')?'9.9.9.9':'8.8.8.8',country:'NL',country_code:'NL'})}
    }})
   }})
   check.bind(license,{version:1,profileId:'primary',status:'pending'})
   const proof=await check.checkRoute({slotId:SLOT})
   assert.equal(proof.ok,expected&&kind==='mismatch',version+' '+kind)
   assert.equal(JSON.stringify(proof).includes('8.8.8.8'),false)
  }
 }
})
