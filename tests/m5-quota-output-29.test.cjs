'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createM5QuotaOutput29,ACK_TIMEOUT}=require('../main/m5-quota-output-29')
const {createDevicePipe29}=require('../main/device-pipe-controller-29')
const {normalizeCodexQuotaRead,quotaObservationView}=require('../main/provider-quota')
const {createQuotaPeerPublisher29,createQuotaPeerReceiver29}=require('../main/quota-peer-share-29')
const crypto=require('node:crypto')
const T=Date.UTC(2027,0,1,12),H=3600000,DAY=24*H
const OWNER='primary',PEER='a1111111-1111-4111-8111-111111111111',PEER2='b1111111-1111-4111-8111-111111111111'
const epoch='fixture_epoch'
const account={userId:'private-fixture-account',account:{type:'chatgpt',email:'private@example.invalid',workspaceName:'Private Workspace'}}
const sample=(at=T,permission=true,five=35,reset=T+H,weekly=48)=>normalizeCodexQuotaRead({accountId:'private-provider-id',ordinaryUsageAllowed:permission,rateLimits:{limitId:'codex',primary:{windowDurationMins:300,usedPercent:five,resetsAt:reset/1000},secondary:{windowDurationMins:10080,usedPercent:weekly,resetsAt:(T+DAY)/1000}}},{profileId:OWNER,epoch,scopeConfirmed:true,before:account,after:account,checkedAt:at})
const U=slot=>({slot,observed_at:0,status:'U',five_remaining:null,five_reset:null,week_remaining:null,week_reset:null})
const peer=(profileId=PEER,at=T,remaining=23)=>({profileId,scopeTag:'a'.repeat(64),row:{slot:0,observed_at:at/1000,status:'F',five_remaining:remaining,five_reset:(T+H)/1000,week_remaining:45,week_reset:(T+DAY)/1000}})
const packet=(tag,b=Buffer.alloc(0))=>Buffer.concat([Buffer.from([tag.charCodeAt(0),b.length>>8,b.length&255]),b])
const j=o=>packet('J',Buffer.from(JSON.stringify(o)))
function rig({enabled=true,notify=true}={}){
 let time=T,authorized=true,localQuotaEnabled=enabled,notifyQuotaRestored=notify,own=sample(),obsState='current',peers=[peer()],sourceReads=0,stalls=0
 const scope={profileId:OWNER,projectId:'dashboard',chatId:'dashboard',deviceSession:'device_1',consumerSession:'dashboard',routeEpoch:'route_1'}
 let peerSource=()=>peers
 const writes=[],commits=[],alerts=[],closed=[]
 let output
 const pipe=createDevicePipe29({scope,currentScope:()=>scope,authorized:()=>authorized,writeLine:l=>(writes.push(JSON.parse(l)),true),onPCM:()=>true,onStatus:(e,s)=>output?.handleStatus(e,s),onClosed:r=>closed.push(r),now:()=>time})
 output=createM5QuotaOutput29({binding:()=>({pipe,scope,authorized,localQuotaEnabled,notifyQuotaRestored}),sources:()=>{sourceReads++;return {profileId:OWNER,epoch,observation:own,observationState:obsState,peers:peerSource()}},now:()=>time,onCommitted:e=>commits.push(e),onRestoreCandidate:e=>alerts.push(e),onStalled:()=>stalls++})
 const send=o=>pipe.read(j(o))
 send({kind:'listening'});send({kind:'channel',role:'control',state:'connected'})
 return {pipe,output,writes,commits,alerts,closed,scope,sourceReads:()=>sourceReads,stalls:()=>stalls,
  enable:x=>{localQuotaEnabled=x},notify:x=>{notifyQuotaRestored=x},authorize:x=>{authorized=x},time:x=>{time=x},setObs:(o,state='current')=>{own=o;obsState=state},peers:x=>{peers=x},peerSource:f=>{peerSource=f},
  ack:(revision=writes.at(-1)?.roster_revision,result='committed')=>send({kind:'quota-result',roster_revision:revision,result}),channel:(role,state)=>send({kind:'channel',role,state})}
}
test('device view requires owner opt-in; no voice channel required; exact CQ data and actual ACK only',()=>{
 const f=rig({enabled:false})
 assert(f.output.tick());assert.deepEqual(f.writes[0].rows,[]);assert.equal(f.sourceReads(),0);assert.equal(f.output.status().committed,false)
 assert(f.ack());assert.equal(f.output.status().committed,true);assert.equal(f.output.tick(),false)
 f.enable(true);assert(f.output.tick());const r=f.writes[1]
 assert.deepEqual(Object.keys(r).sort(),['confirmed_at','kind','roster_revision','rows']);assert.equal(r.rows.length,2)
 assert.deepEqual(r.rows[0],{slot:0,observed_at:T/1000,status:'F',five_remaining:65,five_reset:(T+H)/1000,week_remaining:52,week_reset:(T+DAY)/1000})
 assert.equal(r.rows[1].five_remaining,23);assert.equal(r.rows[1].slot,1)
 for(const secret of [OWNER,PEER,epoch,'private-fixture-account','private-provider-id','private@example.invalid','private'])assert(!JSON.stringify(r).includes(secret))
 assert.equal(f.output.status().state,'awaiting-ack');assert(f.ack());assert.equal(f.output.status().committed,true);assert.equal(f.commits.at(-1).count,2);assert.equal(f.output.tick(),false)
})
test('owner opt-out during pending is superseded, never reports old commit, then clears in full',()=>{
 const f=rig();assert(f.output.tick());f.enable(false);assert.equal(f.output.tick(),false);assert(f.ack())
 assert.equal(f.output.status().state,'superseded');assert.equal(f.commits.length,0)
 assert(f.output.tick());assert.deepEqual(f.writes.at(-1).rows,[]);assert(f.ack());assert.equal(f.commits.at(-1).count,0)
 assert(f.writes[1].roster_revision>f.writes[0].roster_revision)
})
test('current device consent controls local and peer rows; peer revoke/reorder while pending forces replacement',()=>{
 const f=rig();f.peers([peer(PEER2,T,11),peer(PEER,T,22)]);assert(f.output.tick());assert.deepEqual(f.writes[0].rows.map(r=>r.five_remaining),[65,22,11])
 f.peers([peer(PEER2,T,11)]);assert(f.ack());assert.equal(f.output.status().state,'superseded');assert.equal(f.commits.length,0)
 assert(f.output.tick());assert.deepEqual(f.writes.at(-1).rows.map(r=>r.five_remaining),[65,11]);assert(f.ack())
 f.peers([{...peer(PEER),row:U(0)},{...peer(PEER2),scopeTag:'untrusted'}]);assert(f.output.tick());assert.deepEqual(f.writes.at(-1).rows[1],U(1));assert.equal(f.writes.at(-1).rows.length,2)
})
test('actual pipe refuses while recording; no interruption or quota delivery until release',()=>{
 const f=rig();f.channel('voice','connected');f.pipe.read(packet('B'));assert.equal(f.output.tick(),false);assert.equal(f.writes.length,0);assert.equal(f.sourceReads(),0)
 f.pipe.read(packet('A'));assert(f.output.tick());assert(f.ack())
})
test('control disconnect fences old physical ACK, reconnect reissues complete current roster',()=>{
 const f=rig();assert(f.output.tick());const first=f.writes[0].roster_revision
 f.channel('control','disconnected');assert.equal(f.output.status().committed,false)
 f.channel('control','connected');assert(f.output.tick());assert(f.writes[1].roster_revision>first)
 assert(f.ack(first));assert.equal(f.commits.length,0);assert(f.ack());assert.equal(f.commits.length,1)
})
test('no numbers from unknown, stale peer, duplicate or invalid scope; local stale explicitly S',()=>{
 const f=rig();f.setObs(null,'unknown');f.peers([peer(PEER),peer(PEER),{...peer(PEER2),scopeTag:'invalid'}]);assert(f.output.tick());assert.deepEqual(f.writes[0].rows,[U(0)]);assert(f.ack())
 f.setObs(sample(),'current');f.peers([]);assert(f.output.tick());assert(f.ack())
 f.time(T+91000);f.setObs(sample(),'stale');f.peers([peer()]);assert(f.output.tick());assert.equal(f.writes.at(-1).rows.length,1);assert.equal(f.writes.at(-1).rows[0].status,'S');assert.equal(f.writes.at(-1).rows[0].five_remaining,65)
})
test('local confirmed restore notification candidate only after matching committed roster; no duplicate',()=>{
 const f=rig();f.peers([]);f.setObs(sample(T,false,100));assert(f.output.tick());assert(f.ack());assert.equal(f.alerts.length,0)
 f.time(T+H+1000);f.setObs(sample(T+H+1000,true,9,T+6*H));assert(f.output.tick());assert.equal(f.alerts.length,0)
 assert(f.ack());assert.equal(f.alerts.length,1);assert.match(f.alerts[0].event_id,/^m5-quota:[a-f0-9]{64}$/);assert.equal(f.alerts[0].slot,0);assert.equal(f.output.tick(),false);assert.equal(f.alerts.length,1)
})
test('no restore alert if opted out or identity/current permission changes before receipt',()=>{
 for(const change of [f=>f.notify(false),f=>f.enable(false),f=>f.setObs(sample(T+H+1000,false,9,T+6*H))]){
  const f=rig();f.peers([]);f.setObs(sample(T,false,100));assert(f.output.tick());assert(f.ack());f.time(T+H+1000);f.setObs(sample(T+H+1000,true,9,T+6*H));assert(f.output.tick());change(f);assert(f.ack());assert.equal(f.alerts.length,0)
 }
})
test('timeout late ACK is not committed; failed receipt retries with higher transport revision; revoked owner sends nothing',()=>{
 const f=rig();assert(f.output.tick());f.time(T+ACK_TIMEOUT);assert.equal(f.output.tick(),false);assert.equal(f.stalls(),1);assert.equal(f.output.status().committed,false)
 assert(f.ack());assert.equal(f.commits.length,0);assert.equal(f.output.status().state,'unconfirmed');assert(f.output.tick());assert(f.ack(undefined,'failed'));assert.equal(f.output.status().committed,false)
 f.authorize(false);assert.equal(f.output.tick(),false);assert.equal(f.output.status().committed,false)
})

