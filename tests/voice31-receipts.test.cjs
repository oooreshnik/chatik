'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {history}=require('../main/voice-history')
const {desk}=require('../main/voice-desk')
function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'voice31-receipts-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 let scope='a'.repeat(64),at=10000,lookups=0,submissions=0,read=()=>null
 const deps={home,scope:()=>scope,live:()=>null,emit(){},
  snapshot:()=>({profileId:'local'}),
  safe:{isEncryptionAvailable:()=>true,encryptString:x=>Buffer.from(x),decryptString:x=>x.toString()},
  receiptClock:()=>at,
  receipt:(id,profile)=>{lookups++;return read(id,profile)},
  confirm:()=>{submissions++;throw Error('replay forbidden')}
 }
 const h=history(deps)
 const seed=(commandId,profileId,outcome='queued',kind='cancel')=>{
  const capability={cancel:'stop',append:'steer',new:'start'}[kind],target={profileId,projectId:'p',chatId:'c',turnId:'t'}
  h.append('action','receipt pending',{steps:[{target,capability,kind}],outcome,receipt:{state:outcome,id:commandId}})
 }
 return {seed,desk:()=>desk(deps),setRead:f=>{read=f},advance:(ms=6000)=>{at+=ms},lookups:()=>lookups,submissions:()=>submissions,setScope:k=>{scope=k.repeat(64)}}
}
const latest=(d,id)=>d.rows.filter(x=>x.commandId===id).at(-1)?.outcome
const signed=(id,state,extra={})=>({commandId:id,state,sourceProfileId:'local',targetProfileId:'peer',projectId:'p',chatId:'c',turnId:'t',kind:'stop',code:'stop-confirmed',...extra})
test('unknown peer receipt accepts only the matching terminal progression, once and without replay',async t=>{
 const x=fixture(t),id='peer-command'
 x.seed(id,'peer')
 let result=signed(id,'unknown')
 x.setRead((actual,profile)=>{assert.equal(actual,id);assert.equal(profile,'peer');return result})
 const d=x.desk(),view=()=>d.handle('open')
 assert.equal(latest(await view(),id),'unknown')
 let count=x.lookups();assert.equal(latest(await view(),id),'unknown');assert.equal(x.lookups(),count)
 // A delayed non-terminal or mismatched scoped receipt cannot resurrect it.
 for(const bad of [
  signed(id,'accepted'),signed(id,'finished',{turnId:'other'}),
  signed(id,'finished',{targetProfileId:'other'}),signed(id,'finished',{sourceProfileId:'other'}),
  signed(id,'finished',{projectId:'other'}),signed(id,'finished',{chatId:'other'}),
  signed(id,'finished',{kind:'steer'}),signed('other','finished')
 ]){
  x.advance();result=bad;assert.equal(latest(await view(),id),'unknown')
 }
 x.advance();result=signed(id,'finished')
 assert.equal(latest(await view(),id),'finished')
 const rows=(await view()).rows
 assert.equal(rows.filter(r=>r.eventId===id+'.finished').length,1)
 count=x.lookups();x.advance();await view();assert.equal(x.lookups(),count)
 assert.equal(x.submissions(),0)
})
test('a late authenticated rejection can resolve unknown after restart',async t=>{
 const x=fixture(t),id='peer-rejected'
 x.seed(id,'peer','unknown')
 x.setRead(()=>signed(id,'rejected'))
 const d=x.desk(),view=await d.handle('open')
 assert.equal(latest(view,id),'rejected')
 assert.equal(view.rows.filter(r=>r.eventId===id+'.rejected').length,1)
 assert.equal(x.submissions(),0)
})
test('missing local receipt is unknown rather than permanently queued; failed peer lookup throttled',async t=>{
 const x=fixture(t),local='local-lost',peer='peer-pending'
 for(const state of ['queued','accepted','started'])x.seed(local+'-'+state,'local',state)
 x.seed(peer,'peer')
 x.setRead((id,profile)=>{if(profile==='peer')throw Error('broker unavailable');return null})
 const d=x.desk(),view=()=>d.handle('open')
 let rows=await view()
 for(const state of ['queued','accepted','started'])assert.equal(latest(rows,local+'-'+state),'unknown')
 assert.equal(latest(rows,peer),'queued')
 const n=x.lookups();await view();assert.equal(x.lookups(),n)
 x.advance();rows=await view()
 for(const state of ['queued','accepted','started'])assert.equal(rows.rows.filter(r=>r.eventId===local+'-'+state+'.unknown').length,1)
 assert.equal(latest(rows,peer),'queued')
 assert.equal(x.submissions(),0)
})
test('receipt from prior authority is not written after scope changes during lookup',async t=>{
 const x=fixture(t),id='scope-command'
 x.seed(id,'peer')
 x.setRead(()=>{x.setScope('b');return signed(id,'finished')})
 const d=x.desk(),view=await d.handle('open')
 assert(!view.rows.some(r=>r.commandId===id))
 x.setScope('a');x.setRead(()=>null)
 assert.equal(latest(await d.handle('open'),id),'queued')
 assert.equal(x.submissions(),0)
})
