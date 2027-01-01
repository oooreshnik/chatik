'use strict'
const {test}=require('node:test'),a=require('assert/strict')
const {createM5TaskProjection,validDisplayText,MAX_SLOTS,DEVICE_TTL,ACK_TIMEOUT}=require('../main/m5-task-projection')
const baseScope={profileId:'profile-PRIVATE',projectId:'project-PRIVATE',chatId:'chat-PRIVATE',taskId:'task-PRIVATE'}
function fixture(opts={}){
 let time=1000000,authorized=true
 const p=createM5TaskProjection({now:()=>time,authorizeScope:s=>authorized&&s.profileId==='profile-PRIVATE',profileSlot:()=>1,...opts})
 let n=0
 const event=(state='running',revision=++n,extras={})=>({schemaVersion:1,eventId:'real-event-'+revision,kind:'task.status',scope:{...baseScope},state,at:time,revision,...extras})
 const advance=ms=>{time+=ms}
 const sent=[]
 // FAKE transport: no subprocess, socket, bridge, files, COM or device I/O.
 function fakeSend(result='accepted'){
  const attempt=p.next();if(!attempt)return null
  sent.push(attempt.request);a.equal(p.ack(attempt,result),true);return attempt.request
 }
 return {p,event,advance,sent,fakeSend,deny:()=>{authorized=false},allow:()=>{authorized=true}}
}
test('default deny; strict scoped contract rejects non-task metadata and untrusted/extra fields',()=>{
 const f=fixture(),{p,event}=f
 a.equal(createM5TaskProjection().ingest(event()),false)
 a.equal(p.ingest(event('running',1,{schemaVersion:2})),false)
 a.equal(p.ingest(event('running',1,{kind:'quota.status'})),false)
 a.equal(p.ingest(event('running',1,{scope:{...baseScope,profileId:'other'}})),false)
 a.equal(p.ingest(event('running',1,{scope:{...baseScope,path:'C:/private'}})),false)
 a.equal(p.ingest(event('running',1,{scope:{...baseScope,chatId:'C:/private'}})),false)
 a.equal(p.ingest(event('running',1,{stage:'Bearer-private'})),false)
 a.equal(p.ingest(event('running',1,{prompt:'secret'})),false)
 a.equal(p.ingest(event('running',1,{confirmed:'yes'})),false)
 a.equal(p.ingest(event('running',1,{revision:undefined})),false)
 a.equal(p.next(),null)
})
test('DTO only allowlisted text and opaque stable event ID; stage and revision update same logical task',()=>{
 const {p,event,fakeSend,advance}=fixture()
 a.equal(p.ingest(event('running',1,{stage:'reading'})),true)
 const x=fakeSend();a.deepEqual(Object.keys(x).sort(),['event_id','kind','state','text'])
 a.equal(x.kind,'task');a.equal(x.state,'R');a.match(x.event_id,/^m5-task:[a-f0-9]{64}$/);a.match(x.text,/^P1 #[A-F0-9]{8} READING$/)
 const raw=JSON.stringify(x);a.ok(!/PRIVATE|real-event|prompt|credentials/.test(raw))
 a.equal(p.ingest(event('running',2,{stage:'testing'})),true);a.equal(p.next(),null);advance(1100)
 const y=fakeSend();a.equal(y.event_id,x.event_id);a.equal(y.state,'R');a.match(y.text,/ TESTING$/)
 const other=fixture({authorizeScope:()=>true,profileSlot:()=>2})
 other.p.ingest(other.event('running',1,{scope:{...baseScope,profileId:'profile-other'}}))
 a.notEqual(other.fakeSend().event_id,x.event_id)
 const restart=fixture();restart.p.ingest(restart.event('running',99));a.equal(restart.fakeSend().event_id,x.event_id)
})
test('Bridge supported ASCII/Russian only, character and UTF8-byte bounds',()=>{
 a.equal(validDisplayText('A'.repeat(48)),true)
 a.equal(validDisplayText('\u0416'.repeat(48)),true)
 a.equal(validDisplayText('\u0401\u0451'),true)
 for(const x of ['','   ','A'.repeat(49),'\u0416'.repeat(49),'A\nB','\u00e9','\u{1f916}','\u202e','\u00a0'])a.equal(validDisplayText(x),false)
})
test('latest revisions coalesce; reject duplicate, older revision and backwards observed time',()=>{
 const {p,event,fakeSend,advance}=fixture()
 a.equal(p.ingest(event('running',1,{stage:'reading'})),true);advance(100)
 a.equal(p.ingest(event('running',2,{stage:'editing'})),true)
 a.equal(p.ingest(event('running',2)),false);a.equal(p.ingest(event('running',1)),false)
 a.equal(p.ingest(event('running',3,{at:1000000})),false)
 a.match(fakeSend().text,/ EDITING$/);a.equal(p.next(),null)
})
test('freshness requires a genuine higher-revision snapshot, no synthetic heartbeats, and stale/future rejected',()=>{
 const {p,event,fakeSend,advance}=fixture({freshnessMs:90000,refreshMs:45000})
 a.equal(p.ingest(event('running',1)),true);const x=fakeSend();advance(46000)
 a.equal(p.next(),null) // old accepted event not replayed merely because the clock ticked
 a.equal(p.ingest(event('running',2)),true);a.equal(fakeSend().event_id,x.event_id)
 advance(91000);a.equal(p.ingest(event('running',3,{at:1000000})),false);a.equal(p.next(),null)
 a.equal(p.ingest(event('running',3,{at:999999999})),false)
})
test('an unchanged, new true snapshot may refresh only after pacing; stage changes earlier',()=>{
 const {p,event,fakeSend,advance}=fixture()
 p.ingest(event('running',1));fakeSend();advance(2000)
 p.ingest(event('running',2));a.equal(p.next(),null)
 p.ingest(event('running',3,{stage:'reading'}));a.match(fakeSend().text,/READING/)
 advance(46000);p.ingest(event('running',4,{stage:'reading'}));a.equal(fakeSend().state,'R')
})
test('no terminal from unconfirmed completion; genuine confirmed D is monotonic and does not repeat',()=>{
 const {p,event,fakeSend,advance}=fixture()
 p.ingest(event('running',1));const r=fakeSend();advance(2000)
 a.equal(p.ingest(event('completed',2)),true);a.equal(p.next(),null)
 a.equal(p.ingest(event('completed',3,{confirmed:true})),true)
 const d=fakeSend();a.equal(d.state,'D');a.equal(d.event_id,r.event_id)
 advance(50000);a.equal(p.ingest(event('running',4)),false);a.equal(p.ingest(event('failed',4)),false)
 a.equal(p.ingest(event('completed',4,{confirmed:true})),true);a.equal(p.next(),null)
})
test('explicit failed = E, cancelled/waiting/unknown/queued are not falsely represented as R/D/E',()=>{
 const f=fixture(),{p,event,fakeSend,advance}=f
 for(const [i,s] of ['queued','waiting','waiting-quota','scheduled','unknown'].entries()){
  a.equal(p.ingest(event(s,i+1)),true);a.equal(p.next(),null)
 }
 p.ingest(event('running',6));fakeSend();advance(2000)
 p.ingest(event('failed',7));a.equal(fakeSend().state,'E');advance(2000)
 a.equal(p.ingest(event('running',8)),false)
 const c=fixture();c.p.ingest(c.event('cancelled',1));a.equal(c.p.next(),null);a.equal(c.p.ingest(c.event('running',2)),false)
})
test('four physical task slots: other queued rows wait; no forced eviction or quota-as-task',()=>{
 a.equal(MAX_SLOTS,4)
 const {p,event,fakeSend,advance}=fixture()
 for(let i=1;i<=5;i++)a.equal(p.ingest(event('running',1,{scope:{...baseScope,taskId:'task-'+i}})),true)
 for(let i=0;i<4;i++){a.ok(fakeSend());advance(1200)}
 a.equal(p.status().reserved,4);a.equal(p.next(),null)
 advance(DEVICE_TTL+10000)
 a.equal(p.ingest(event('running',2,{scope:{...baseScope,taskId:'task-5'}})),true)
 a.ok(fakeSend())
})
test('busy retry with backoff and latest payload; ack only same actual offered object',()=>{
 const {p,event,advance}=fixture()
 p.ingest(event('running',1,{stage:'reading'}));const x=p.next();a.ok(x)
 a.equal(p.ack({...x},'accepted'),false);a.equal(p.ack(x,'busy'),true);a.equal(p.status().reserved,0)
 p.ingest(event('running',2,{stage:'testing'}));advance(1999);a.equal(p.next(),null);advance(1)
 const y=p.next();a.equal(y.request.event_id,x.request.event_id);a.match(y.request.text,/TESTING/)
 a.equal(p.ack(x,'accepted'),false);a.equal(p.ack(y,'accepted'),true)
})
test('uncertain timeout reserves slot and bounded retry; queued/delivered/read are not TASK ack',()=>{
 const {p,event,advance}=fixture();p.ingest(event())
 const first=p.next();for(const result of ['queued','delivered','read'])a.equal(p.ack(first,result),false)
 a.equal(p.status().inflight,true);advance(ACK_TIMEOUT);a.equal(p.ack(first,'accepted'),false)
 a.equal(p.next(),null);a.equal(p.status().reserved,1);advance(2000)
 const retry=p.next();a.equal(retry.request.event_id,first.request.event_id)
 a.equal(p.ack(retry,'accepted'),true);a.equal(p.next(),null)
})
test('new revision during in-flight accepted older response cannot discard latest',()=>{
 const {p,event,advance}=fixture();p.ingest(event('running',1));const first=p.next()
 p.ingest(event('completed',2,{confirmed:true}));a.equal(p.ack(first,'accepted'),true)
 advance(1200);const second=p.next();a.equal(second.revision,2);a.equal(second.request.state,'D')
 a.equal(p.ack(second,'accepted'),true)
})
test('conflict/denied/invalid fail closed, do not create new IDs to overwrite',()=>{
 for(const bad of ['conflict','denied','invalid','storage_error']){
  const {p,event,fakeSend,advance}=fixture()
  p.ingest(event('running',1));fakeSend(bad);advance(30000);p.ingest(event('running',2))
  a.equal(p.next(),null);a.equal(p.status().blocked,1)
 }
})
test('permission rechecked before dispatch; opt-out clear invalidates in-flight offer',()=>{
 const f=fixture();f.p.ingest(f.event('running',1));f.deny()
 a.equal(f.p.next(),null);a.equal(f.p.ingest(f.event('running',2)),false)
 f.allow();const old=f.p.next();a.ok(old)
 f.deny();f.p.clear();a.equal(f.p.ack(old,'accepted'),false);a.equal(f.p.next(),null)
 a.deepEqual(f.p.status(),{records:0,reserved:0,pending:0,blocked:0,inflight:false})
})
test('bounded ledger preserves fences rather than evicting old terminals or changing slot identity',()=>{
 let slot=1;const {p,event}=fixture({maxRecords:4,profileSlot:()=>slot})
 for(let i=1;i<=4;i++)a.equal(p.ingest(event('completed',1,{confirmed:true,scope:{...baseScope,taskId:'x'+i}})),true)
 a.equal(p.ingest(event('running',1,{scope:{...baseScope,taskId:'x5'}})),false)
 a.equal(p.ingest(event('running',2,{scope:{...baseScope,taskId:'x1'}})),false)
 slot=2;a.equal(p.ingest(event('completed',2,{confirmed:true,scope:{...baseScope,taskId:'x1'}})),false);a.equal(p.next(),null)
})

test('already acknowledged R then waiting/cancelled/unknown does not refresh or fake terminal',()=>{
 for(const s of ['waiting','waiting-quota','cancelled','queued','unknown']){
  const {p,event,fakeSend,advance}=fixture()
  p.ingest(event('running',1));a.equal(fakeSend().state,'R');advance(2000)
  a.equal(p.ingest(event(s,2)),true);a.equal(p.next(),null);advance(130000);a.equal(p.next(),null)
 }
})
