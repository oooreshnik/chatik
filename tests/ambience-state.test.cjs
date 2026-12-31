'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const esbuild=require(process.env.CHATIK_ESBUILD||'esbuild');
const result=esbuild.buildSync({entryPoints:[path.join(root,'renderer/ambience.mjs')],write:false,bundle:true,format:'cjs',platform:'node',loader:{'.css':'empty'}});
const moduleShim={exports:{}};
new Function('module','exports','require',result.outputFiles[0].text)(moduleShim,moduleShim.exports,require);
const {createActivityTracker,createAmbienceTransition,ambienceStatus}=moduleShim.exports;
const {rasterWave,motionMode}=moduleShim.exports;
assert.equal(motionMode('still'),'still')
assert.equal(motionMode('winter'),'winter')
assert.equal(motionMode('invalid'),'live')
const point=[143,271,2]
const waves=['idle','reading','editing','responding'].map(s=>{
 const v=createAmbienceTransition()
 v.set(s,0,true)
 const value=rasterWave(...point,...v.sample(1).slice(6))
 assert(value>=0&&value<=1)
 return value
})
assert.equal(waves[0],0)
assert.equal(new Set(waves).size,4)
let now=1000,updates=[];
const tracker=createActivityTracker((n,waiting,status,v)=>updates.push({...v}),()=>now);
const event=(phase,id,chatId,root,status)=>tracker.event({kind:'agent-work',phase,turnId:id,chatId,root,status});
tracker.selectChat({chatId:'one',root:'a'});
event('start','a1','one','a','thinking');assert.deepEqual(tracker.snapshot(),{count:1,waiting:false,state:'thinking',scoped:true});
event('start','b1','two','a','editing');assert.equal(tracker.count,2);assert.equal(tracker.snapshot().state,'thinking');
event('status','a1','one','b','approval');assert.equal(tracker.snapshot().state,'thinking');
event('end','a1','one','b','error');assert.equal(tracker.count,2);
event('status','a1','one','a','approval');assert.equal(tracker.snapshot().waiting,true);assert.equal(tracker.snapshot().state,'approval');
tracker.selectChat({chatId:'two',root:'a'});assert.equal(tracker.snapshot().state,'editing');assert.equal(tracker.snapshot().waiting,false);
event('end','a1','one','a','completed');assert.equal(tracker.snapshot().state,'editing');
event('end','b1','two','a','completed');assert.equal(tracker.snapshot().state,'completed');assert.equal(tracker.snapshot().count,0);
now+=1301;tracker.refresh();assert.equal(tracker.snapshot().state,'idle');
event('status','b1','two','a','editing');event('start','b1','two','a','editing');assert.equal(tracker.snapshot().state,'idle');
tracker.selectChat(null);event('start','c1','three','c','responding');assert.equal(tracker.snapshot().count,0);
tracker.set('local:lab','start');assert.equal(tracker.snapshot().count,1);tracker.set('local:lab','end');assert.equal(tracker.snapshot().count,0);
tracker.selectChat({chatId:'three',root:'c'});assert.equal(tracker.snapshot().state,'responding');
tracker.event({kind:'locked'});event('start','late','three','c','editing');assert.equal(tracker.count,0);
assert.equal(ambienceStatus('unrecognized'),'running');
const v=createAmbienceTransition(),initial=v.sample(0);
v.set('editing',0);assert.deepEqual(v.sample(0),initial);
const middle=v.sample(.3),end=v.sample(.6);
assert.ok(middle[3]>0&&middle[3]<end[3]);assert.equal(end[3],.17);
v.set('approval',.3);assert.deepEqual(v.sample(.3),middle);
assert.ok(v.sample(.9)[3]>.14&&v.sample(.9)[3]<.16);
v.set('idle',1,true);assert.deepEqual(v.sample(1),initial);
console.log('ambience-state: scoped lifetime, wrong root rejection, local fallback, terminal expiry, lock, and transition tests passed');
