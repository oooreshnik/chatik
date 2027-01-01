'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {buildOrchestratorOverview:build,legacyQuotaView:quota,controlReadinessView:ready}=require('../main/orchestrator-overview')
const now=1766200000000
const gate={workspace:true,authorized:true,pro:true,local:true,light:false,room:false,now}
const q={source:'account-read',checkedAt:now-1000,rows:[{kind:'primary',percent:100,observedAt:now-1000,until:now+60000}]}
test('legacy quota only exposes unverified state, no account, windows or permission',()=>{
 assert.deepEqual(quota('p1',q,now),{version:1,profileId:'p1',state:'unverified',checkedAt:now-1000})
 assert.equal(quota('p1',{...q,rows:[{...q.rows[0],until:now-1}]},now).state,'stale')
 assert.equal(quota('p1',{...q,rows:[{...q.rows[0],observedAt:now-120001}]},now).state,'stale')
 assert.equal(quota('p1',null,now).state,'unknown')
 assert.equal(quota('p1',{...q,source:'fake'},now).state,'unknown')
})
test('authorization denies full overview, including supplied task data',()=>{
 const v=build({authorized:false,profileId:'p1',now,active:{known:true,rows:[]},poolSources:{secret:'secret'}})
 assert.equal(v.available,false);assert.equal(v.local,null);assert.deepEqual(v.peers,[])
 assert.equal(build({authorized:true,profileId:'../p1',now}).available,false)
})
test('overview distinguishes local live observations, journal, peer aggregate',()=>{
 const v=build({authorized:true,profileId:'p1',profileName:'Local',now,
  active:{known:true,rows:[{projectId:'pr',chatId:'ch',turnId:'turn',provider:'codex',status:'working',providerStarted:true,projectName:'Project',chatTitle:'Chat',prompt:'private-prompt'}]},
  quota:q,peerSummaries:[{id:'p1',name:'self',asOf:now,summary:{coverage:'observed',active:99}},{id:'p2',name:'Peer',asOf:now-1000,summary:{coverage:'observed',active:2,unknownActive:0,secret:'peer-secret'},prompt:'peer-prompt'},{id:'p3',name:'Old',asOf:now-91000,summary:{coverage:'observed',active:4}}],
  poolSources:{scheduled:[],recovery:[],goals:[]}})
 assert.equal(v.local.activity.count,1);assert.equal(v.local.activity.rows[0].providerStarted,true)
 assert.equal(v.local.pool.profileId,'p1');assert.equal(v.local.pool.total,0)
 assert.equal(v.peers.length,2);assert.equal(v.peers[0].active,2);assert.equal(v.peers[1].state,'stale');assert.equal(v.peers[1].active,null)
 assert.equal(v.peers[0].quota.state,'unknown');assert.equal(v.local.quota.state,'unverified')
 assert(!JSON.stringify(v).match(/private-prompt|peer-secret|peer-prompt|remainingPercent/))
})
test('unknown or partial activity never implies zero actual tasks',()=>{
 const payload={authorized:true,profileId:'p1',now}
 assert.equal(build(payload).local.activity.count,null)
 assert.equal(build({...payload,active:{known:true,rows:[]}}).local.activity.count,0)
 assert.equal(build({...payload,active:{known:true,rows:[{status:'nonsense'}]}}).local.activity.state,'partial')
})
test('typed readiness preserves authorization, Pro, local and room gates',()=>{
 assert.equal(ready(gate).state,'eligible')
 for(const [field,value,state] of [['workspace',false,'workspace-not-ready'],['authorized',false,'authorization-required'],['pro',false,'pro-required'],['local',false,'connected-mode-required'],['light',true,'lite-mode'],['room',true,'room-mode']]){
  assert.equal(ready({...gate,[field]:value,config:{enabled:true,available:true,configurable:true}}).state,state)
 }
 assert.equal(ready({...gate,config:{enabled:false,configurable:false}}).state,'channel-storage-unavailable')
 assert.equal(ready({...gate,config:{enabled:false,configurable:true}}).state,'channel-disabled')
 assert.equal(ready({...gate,config:{enabled:true,available:true,configurable:true}}).state,'local-channel-ready')
})
test('readiness only reports a fresh real proof stage; otherwise unconfirmed',()=>{
 const config={enabled:true,available:false,configurable:true}
 for(const state of ['checking-cli','cli-not-found','codex-login-required','checking-route','route-unverified','checking-account','waiting-busy'])assert.equal(ready({...gate,config,proof:{state,observedAt:now-1}}).state,state)
 assert.equal(ready({...gate,config,proof:{state:'checking-cli',observedAt:now-120001}}).state,'account-proof-unconfirmed')
 assert.equal(ready({...gate,config,proof:{state:'peer-ready',observedAt:now-1}}).state,'account-proof-unconfirmed')
})
test('read-only IPC operations bypass initialization and follow no dispatch path',()=>{
 const source=fs.readFileSync(require.resolve('../main/workspace.js'),'utf8')
 for(const op of ['orchestrator:overview','command-center:readiness']){
  const index=source.indexOf(op);assert(index>=0,op)
  const segment=source.slice(index,index+1300);assert(/return/.test(segment),op)
 }
 assert(source.includes('overview:orchestratorOverview(other)'))
})

test('peer quotas only enter overview from independent main receiver, not activity or controls',()=>{
 const peer={id:'p2',name:'Peer',asOf:now,summary:{coverage:'observed',active:0,quota:{state:'observed',windows:[{remainingPercent:99}]}}}
 const q={profileId:'p2',state:'observed',checkedAt:now-1000,windows:[{durationMins:300,remainingPercent:65,resetAt:now+60000}],deviceAllowed:true,identity:'secret',permission:true}
 const v=build({authorized:true,profileId:'p1',now,peerSummaries:[peer],peerQuotas:[q]})
 assert.deepEqual(v.peers[0].quota,{version:1,profileId:'p2',state:'observed',checkedAt:now-1000,windows:[{durationMins:300,remainingPercent:65,resetAt:now+60000}]})
 for(const bad of [{...q,profileId:'other'},{...q,checkedAt:now-90001},{...q,state:'unknown'},{...q,windows:[{durationMins:300,remainingPercent:101,resetAt:null}]}]){
  assert.equal(build({authorized:true,profileId:'p1',now,peerSummaries:[peer],peerQuotas:[bad]}).peers[0].quota.state,'unknown')
 }
 assert.equal(build({authorized:true,profileId:'p1',now,peerSummaries:[peer],peerQuotas:[q,q]}).peers[0].quota.state,'unknown')
})
