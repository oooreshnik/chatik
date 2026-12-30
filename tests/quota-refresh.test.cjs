const {test}=require('node:test'),assert=require('node:assert/strict')
const {normalizeRows,createQuotaRefresh}=require('../main/quota-refresh')
const row=(percent=20,until=2000000000000)=>({kind:'primary',durationMins:300,percent,resetAt:until})
test('actual provider windows, no invented values',()=>{
 assert.deepEqual(normalizeRows([row(),{kind:'secondary',label:'24 часа',percent:90,until:0},{kind:'primary',percent:101},{kind:'other',percent:10}]),[{kind:'primary',label:'5 часов',percent:20,until:2000000000000,windowMins:300},{kind:'secondary',label:'24 часа',percent:90,until:0,windowMins:1440}])
})
test('event avoids duplicate read, in-flight scope invalidation and recovery',async()=>{
 let time=100000,scope={db:{},route:'a',epoch:0},calls=0,resolve,events=[]
 const c=createQuotaRefresh({scope:()=>scope,now:()=>time,query:()=>{calls++;return new Promise(r=>resolve=r)},emit:x=>events.push(x)})
 const first=c.observe([row()]);assert.equal(first.source,'provider-event');assert.equal((await c.refresh()).checkedAt,100000);assert.equal(calls,0)
 time+=61000;const pending=c.refresh();const duplicate=c.refresh();await Promise.resolve();assert.equal(calls,1)
 time+=1000;c.observe([row(25)]);resolve([row(21)]);assert.equal((await pending).rows[0].percent,25);assert.equal((await duplicate).rows[0].percent,25)
 time+=61000;const old=c.refresh();await Promise.resolve();scope={db:{},route:'b',epoch:1};resolve([row(30)]);await assert.rejects(old,/изменилась/)
 const next=c.refresh();await Promise.resolve();resolve([row(33)]);assert.equal((await next).source,'account-read');assert.equal(calls,3)
 scope=null;await assert.rejects(c.refresh(),/недоступна/);assert.equal(events.length,3)
})
test('failed or missing data does not produce fresh reading, retry bounded',async()=>{
 let time=100000,calls=0,scope={db:{},route:'a',epoch:0}
 const c=createQuotaRefresh({scope:()=>scope,now:()=>time,query:async()=>{calls++;return calls===1?[]:[row()]}})
 await assert.rejects(c.refresh(),/не сообщил/);await assert.rejects(c.refresh(),/позже/);assert.equal(calls,1)
 time+=16000;assert.equal((await c.refresh()).checkedAt,time);assert.equal(calls,2)
})

test('partial event preserves prior window timestamp, exact duplicate does not refresh, revision orders same-ms updates',async()=>{
 let time=100000,scope={db:{},route:'a',epoch:0},out=[]
 const c=createQuotaRefresh({scope:()=>scope,now:()=>time,query:async()=>[row(22)],emit:x=>out.push(x)})
 const week={kind:'secondary',durationMins:10080,percent:40,resetAt:2000000000100}
 const a=c.observe([row(),week]);time+=1000
 const b=c.observe([row(21)]);assert.equal(b.rows[1].observedAt,a.checkedAt);assert.equal(b.rows[0].observedAt,time)
 const same=c.observe([row(21)]);assert.equal(same.revision,b.revision);assert.equal(out.length,2)
 const next=c.observe([row(22)]);assert.ok(next.revision>b.revision&&next.checkedAt===b.checkedAt)
 time+=61000;const fresh=await c.refresh();assert.equal(fresh.rows[1].missing,true);assert.equal(fresh.rows[1].observedAt,a.checkedAt)
})
