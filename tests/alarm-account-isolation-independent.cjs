'use strict'
// Independent scoped alarm isolation test, no actual notification sound.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createScopedAlarm,createAlarm,encryptedStorage}=require('../main/alarm')
const base=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-alarm-isolation-'))
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s).map(x=>x^0xa5),decryptString:b=>Buffer.from(b).map(x=>x^0xa5).toString()}
const start=new Date(2026,11,30,7,0).getTime(),due=new Date(2026,11,30,7,5).getTime(),localDateTime='2026-12-30T07:05'
const A={profile:'primary',kind:'light',account:'a'.repeat(24)},B={...A,account:'b'.repeat(24)},P={profile:'primary',kind:'pro',account:'safe-pro-subscription-hash'}
let scope=null,time=start,events=[],alerts=[]
const build=()=>createScopedAlarm({base,safe,scope:()=>scope,now:()=>time,emit:e=>events.push(e),notify:v=>alerts.push(v)})
try{
 createAlarm({...encryptedStorage(path.join(base,'alarm-v1.bin'),safe),now:()=>start}).handle('alarm:set',{localDateTime})
 const legacy=fs.readFileSync(path.join(base,'alarm-v1.bin'))
 let ctl=build();assert.equal(ctl.tick(),null);assert.throws(()=>ctl.handle('alarm:state'))
 scope=A;assert.equal(ctl.handle('alarm:state').status,'idle')
 const a=ctl.handle('alarm:set',{localDateTime});assert.equal(a.status,'armed');assert.match(a.scopeTag,/^[a-f0-9]{64}$/);assert(!JSON.stringify(a).includes(A.account))
 scope=B;const b=ctl.handle('alarm:state');assert.equal(b.status,'idle');assert.notEqual(b.scopeTag,a.scopeTag)
 time=due;ctl.tick();assert.equal(alerts.length,0)
 scope=null;ctl.clear();assert.equal(ctl.tick(),null);assert.equal(alerts.length,0)
 scope=P;assert.equal(ctl.handle('alarm:state').status,'idle');assert.equal(alerts.length,0)
 scope=A;ctl.clear();ctl=build();const missed=ctl.handle('alarm:state');assert.equal(missed.status,'missed');assert.equal(missed.scopeTag,a.scopeTag);assert.equal(alerts.length,1);assert.equal(alerts[0].scopeTag,a.scopeTag)
 scope={...A,profile:'secondary'};assert.equal(ctl.handle('alarm:state').status,'idle')
 assert.equal(alerts.length,1);assert(fs.readFileSync(path.join(base,'alarm-v1.bin')).equals(legacy))
 assert(fs.readdirSync(base).filter(x=>x.startsWith('alarm-v2-')).every(x=>/^alarm-v2-[a-f0-9]{64}\.bin$/.test(x)))
 console.log('PASS independent account-scoped alarm: legacy untouched, locked account no tick, account/profile/plan split, missed only on exact owner return, no raw account IDs.')
}finally{for(const n of fs.readdirSync(base))fs.unlinkSync(path.join(base,n));fs.rmdirSync(base)}
