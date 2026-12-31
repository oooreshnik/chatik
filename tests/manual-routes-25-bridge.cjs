'use strict'
// Test driver only. The Python parent forwards the actual JSON messages to
// FastAPI in memory. CONNECT and external IP checks use deterministic fixtures.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {createInterface}=require('node:readline')
const {licensing}=require('../main/route'),{createProfileOnboarding}=require('../main/new-profile-onboarding')
const {registry}=require('../main/working-profiles'),{SLOT}=require('../main/pro-onboarding')
const reader=createInterface({input:process.stdin}),rows=reader[Symbol.asyncIterator]()
async function adapter(url,opts){
 process.stdout.write(opts.body+'\n')
 const result=await rows.next()
 if(result.done)throw Error('Bridge closed')
 return {text:async()=>result.value}
}
const common={endpoint:'https://fixture.invalid/license',direct:adapter,request:(_p,...args)=>adapter(...args),enc:x=>x,dec:x=>x}
const home=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-test25-'))
async function test(){
 let saved={}
 const load=()=>saved,save=s=>saved=s,manager=registry(home)
 const validate=licensing({...common,load,save})
 const primary=await validate('fixture','desktop')
 assert(primary.route.manual_secondary_available&&primary.route.flexible_secondary_available)
 let failWrite=true
 const ctl=createProfileOnboarding({session:()=>primary,authorized:()=>true,load,save,
  routeRequest:cmd=>validate('fixture','desktop',undefined,cmd),
  verify:async proxy=>proxy===primary.proxy?{ok:true,country:'SG',address:'192.0.2.1'}:{ok:true,country:null,address:'192.0.2.2'},
  create:data=>{if(failWrite)throw Error('Simulated write failure');return manager.handle('create',data,'primary',()=>true)}})
 const {draftId}=await ctl.handle('create:start')
 const call=(op,args={})=>ctl.handle('create:'+op,{draftId,slotId:SLOT,...args})
 const select=async candidateId=>{
  const result=await call('select',{candidateId})
  assert.equal(result.routeError,null)
  assert.equal(result.selectedCandidate,candidateId)
  const proof=await call('verify')
  assert.equal(proof.status,'connected-region-unconfirmed')
  return proof
 }
 const complete=proof=>call('complete',{proofId:proof.proofId,provider:'codex',name:'Тест',confirmed:true,acceptRegionWarning:true})
 let list=await call('routes')
 assert.equal(list.candidates.length,3)
 await select(list.candidates[0].id)
 await assert.rejects(complete(await select(list.candidates[1].id)))
 assert.equal(saved.pendingProfileRoute,undefined)
 assert.equal(manager.list('primary').length,1)
 failWrite=false
 list=await call('routes')
 const done=await complete(await select(list.candidates[2].id))
 assert.equal(done.ok,true)
 const profileId=done.profile.id,binding=registry(home).get(profileId).routeBinding
 assert.equal(binding.candidateId,list.candidates[2].id)
 let secondary={}
 const config={...common,load:()=>secondary,save:s=>secondary=s,profileId,binding}
 await licensing(config)('fixture','desktop')
 await licensing({...config,direct:()=>assert.fail('direct fallback')})('fixture','desktop')
 assert.deepEqual(secondary.assignedRoute,binding)
 assert.equal(saved.assignedRoute.id,primary.route.id)
 assert.notEqual(saved.assignedRoute.id,binding.id)
}
test().then(()=>process.exit(0),e=>{console.error(e.message,e.stack.split('\n').find(line=>line.includes('bridge.cjs')));process.exit(1)})
