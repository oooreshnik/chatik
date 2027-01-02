'use strict'
// Test-only protocol peer, no accounts or network. Server behavior must also
// be verified independently against the Python implementation and deployment.
const {randomUUID}=require('node:crypto'),assert=require('node:assert/strict')
module.exports=function fixture({registry,main=name=>require('../main/'+name)}={}){
 const {licensing}=main('route')
 const {createProfileOnboarding}=main('new-profile-onboarding')
 const primary={ok:true,license:{plan:'pro',country:'DE',expires_at:'2035-01-01'},proxy:{type:'http',host:'primary.invalid',port:1234},
  route:{protocol:2,id:randomUUID(),country:'DE',slot:1,bound:true,profile_id:'primary',manual_secondary_available:true,flexible_secondary_available:true}}
 const rows=['DE','NL','DE','NL'].map((country,i)=>({id:randomUUID(),name:['Берлин','Амстердам','Франкфурт','Роттердам'][i],country,protocol:i===1?'https':'http',password:'never-public'}))
 let settings={routeEnc:JSON.stringify(primary.proxy),assignedRoute:{id:primary.route.id,country:'DE'}}
 const state={primary,rows,calls:[],created:[],now:Date.now(),settings:()=>settings}
 const transport=licensing({endpoint:'https://fixture.invalid/license',load:()=>settings,save:()=>assert.fail('primary changed'),dec:v=>v,direct:()=>assert.fail('direct fallback'),
  request:async(p,url,opts)=>{
   assert.deepEqual(p,primary.proxy)
   const {key,hwid,...cmd}=JSON.parse(opts.body)
   state.calls.push(cmd)
   assert.equal(cmd.primary_id,primary.route.id)
   const ok=data=>({text:async()=>JSON.stringify({ok:true,...data})})
   if(cmd.route_action==='list')return ok({candidates:rows})
   if(cmd.route_action==='cancel'){
    if(state.lostCancel)throw Error('network')
    if(state.offer?.route.offer_id===cmd.offer_id)state.offer=null
    return ok({})
   }
   if(state.busy)return ok({ok:false,error:'CANDIDATE_BUSY'})
   const row=rows.find(x=>x.id===cmd.candidate_id)
   assert(row)
   if(cmd.route_action==='offer'&&state.offer?.route.candidate_id!==row.id){
    state.offer={license:{...primary.license},proxy:{type:row.protocol,host:'private.invalid',port:1234,password:'never-public'},
     route:{protocol:2,slot:2,profile_id:cmd.profile_id,id:randomUUID(),bound:false,country:row.country,
      region_policy:cmd.region_policy||'strict',connection_verified:true,geo_status:'unknown',candidate_id:row.id,offer_id:randomUUID(),expires_at:new Date(state.now+300000).toISOString()}}
   }
   if(cmd.route_action==='bind'){
    assert.equal(cmd.offer_id,state.offer.route.offer_id)
    assert.equal(cmd.route_id,state.offer.route.id)
    if(cmd.region_policy==='flexible')assert.equal(cmd.accept_region_warning,true)
    state.offer.route.bound=true
    if(state.lostBind)throw Error('network')
    if(state.changed)state.offer.route.candidate_id=randomUUID()
   }
   return ok(state.offer)
  }})
 state.wizard=()=>createProfileOnboarding({session:()=>primary,authorized:()=>true,now:()=>state.now,
  load:()=>settings,save:s=>settings=s,routeRequest:cmd=>transport('fixture','desktop',undefined,cmd),
  verify:async p=>p===primary.proxy?{ok:true,country:'DE',address:'192.0.2.1'}:
   {ok:true,country:state.observed??null,address:state.duplicate||state.postDuplicate&&state.offer.route.bound?'192.0.2.1':'192.0.2.2'},
  create:data=>{
   if(state.disk)throw Error('synthetic disk failure')
   state.created.push(data)
   return registry?registry.handle('create',data,'primary',()=>true):{id:data.id}
  }})
 return state
}
