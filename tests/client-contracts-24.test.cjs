'use strict'
// Executable examples for reviewing the proposed service contract. They do
// not grant a route, consume a provider session, or replace onboarding checks.
const test=require('node:test'),assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')

test('region offer is informational and binds once only to the same current pin',()=>{
 const offer={primary_id:randomUUID(),profile_id:randomUUID(),route_id:randomUUID(),offer_id:randomUUID(),declared_country:'DE',bound:false,expires_at:200}
 const receipts=new Map()
 const bind=(cmd,now)=>{
  for(const field of ['primary_id','profile_id','route_id','offer_id'])if(offer[field]!==cmd[field])return 409
  if(!cmd.consent_version||!cmd.request_id)return 422
  const receipt=receipts.get(cmd.request_id)
  if(receipt)return receipt.request===JSON.stringify(cmd)?receipt.reply:409
  if(now>=offer.expires_at)return 410
  if(receipts.size)return 409
  const reply={...offer,bound:true}
  receipts.set(cmd.request_id,{request:JSON.stringify(cmd),reply})
  return reply
 }
 const cmd={primary_id:offer.primary_id,profile_id:offer.profile_id,route_id:offer.route_id,
  offer_id:offer.offer_id,request_id:randomUUID(),consent_version:1,policy:'strict'}
 assert.equal(offer.bound,false)
 assert.equal(bind({...cmd,route_id:randomUUID()},100),409)
 assert.equal(bind({...cmd,consent_version:null},100),422)
 assert.equal(bind(cmd,200),410)
 const accepted=bind(cmd,150)
 assert.equal(accepted.bound,true)
 assert.equal(bind(cmd,300),accepted)
 assert.equal(bind({...cmd,profile_id:randomUUID()},150),409)
 assert.equal(bind({...cmd,request_id:randomUUID()},150),409)
 assert.equal(receipts.size,1)
})

test('voice partials, interrupted audio and replayed finals never dispatch commands',()=>{
 const session_id=randomUUID(),turn_id=randomUUID()
 const actions=[],audio=[]
 let last=-1,interrupted=false,submitted=false
 function receive(e){
  if(e.session_id!==session_id||e.turn_id!==turn_id||e.seq<=last)return
  last=e.seq
  if(e.type==='audio.interrupted')interrupted=true
  if(e.type==='audio.chunk'&&!interrupted)audio.push(e.seq)
  if(e.type==='transcript.final'&&!submitted){submitted=true;actions.push(e.turn_id)}
 }
 const event=(type,seq)=>({session_id,turn_id,type,seq})
 receive(event('transcript.partial',0))
 receive({...event('transcript.final',1),session_id:randomUUID()})
 assert.deepEqual(actions,[])
 receive(event('audio.chunk',2))
 receive(event('audio.interrupted',3))
 receive(event('audio.chunk',4))
 receive(event('transcript.final',5))
 receive(event('transcript.final',5))
 receive(event('transcript.final',6))
 assert.deepEqual(actions,[turn_id])
 assert.deepEqual(audio,[2])
})
