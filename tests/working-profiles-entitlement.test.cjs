'use strict'
// Test production setup IPC entitlement against a synthetic backend. No network.
const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module')
const original=Module._load
let handlers
Module._load=function(request,...args){if(request==='electron')return {app:{},shell:{},ipcMain:{handle:(channel,fn)=>handlers.set(channel,fn)}};return original.call(this,request,...args)}
const setup=require('../main/setup')
Module._load=original
function fixture({plan='pro',secondaryProfile=false,profileActive=()=>true,expires_at='2030-01-01'}={}){
 handlers=new Map();let response={ok:true,license:{plan,expires_at},proxy:{type:'http',host:'127.0.0.1',port:1}}
 if(plan==='light')response.light={token:'fixture',account:'a'.repeat(24)}
 let saved={},locks=[]
 const ctl=setup({validate:async()=>response,saveSettings:s=>saved=s,loadSettings:()=>saved,fetchJson:async()=>{},run:async()=>{},authorize:e=>e===1,secondaryProfile,profileActive,onLock:reason=>locks.push(reason)})
 const call=(op,...args)=>handlers.get(op)(1,...args)
 return {ctl,call,locks,setResponse:r=>response=r}
}
test('primary management really requires active Pro after setup local',async()=>{
 const {ctl,call}=fixture()
 assert.equal(ctl.isPro(),false)
 assert.equal((await call('setup:license','fixture')).ok,true)
 assert.equal(ctl.isPro(),false)
 call('setup:local');assert.equal(ctl.isPro(),true)
 ctl.clear('expired');assert.equal(ctl.isPro(),false)
})
test('secondary rejects Light, expired or archived before workspace auth',async()=>{
 const light=fixture({plan:'light',secondaryProfile:true})
 assert.equal((await light.call('setup:license','fixture')).ok,false);assert.equal(light.ctl.isAuthorized(),false)
 assert.throws(()=>light.call('setup:local'))
 const expired=fixture({expires_at:'2000-01-01',secondaryProfile:true})
 assert.equal((await expired.call('setup:license','fixture')).ok,false)
 const archived=fixture({secondaryProfile:true,profileActive:()=>false})
 assert.equal((await archived.call('setup:license','fixture')).ok,false)
})
test('active secondary cannot make new requests once profile is archived; data untouched by setup',async()=>{
 let active=true
 const {ctl,call}=fixture({secondaryProfile:true,profileActive:()=>active})
 assert.equal((await call('setup:license','fixture')).ok,true)
 call('setup:local');assert.equal(ctl.isPro(),true)
 ctl.guard('fixture:work',()=>42);assert.equal(call('fixture:work'),42)
 active=false;assert.equal(ctl.isPro(),false);assert.throws(()=>call('fixture:work'))
})
