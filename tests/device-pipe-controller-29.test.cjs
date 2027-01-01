'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createDevicePipe29}=require('../main/device-pipe-controller-29')
const packet=(tag,b=Buffer.alloc(0))=>Buffer.concat([Buffer.from([tag.charCodeAt(0),b.length>>8,b.length&255]),b])
const j=o=>packet('J',Buffer.from(JSON.stringify(o)))
const ready=Buffer.concat([j({kind:'listening'}),j({kind:'channel',role:'voice',state:'connected'}),j({kind:'channel',role:'control',state:'connected'})])
function fixture(){
 const initial={profileId:'p1',projectId:'pr',chatId:'ch',deviceSession:'d1',consumerSession:'c1',routeEpoch:'e1'}
 let current={...initial},allowed=true
 const pcm=[],events=[],writes=[],closed=[]
 const pipe=createDevicePipe29({scope:initial,currentScope:()=>current,authorized:()=>allowed,writeLine:l=>(writes.push(l),true),onPCM:(p,s)=>(pcm.push([p,s]),true),onStatus:e=>events.push(e),onClosed:r=>closed.push(r),now:()=>1704067200000,maxFrames:6})
 return {pipe,pcm,events,writes,closed,revoke:()=>{allowed=false},change:()=>{current={...current,chatId:'other'}}}
}
test('fragmented authenticated stream sends only a completed scoped PTT sample',()=>{
 const f=fixture(),frame=Buffer.alloc(640);frame.writeInt16LE(-8192,0)
 const data=Buffer.concat([ready,packet('B'),...Array.from({length:5},()=>packet('F',frame)),packet('E')])
 for(let i=0;i<data.length;i+=33)assert.equal(f.pipe.read(data.subarray(i,i+33)),true)
 assert.equal(f.pcm.length,1);assert.equal(new Float32Array(f.pcm[0][0])[0],-.25);assert.equal(f.pcm[0][1].profileId,'p1')
 assert.deepEqual(f.pipe.snapshot(),{state:'listening',voice:true,control:true,recording:false})
})
test('disconnect and scope change wipe incomplete audio without callback',()=>{
 const f=fixture();f.pipe.read(ready);f.pipe.read(packet('B'));f.pipe.read(packet('F',Buffer.alloc(640)));f.change()
 assert.equal(f.pipe.read(packet('E')),false);assert.equal(f.pcm.length,0);assert.deepEqual(f.pipe.snapshot(),{state:'unknown'})
 const g=fixture();g.pipe.read(ready);g.pipe.read(packet('B'));g.pipe.read(j({kind:'channel',role:'voice',state:'disconnected'}));assert.equal(g.pcm.length,0)
})
test('invalid length, malformed JSON and PTT without trusted channel fail closed',()=>{
 for(const data of [packet('F',Buffer.alloc(639)),packet('B'),packet('J',Buffer.from('{"kind":"listening","kind":"listening"}')),Buffer.alloc(65537)]){
  const f=fixture();assert.equal(f.pipe.read(data),false);assert.equal(f.closed.length,1);assert.equal(f.pcm.length,0)
 }
})
test('control receipts exact known attempt; unrequested acknowledgements never succeed',()=>{
 const f=fixture();f.pipe.read(ready)
 const req={kind:'task',attempt_id:1,event_id:'m5-task:'+'a'.repeat(64),text:'P1 #AAAAAAAA RUNNING',state:'R'}
 assert.equal(f.pipe.send(req),true);assert.equal(f.pipe.send(req),false)
 assert.equal(f.pipe.read(j({kind:'task-result',attempt_id:1,result:'accepted'})),true)
 assert.equal(f.pipe.send({...req,attempt_id:2}),true)
 assert.equal(f.pipe.read(j({kind:'task-result',attempt_id:1,result:'accepted'})),false)
 assert.equal(f.events.filter(x=>x.kind==='task-result').length,1)
})
test('quota current owner only and no stale or unknown percentages',()=>{
 const f=fixture();f.pipe.read(ready)
 const row={slot:0,observed_at:0,status:'U',five_remaining:null,five_reset:null,week_remaining:null,week_reset:null}
 const req={kind:'quota',roster_revision:1,confirmed_at:1704067200,rows:[row]}
 assert.equal(f.pipe.send({...req,rows:[{...row,five_remaining:3}]}),false)
 assert.equal(f.pipe.send({...req,confirmed_at:1704067190}),false)
 assert.equal(f.pipe.send(req),true)
 assert.equal(f.pipe.read(j({kind:'quota-result',roster_revision:1,result:'committed'})),true)
 f.revoke();assert.equal(f.pipe.send({...req,roster_revision:2}),false)
})

