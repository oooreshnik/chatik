'use strict'
const assert=require('node:assert/strict')
const {prepareRecord,createProOnboarding,SLOT}=require('../main/pro-onboarding')
async function run(){
 const common={profileId:'primary',plan:'pro',now:1}
 const pending=prepareRecord({...common,stored:false,key:'new',prior:{}})
 assert.equal(pending.status,'pending');assert.equal(prepareRecord({...common,stored:true,key:'new',prior:{licenseKey:'new',proOnboarding:pending,lastVerifiedPlan:'pro'}}).status,'pending')
 assert.equal(prepareRecord({...common,stored:true,key:'old',prior:{licenseKey:'old'}}).status,'legacy')
 assert.equal(prepareRecord({...common,stored:true,key:'old',prior:{licenseKey:'old',lastVerifiedPlan:'light'}}).status,'pending')
 assert.equal(prepareRecord({...common,stored:false,key:'other',prior:{licenseKey:'old',proOnboarding:{...pending,status:'done'}}}).status,'pending')
 assert.equal(prepareRecord({...common,secondary:true,key:'new',prior:{}}).status,'managed')
 assert.equal(prepareRecord({...common,plan:'light',prior:{}}),undefined)
 let clock=1000,current=null,saved={licenseKey:'private-fixture-key',lastVerifiedPlan:'pro'},renamed=[],verifyCalls=0,outcome={ok:true,country:'DE'},writeFail=false
 const license={license:{plan:'pro',country:'DE'},profile:{country_name:'Germany'},proxy:{type:'http',host:'private-proxy.example',port:1234,login:'private-login',password:'private-password'}}
 let resolveHeld
 const c=createProOnboarding({profileId:'primary',load:()=>saved,save:v=>{if(writeFail)throw Error('fixture write failed');saved=v},verify:async route=>{assert.equal(route,license.proxy);verifyCalls++;return await outcome},rename:n=>{renamed.push(n);return true},getName:()=> 'Existing profile',current:s=>s===current,now:()=>clock,id:()=> 'proof-id-'+verifyCalls})
 current=license;c.bind(license,pending)
 const view=c.status();assert.equal(view.required,true);assert.equal(view.assigned.length,1);assert.equal(view.secondSlot,'unconfirmed');assert.equal(view.serverSwitchAvailable,false)
 assert.ok(!JSON.stringify(view).includes('private'))
 await assert.rejects(c.checkRoute({slotId:'unallocated'}))
 assert.throws(()=>c.complete({slotId:SLOT,name:'Profile',confirmed:true,provider:'codex',proofId:'forged'}))
 outcome={ok:false};assert.equal((await c.checkRoute({slotId:SLOT})).ok,false)
 outcome={ok:true,country:'US'};assert.equal((await c.checkRoute({slotId:SLOT})).status,'region-mismatch')
 outcome={ok:true,country:'DE'};let proof=await c.checkRoute({slotId:SLOT});assert.equal(proof.ok,true)
 assert.throws(()=>c.complete({slotId:SLOT,name:'Profile',confirmed:false,provider:'codex',proofId:proof.proofId}))
 assert.throws(()=>c.complete({slotId:SLOT,name:'Bad\nname',confirmed:true,provider:'codex',proofId:proof.proofId}))
 clock+=120001;assert.throws(()=>c.complete({slotId:SLOT,name:'Profile',confirmed:true,provider:'codex',proofId:proof.proofId}))
 outcome=new Promise(r=>resolveHeld=r);const old=c.checkRoute({slotId:SLOT});c.clear();resolveHeld({ok:true,country:'DE'});await assert.rejects(old)
 current=license;c.bind(license,pending);outcome={ok:true,country:'DE'};proof=await c.checkRoute({slotId:SLOT})
 writeFail=true;assert.throws(()=>c.complete({slotId:SLOT,name:'New profile',confirmed:true,provider:'codex',proofId:proof.proofId}));assert.equal(c.required(),true)
 writeFail=false;assert.equal(c.complete({slotId:SLOT,name:'New profile',confirmed:true,provider:'codex',proofId:proof.proofId}).ok,true)
 assert.equal(c.required(),false);assert.equal(saved.proOnboarding.status,'done');assert.equal(saved.proOnboarding.desiredProvider,'codex');assert.ok(!JSON.stringify(saved.proOnboarding).includes('private'))
 assert.throws(()=>c.complete({slotId:SLOT,name:'Again',confirmed:true,provider:'codex',proofId:proof.proofId}))
 c.bind(license,prepareRecord({...common,stored:true,key:'private-fixture-key',prior:saved}));assert.equal(c.required(),false)
 console.log('Pro onboarding: migration, resumable first verified entry, actual one assigned route, no credentials, unavailable/mismatched proxy, stale proof, explicit confirmation, duplicate and failed-write guards PASS')
}
run().catch(e=>{console.error(e);process.exitCode=1})
