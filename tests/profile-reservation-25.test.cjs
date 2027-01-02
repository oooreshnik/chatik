'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {createProfileOnboarding}=require('../main/new-profile-onboarding')
const {SLOT}=require('../main/pro-onboarding')
const fixture=require('./manual-routes-25-fixture.cjs')

function server(){
 const {primary,rows}=fixture()
 let saved={},owner=null,now=Date.now()
 const f={calls:[],primary,rows,settings:()=>saved,expire(){now+=901000;owner=null}}
 f.open=async()=>{
  const wizard=createProfileOnboarding({
   authorized:()=>true,session:()=>primary,now:()=>now,load:()=>saved,
   save:s=>{if(f.disk)throw Error('private disk diagnostic');saved=s},
   create:()=>assert.fail('never create a profile without consent'),
   routeRequest:async cmd=>{
    f.calls.push(cmd)
    if(owner&&cmd.profileId!==owner)return {ok:false,error:'OCCUPIED'}
    if(cmd.action==='list')return {ok:true,candidates:rows}
    if(cmd.action==='cancel'){
     if(f.cancelLost)throw Error('network')
     owner=null
     return {ok:true}
    }
    assert.equal(cmd.action,'offer')
    owner=cmd.profileId
    if(f.delay)await f.delay
    if(f.lost)throw Error('private network diagnostic')
    const row=rows.find(x=>x.id===cmd.candidateId)
    return {ok:true,license:primary.license,proxy:{host:'secondary.invalid',port:1234,type:row.protocol},
     route:{protocol:2,id:randomUUID(),country:row.country,slot:2,bound:false,profile_id:owner,
      region_policy:'flexible',connection_verified:true,offer_id:randomUUID(),candidate_id:row.id,
      expires_at:new Date(now+300000).toISOString()}}
   }
  })
  const {draftId}=await wizard.handle('create:start')
  const call=(op,i=0)=>wizard.handle('create:'+op,{draftId,slotId:SLOT,candidateId:rows[i].id})
  return {call,list:await call('routes'),wizard}
 }
 return f
}

test('lost manual offer survives restart as an unselected ID, never as proof or consent',async()=>{
 const f=server(),a=await f.open()
 f.lost=true
 const failed=await a.call('select')
 assert.match(failed.routeError,/повторите выбор/)
 assert.equal(failed.assigned.length,0)
 const marker=f.settings().manualProfileDraft
 assert.deepEqual(Object.keys(marker).sort(),['primaryId','profileId','until'])
 assert.equal(marker.profileId,f.calls.at(-1).profileId)
 await a.call('cancel')
 f.lost=false
 const b=await f.open()
 assert.equal(b.list.candidates.length,4)
 assert.equal(b.list.selectedCandidate,null)
 assert.equal(b.list.recovering,false)
 assert.deepEqual(f.calls.map(c=>c.action),['list','offer','list'])
 await assert.rejects(b.call('complete'))
 assert.equal((await b.call('select',1)).selectedCandidate,f.rows[1].id)
 assert.equal(f.calls.at(-1).profileId,marker.profileId)
 f.cancelLost=true
 assert.equal((await b.call('cancel')).ok,false)
 f.cancelLost=false
 const c=await f.open()
 assert.equal(c.list.candidates.length,4)
 await c.call('select',1)
 assert.equal((await c.call('cancel')).ok,true)
 assert.deepEqual(f.settings(),{})
})

test('manual draft is scoped to primary, expires and fails closed before requesting a reservation',async()=>{
 for(const change of ['primary','ttl']){
  const f=server(),a=await f.open()
  f.disk=true
  assert.match((await a.call('select')).routeError,/сохранить черновик/)
  assert.equal(f.calls.length,1)
  f.disk=false
  await a.call('select')
  const old=f.calls.at(-1).profileId
  if(change==='primary')f.primary.route.id=randomUUID()
  else f.expire()
  await f.open()
  assert.notEqual(f.calls.at(-1).profileId,old)
 }
})

test('cancel during offer releases its exact late reply before another wizard can start',async()=>{
 const f=server(),a=await f.open()
 let finish
 f.delay=new Promise(r=>{finish=r})
 const pending=a.call('select')
 await a.call('cancel')
 await assert.rejects(a.wizard.handle('create:start'),/предыдущий запрос/)
 finish()
 await assert.rejects(pending,/устарела/)
 assert.deepEqual(f.calls.map(c=>c.action),['list','offer','cancel'])
 assert.equal(f.calls.at(-1).candidateId,f.rows[0].id)
 assert.ok(f.calls.at(-1).offerId)
 await a.wizard.handle('create:start')
})
