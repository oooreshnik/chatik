'use strict'
const assert=require('node:assert/strict')
const {requests}=require('../main/codex-questions')
const fixture=()=>{
 let now=1000,active=true
 const sent=[],events=[],q=requests({send:x=>sent.push(x),emit:x=>events.push(x),now:()=>now,current:p=>active&&p.turnId==='t'&&p.threadId==='thread'})
 return {sent,events,q,advance:()=>now+=1000,end:()=>active=false}
}
const item={id:'topic',question:'Which?',header:'Choice',options:[{label:'A',description:'First'},{label:'B',description:''}]}
const p={threadId:'thread',itemId:'item',turnId:'t',isBlocking:true,questions:[item,{...item,id:'q2',isOther:true},{...item,id:'q3',options:null}]}
for(const bad of [{questions:[]},{questions:[item,item]},{questions:[null]},{turnId:'old'},{threadId:'wrong'},{isBlocking:null},{itemId:null},{autoResolutionMs:-1},{questions:[...p.questions,item]}]){
 const f=fixture();f.q.receive(12,{...p,...bad});assert.equal(f.sent[0].error.code,-32602);assert.equal(f.events.length,0)
}
const a=fixture(),b=fixture()
for(const x of [a,b]){x.q.receive('12',p);x.q.receive('12',p);assert.equal(x.events.length,1)}
const id=a.events[0].id,answers=['A','free','text']
assert.equal(b.q.answer(id,answers),false)
assert.equal(a.q.answer(id,['X','other','text']),false)
assert.equal(a.q.answer(id,['B']),false)
assert(a.q.answer(id,answers));assert(!a.q.answer(id,answers))
assert.deepEqual(JSON.parse(JSON.stringify(a.sent)),[{id:'12',result:{answers:{topic:{answers:['A']},q2:{answers:['free']},q3:{answers:['text']}}}}])
assert(!a.q.resolved(12));assert(a.q.resolved('12'));assert.equal(a.events.at(-1).kind,'question-end')
a.q.receive('12',p);assert.equal(a.sent.length,1)
b.q.clear();assert(!b.q.answer(b.events[0].id,answers))
const c=fixture();c.q.receive(0,{...p,autoResolutionMs:10});c.advance();assert(!c.q.answer(c.events[0].id,answers));c.q.clear()
const d=fixture();d.q.receive(0,{...p,autoResolutionMs:0});assert(!d.sent[0].result)
const e=fixture();e.q.receive(1,p);e.end();assert(!e.q.answer(e.events[0].id,answers))
console.log('PASS native Codex schema, all 3 questions, free input, collision across sessions, stale, expired, malformed, cancel, exactly once')
