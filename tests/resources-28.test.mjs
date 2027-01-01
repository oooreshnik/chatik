import test from 'node:test'
import assert from 'node:assert/strict'
import {memory,cpu,time} from '../renderer/resources.mjs'

test('Metrics distinguish missing samples from zero',()=>{
 for(const n of [undefined,null,NaN,-1,Infinity,'0'])for(const format of [memory,cpu,time])assert.equal(format(n),'—')
 assert.equal(memory(0),'0 МБ')
 assert.equal(memory(1073741824),'1 ГБ')
 assert.equal(cpu(0),'0%')
 assert.equal(time(3672.3),'1 ч 1 мин 12 с')
})