test('actual signed peer receiver output drives M5 F/U and sender opt-out removes row before next commit',()=>{
 const f=rig(),files=new Map(),key=crypto.generateKeyPairSync('ed25519').privateKey,secret=crypto.randomBytes(32)
 let consent={enabled:true,revision:1,recipients:[OWNER],deviceRecipients:[OWNER]},time=T
 const cipher={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'fixture-aes-gcm',
  encryptString(text){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',secret,iv);const b=Buffer.concat([c.update(text,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),b])},
  decryptString(bytes){const d=crypto.createDecipheriv('aes-256-gcm',secret,bytes.subarray(0,12));d.setAuthTag(bytes.subarray(12,28));return Buffer.concat([d.update(bytes.subarray(28)),d.final()]).toString('utf8')}}
 const profiles=()=>[OWNER,PEER].map(id=>({id,status:'active',running:true}))
 const store={read:(id,k)=>files.get(id+':'+k)??null,write:(k,b)=>files.set(PEER+':'+k,b),remove:k=>{files.delete(PEER+':'+k);return true}}
 const p=createQuotaPeerPublisher29({profileId:PEER,epoch:'c1111111-1111-4111-8111-111111111111',key,transportSafe:cipher,store,profiles,authorized:()=>true,consent:()=>consent,now:()=>time})
 const r=createQuotaPeerReceiver29({profileId:OWNER,transportSafe:cipher,store,profiles,authorized:()=>true,now:()=>time})
 const source=quotaObservationView(normalizeCodexQuotaRead({accountId:'peer-account',ordinaryUsageAllowed:true,rateLimits:{limitId:'codex',primary:{windowDurationMins:300,usedPercent:77,resetsAt:(T+H)/1000}}},{profileId:PEER,epoch,scopeConfirmed:true,before:account,after:account,checkedAt:T}),T)
 f.peerSource(()=>r.deviceViews())
 assert(p.publish(source));assert(f.output.tick());assert.equal(f.writes[0].rows[1].five_remaining,23);assert(f.ack())
 time=T+1000;f.time(time);assert(p.publish({...source,state:'stale'}));assert(f.output.tick());assert.deepEqual(f.writes.at(-1).rows[1],U(1));assert(f.ack())
 time=T+2000;f.time(time);assert(p.publish(source));assert(f.output.tick())
 consent={enabled:false,revision:2,recipients:[],deviceRecipients:[]};time=T+3000;f.time(time);assert(p.publish(null))
 assert(f.ack());assert.equal(f.output.status().state,'superseded');assert(f.output.tick());assert.equal(f.writes.at(-1).rows.length,1);assert(f.ack())
 for(const w of f.writes)assert(!JSON.stringify(w).includes('peer-account'))
})
