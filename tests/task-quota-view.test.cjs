'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),{taskDelta}=require('../main/task-meter')
test('absolute window consumption badges; unknown/reset remain unknown',async()=>{
 const {quotaBadges}=await import('../renderer/task-quota-view.mjs'),base=[{kind:'primary',label:'5 часов',percent:5,until:1000},{kind:'secondary',label:'7 дней',percent:1,until:2000}],next=[{...base[0],percent:53},{...base[1],percent:9}]
 const data=taskDelta(base,next,false,1),b=quotaBadges(data)
 assert.deepEqual(b.map(x=>[x.label,x.value]),[['5 часов','−48%'],['7 дней','−8%']]);assert.match(b[0].note,/Израсходовано 48% всего пятичасового лимита/);assert.match(b[0].note,/не процент от прежнего остатка/)
 assert.match(quotaBadges(taskDelta(base,next,true,1))[0].note,/параллельная работа/)
 assert.deepEqual(quotaBadges(taskDelta(base,next.map(x=>({...x,until:x.until+10})),false,1)),[])
 assert.deepEqual(quotaBadges(taskDelta(null,next,false,1)),[])
 assert.deepEqual(quotaBadges({status:'unavailable',windows:[{label:'5 часов',points:48}]}),[])
 assert.equal(quotaBadges(taskDelta(base,base,false,1))[0].value,'0%')
})
