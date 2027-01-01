'use strict'
const {test}=require('node:test'),a=require('assert/strict')
const {createM5TaskOutput29}=require('../main/m5-task-output-29')
const t0=1700000000000
const pipe={profileId:'primary',projectId:'project',chatId:'selected-chat',deviceSession:'device-1',consumerSession:'consumer-1',routeEpoch:'route-1'}
const command=(over={})=>({turnId:'turn-1',projectId:'project',chatId:'other-chat',provider:'codex',label:'secret title',status:'thinking',updatedAt:t0,startedAt:t0,endedAt:null,active:true,quotaStop:false,...over})
const poolRow=(over={})=>({id:'planner:primary:task-1',source:'planner',sourceId:'task-1',profileId:'primary',projectId:'project',chatId:'other-chat',status:'completed',recordedStatus:'done',completionProof:'planner-receipt',updatedAt:t0,createdAt:t0-1000,issues:[],label:'secret task title',latestAttemptId:'attempt-1',latestAttemptStatus:'result',...over})
const pool=(rows=[],over={})=>({version:1,profileId:'primary',rows,total:rows.length,truncated:false,sources:{planner:{state:'ok'},recovery:{state:'ok'},scheduled:{state:'ok'},workflow:{state:'ok'},goal:{state:'ok'}},...over})
function fixture({scope:initial={},sources={},send=()=>true,maxRecords}={}){
 let t=t0,scope={...pipe,authorized:true,shareTasksEnabled:true,connected:true,...initial},data={profileId:'primary',commandRows:[command()],pool:pool(),...sources},reads=0,write=send
 const sent=[]
 const o=createM5TaskOutput29({readScope:()=>scope,readSources:()=>{reads++;return typeof data==='function'?data():data},send:r=>{sent.push(r);return write(r)},now:()=>t,...(maxRecords?{maxRecords}:{})})
 const exactPipe=()=>Object.fromEntries(Object.keys(pipe).map(k=>[k,scope[k]]))
 return {o,sent,reads:()=>reads,time:()=>t,advance:n=>t+=n,setScope:v=>scope={...scope,...v},setData:d=>data=d,write:f=>write=f,pipe:exactPipe,ack:(result='accepted',attempt=sent.at(-1)?.attempt_id,p=exactPipe())=>o.receive({kind:'task-result',attempt_id:attempt,result},p),data:(rows,rowsPool=pool(),links)=>({profileId:scope.profileId,commandRows:rows,pool:rowsPool,...(links===undefined?{}:{links})})}
}
test('deny by default unless exact current device authority and separate task opt-in; no journal read',()=>{
 for(const scope of [{authorized:false},{shareTasksEnabled:false},{connected:false},{deviceSession:''},{profileSlot:6}]){
  const x=fixture({scope});a.equal(x.o.tick(),false);a.equal(x.reads(),0);a.equal(x.sent.length,0)
 }
})
test('actual active local command produces only opaque bounded stage; exact ACK and genuine higher source update',()=>{
 const x=fixture();a.equal(x.o.tick(),true);const r=x.sent[0]
 a.deepEqual(Object.keys(r).sort(),['attempt_id','event_id','kind','state','text']);a.match(r.event_id,/^m5-task:[0-9a-f]{64}$/);a.match(r.text,/^P1 #[0-9A-F]{8} THINKING$/);a.equal(r.state,'R')
 a(!JSON.stringify(r).match(/secret|other-chat|project|primary|turn-1/));a.equal(x.ack('accepted',r.attempt_id+1),false)
 a.equal(x.ack('accepted',r.attempt_id,{...pipe,deviceSession:'other'}),false);a.equal(x.ack(),true)
 x.advance(50000);a.equal(x.o.tick(),false);a.equal(x.sent.length,1)
 x.setData(x.data([command({updatedAt:x.time(),status:'editing'})]));a.equal(x.o.tick(),true)
 a.equal(x.sent[1].event_id,r.event_id);a.match(x.sent[1].text,/ EDITING$/);a(x.sent[1].attempt_id>r.attempt_id)
})
test('only current actual active rows; stale, future, duplicate, foreign, quota stop and unknown never R',()=>{
 for(const rows of [[command({active:false})],[command({active:null})],[command({status:'unknown'})],[command({endedAt:t0})],[command({updatedAt:t0-90001})],[command({updatedAt:t0+1})],[command({quotaStop:true})],[command(),command({status:'editing'})],[command({provider:'light'})]]){
  const x=fixture({sources:{commandRows:rows}});a.equal(x.o.tick(),false);a.equal(x.sent.length,0)
 }
 const x=fixture({sources:{profileId:'other'}});a.equal(x.o.tick(),false)
})
test('provider turn completed/error/cancelled is never logical D/E; missing or invalid proof is not completion',()=>{
 for(const status of ['completed','error','cancelled']){const x=fixture({sources:{commandRows:[command({status,active:false,endedAt:t0})]}});a.equal(x.o.tick(),false)}
 for(const rows of [[poolRow({completionProof:null})],[poolRow({completionProof:'provider-finished'})],[poolRow({status:'review-required'})],[poolRow({issues:['conflict']})],[poolRow({profileId:'other'})],[poolRow({updatedAt:t0-90001})],[poolRow(),poolRow({completionProof:null})]]){
  const x=fixture({sources:{commandRows:[],pool:pool(rows)}});a.equal(x.o.tick(),false)
 }
 const x=fixture({sources:{commandRows:[],pool:pool([poolRow()],{sources:{planner:{state:'partial'}}})}});a.equal(x.o.tick(),false)
})
test('confirmed exact fresh logical completion emits D, no personal labels and no repeated terminal',()=>{
 const x=fixture({sources:{commandRows:[],pool:pool([poolRow()])}});a.equal(x.o.tick(),true);const r=x.sent[0];a.equal(r.state,'D');a.match(r.text,/ DONE$/);a(!JSON.stringify(r).includes('secret'));a.equal(x.ack(),true);x.advance(50000);a.equal(x.o.tick(),false)
})
test('exact trusted planner turn link updates same opaque card R to D, no completion until true logical receipt',()=>{
 const link={source:'planner',sourceId:'task-1',projectId:'project',chatId:'other-chat',turnId:'turn-1',attemptId:'attempt-1'}
 const running=poolRow({status:'active-unverified',recordedStatus:'open',completionProof:null,latestAttemptStatus:'running'})
 const x=fixture({sources:{pool:pool([running]),links:[link]}});a.equal(x.o.tick(),true);const r=x.sent[0];a.equal(x.ack(),true)
 x.advance(2000);x.setData(x.data([command({active:false,status:'completed',endedAt:x.time(),updatedAt:x.time()})],pool([poolRow({status:'review-required',completionProof:null,updatedAt:x.time()})]),[link]));a.equal(x.o.tick(),false)
 x.advance(2000);x.setData(x.data([command({active:false,status:'completed',endedAt:x.time(),updatedAt:x.time()})],pool([poolRow({updatedAt:x.time()})]),[link]));a.equal(x.o.tick(),true);a.equal(x.sent[1].state,'D');a.equal(x.sent[1].event_id,r.event_id)
})
test('ambiguous/wrong attempt link or concurrent active chat does not forge D',()=>{
 const l={source:'planner',sourceId:'task-1',projectId:'project',chatId:'other-chat',turnId:'turn-1',attemptId:'bad'}
 for(const links of [[l],[{...l,attemptId:'attempt-1'},{...l,attemptId:'attempt-1'}]]){
  const x=fixture({sources:{commandRows:[command({active:false,status:'completed',endedAt:t0})],pool:pool([poolRow()]),links}});a.equal(x.o.tick(),false)
 }
 const x=fixture({sources:{pool:pool([poolRow()])}});a.equal(x.o.tick(),true);a.equal(x.sent[0].state,'R')
})
test('busy retry only current source remains live; disappearance/failed source read cannot refresh old R',()=>{
 const x=fixture();a.equal(x.o.tick(),true);a.equal(x.ack('busy'),true);x.advance(2001);x.setData(x.data([]));a.equal(x.o.tick(),false);a.equal(x.sent.length,1)
 x.setData(()=>{throw Error('journal unavailable')});a.equal(x.o.tick(),false)
 x.advance(1);x.setData(x.data([command({updatedAt:x.time(),status:'checking'})]));a.equal(x.o.tick(),true);a.equal(x.sent[1].state,'R')
})
test('timeout or uncertain write fences further output and late receipts until actual new transport',()=>{
 const x=fixture();a.equal(x.o.tick(),true);const old=x.sent[0].attempt_id;x.advance(5000);a.equal(x.o.tick(),false);a.equal(x.o.status().state,'uncertain');a.equal(x.ack('accepted',old),false)
 x.advance(20000);x.setData(x.data([command({updatedAt:x.time(),status:'checking'})]));a.equal(x.o.tick(),false)
 x.setScope({deviceSession:'device-2'});a.equal(x.o.tick(),true);a(x.sent[1].attempt_id>old);a.equal(x.ack('accepted',old,pipe),false);a.equal(x.ack(),true)
 const y=fixture({send:()=>false});a.equal(y.o.tick(),false);a.equal(y.o.status().state,'uncertain');y.advance(10000);a.equal(y.o.tick(),false)
})
test('control disconnect fences same binding until real reconnect; no cross-epoch receipt',()=>{
 const x=fixture();a.equal(x.o.tick(),true);const old=x.sent[0].attempt_id
 a.equal(x.o.receive({kind:'channel',role:'control',state:'disconnected'},pipe),true);a.equal(x.o.tick(),false);a.equal(x.ack('accepted',old),false)
 a.equal(x.o.receive({kind:'channel',role:'control',state:'connected'},pipe),true);x.advance(2000);x.setData(x.data([command({updatedAt:x.time(),status:'editing'})]));a.equal(x.o.tick(),true);a(x.sent[1].attempt_id>old);a.equal(x.ack('accepted',old),false)
})
test('revoked owner during source collection never transmits and old ACK denied',()=>{
 const x=fixture();x.setData(()=>{x.setScope({shareTasksEnabled:false});return x.data([command()])});a.equal(x.o.tick(),false);a.equal(x.sent.length,0)
 const y=fixture();a.equal(y.o.tick(),true);y.setScope({authorized:false});a.equal(y.ack(),false);a.equal(y.o.tick(),false);a.equal(y.o.status().state,'disconnected')
})
test('actual task-pool receipt rules: verified recovery completion vs missing proof',()=>{
 const {snapshotTaskPool}=require('../main/task-pool-view')
 const r={id:'rec-1',profile:'primary',projectId:'project',chatId:'other-chat',root:'C:/synthetic',status:'completed',turnId:'turn-1',threadId:'thread',providerTurnId:'provider-turn',provider:'codex',accountIdentity:'a'.repeat(64),promptHash:'b'.repeat(64),resultHash:'c'.repeat(64),messageIndex:0,assistantMessageIndex:1,updatedAt:t0,createdAt:t0-1000,label:'secret raw title'}
 for(const [row,expected] of [[r,true],[{...r,resultHash:null},false]]){
  const x=fixture({sources:{commandRows:[],pool:snapshotTaskPool({profileId:'primary',recovery:[row]})}});a.equal(x.o.tick(),expected)
  if(expected)a.equal(x.sent[0].state,'D')
 }
})
