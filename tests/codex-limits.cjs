'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const row=(label,percent,until)=>({label,percent,until})
test('actual readings remaining 0/7/100, missing and stale/reset, account invalidation',async()=>{
 const {createLimitTracker,POLL_INTERVAL}=await import('../renderer/codex-limits.mjs'),t=createLimitTracker(),key=t.token(),now=1_000_000
 assert.equal(t.view(now).rows[0].item,null)
 t.accept([row('5 часов',0,now+1000),row('7 дней',7,now+100000),row('other',44,0)],now,key)
 let v=t.view(now);assert.equal(v.rows[0].item.remaining,100);assert.equal(v.rows[1].item.remaining,93);assert.equal(v.history.length,1)
 t.fail('offline',key);v=t.view(now+500);assert.equal(v.rows[1].item.remaining,93);assert(v.rows[1].stale);assert.equal(v.history.length,1)
 t.accept([row('5 часов',100,now+1000)],now+800,key);v=t.view(now+1200)
 assert.equal(v.rows[0].item.remaining,0);assert(v.rows[0].stale);assert.equal(v.rows[1].item,null);assert.equal(v.history.length,2)
 t.accept([row('5 часов',20,now+POLL_INTERVAL*5),row('7 дней',30,0)],now+2000,key)
 assert.equal(t.view(now+2001).rows[0].item.remaining,80)
 assert(t.view(now+2000+2*POLL_INTERVAL+1).rows[1].stale)
 t.clear();assert.equal(t.accept([row('7 дней',4,0)],now+3000,key),false)
 assert.equal(t.view(now+3000).history.length,0);assert.equal(t.view(now+3000).rows[0].item,null)
})
test('unknown and invalid rows never guessed/fabricated',async()=>{
 const {normalizeWindows}=await import('../renderer/codex-limits.mjs')
 assert.deepEqual(normalizeWindows([row('Основной',5,0),row('5 часов',-1,0),row('7 дней',101,0)]),{})
 assert.deepEqual(normalizeWindows([row('5 часов',7,0)]),{five:{used:7,remaining:93,until:0}})
})
