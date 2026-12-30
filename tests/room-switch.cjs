'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {rooms}=require('../main/rooms')
function fixture(configure=async()=>{}){
 let db={},fail=false
 const ctl=rooms({db:()=>db,authorized:()=>true,save:()=>{if(fail)throw Error('save failed')},inform(){},
 runtime:{configure,installed:async()=>true,run:async()=>({code:0,text:'ND_OK'})}})
 return {db,fail:()=>{fail=true},run:(op,a={})=>ctl.handle(op,{id:db.room?.current,...a})}
}
test('leave while the shared installation is pending, then reattach',async()=>{
 let finish,starts=0
 const f=fixture(()=>{starts++;return new Promise(r=>{finish=r})})
 const first=await f.run('enter')
 const pending=f.run('init')
 await f.run('stop')
 await assert.rejects(pending,/Остановлено/)
 await f.run('exit')
 assert.equal(f.db.room.enabled,false)
 await f.run('enter')
 const next=f.run('init')
 finish()
 assert.equal((await next).current,first.current)
 assert.equal(starts,1)
})
test('installation failure never traps the user',async()=>{
 const f=fixture(async()=>{throw Error('WSL unavailable')})
 await f.run('enter')
 await assert.rejects(f.run('init'))
 await f.run('exit')
 assert.equal(f.db.room.enabled,false)
})
test('failed save keeps local mode disabled',async()=>{
 const f=fixture()
 await f.run('enter');await f.run('init')
 f.fail()
 await assert.rejects(f.run('exit'))
 assert.equal(f.db.room.enabled,true)
 await assert.rejects(f.run('terminal',{text:'pwd'}))
})