test('disconnect fences delayed quota and task acknowledgements; exact new revision remains usable',()=>{
 const f=fixture();f.pipe.read(ready);const task={kind:'task',attempt_id:1,event_id:'m5-task:'+'b'.repeat(64),text:'P1 #BBBBBBBB RUNNING',state:'R'}
 const row={slot:0,observed_at:0,status:'U',five_remaining:null,five_reset:null,week_remaining:null,week_reset:null};const quota={kind:'quota',roster_revision:1,confirmed_at:1704067200,rows:[row]}
 assert.equal(f.pipe.send({...task,text:'P1 #BBBBBBBB DONE'}),false);assert.equal(f.pipe.send({...task,text:'P1 #CCCCCCCC RUNNING'}),false);assert.equal(f.pipe.send({...quota,rows:[{...row,slot:1}]}),false)
 assert.equal(f.pipe.send(task),true);assert.equal(f.pipe.send(quota),true);f.pipe.read(j({kind:'channel',role:'control',state:'disconnected'}));f.pipe.read(j({kind:'channel',role:'control',state:'connected'}));
 assert.equal(f.pipe.send({...quota,roster_revision:2}),true);assert.equal(f.pipe.read(j({kind:'quota-result',roster_revision:1,result:'committed'})),true);assert.equal(f.pipe.read(j({kind:'task-result',attempt_id:1,result:'accepted'})),true);assert.equal(f.events.filter(e=>e.kind.endsWith('-result')).length,0);assert.equal(f.pipe.read(j({kind:'quota-result',roster_revision:2,result:'committed'})),true);assert.equal(f.events.filter(e=>e.kind.endsWith('-result')).length,1)
})

test('dashboard without voice consent discards physical PTT, and scope change during capture never forwards',()=>{
 const s={profileId:'p1',projectId:'dashboard',chatId:'dashboard',deviceSession:'d1',consumerSession:'dashboard',routeEpoch:'e1'};let active=null;const pcm=[]
 const p=createDevicePipe29({scope:s,currentScope:()=>s,authorized:()=>true,writeLine:()=>true,captureVoiceScope:()=>active,voiceAuthorized:v=>active===v,onPCM:(b,d,v)=>(pcm.push(v),true),maxFrames:6});p.read(ready)
 const phrase=()=>Buffer.concat([packet('B'),...Array.from({length:5},()=>packet('F',Buffer.alloc(640))),packet('E')]);assert.equal(p.read(phrase()),true);assert.equal(pcm.length,0);active={id:'voice-1'};p.read(packet('B'));p.read(packet('F',Buffer.alloc(640)));active={id:'voice-2'};p.read(packet('F',Buffer.alloc(640)));p.read(packet('E'));assert.equal(pcm.length,0);assert.equal(p.read(phrase()),true);assert.equal(pcm.length,1);assert.equal(pcm[0].id,'voice-2')
})

test('notice consent is explicit, revoke blocks queued result and never forwards stale notice success',()=>{
 const f=fixture();f.pipe.read(ready);const n={kind:'notice',event_id:'m5-quota:'+'c'.repeat(64),notice_type:'quota-restored',slot:0,at:1704067200,expires:1704067300,roster_revision:1};assert.equal(f.pipe.send(n),false);assert.equal(f.pipe.send({kind:'notice-consent',tasks:false,quota:true}),true);assert.equal(f.pipe.send(n),true);assert.equal(f.pipe.read(j({kind:'notice-result',event_id:n.event_id,result:'queued'})),true);assert.equal(f.pipe.send({kind:'notice-consent',tasks:false,quota:false}),true);assert.equal(f.pipe.read(j({kind:'notice-result',event_id:n.event_id,result:'delivered'})),true);assert.equal(f.events.filter(e=>e.kind==='notice-result').length,1);assert.equal(f.pipe.send(n),false)
})
