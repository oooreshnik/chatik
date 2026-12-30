'use strict'
const assert=require('node:assert/strict')
const {createEgoChatScope}=require('../main/ego-chat-scope')
const {DEFAULT,DIRECT}=require('../main/ego-browser-session')
const a={profileId:'primary',projectId:'p',chatId:'a',root:'C:/project',windowId:1,accountStamp:'auth'}
const b={...a,chatId:'b'}
let scope=a,consent=false,events=[],operations=[],deferRead=null,confirmCalls=[]
function makeSession({authorized}){
 let connected=false,opened=false
 return {state:()=>({state:connected?'connected':'disconnected',connected:connected&&authorized(),eligible:authorized(),installed:true,operations:[],journal:[{event:'secret-other'}]}),
  discover:async()=>({available:true}),connect:async()=>{operations.push('connect');connected=true;return {connected:true}},
  navigate:async({url})=>{operations.push('navigate');opened=true;return {ok:true,url}},
  read:async()=>{assert(opened);operations.push('read');if(deferRead)await deferRead;return {url:'https://example.com/',title:'page',snapshot:'untrusted page',untrusted:true}},
  reset:async()=>{operations.push('reset');connected=false;return {cleanupConfirmed:true}}
 }
}
(async()=>{
 const api=createEgoChatScope({scope:()=>scope,makeSession,confirm:async x=>{confirmCalls.push(x);return consent},emit:x=>events.push(x)})
 const args={profile:DEFAULT,route:DIRECT,confirmed:true}
 assert.equal(api.state().owned,false);assert.equal(api.state().eligible,true)
 await assert.rejects(api.connect(args));assert.equal(operations.length,0)
 consent=true;await api.connect(args);assert.equal(api.state().owned,true)
 assert.equal(api.state().connected,true);assert.equal(api.state().journal.length,1)
 scope=b;api.sync();assert.equal(api.state().otherChat,true);assert.equal(api.state().owned,false);assert.equal(api.state().journal.length,0)
 await assert.rejects(api.read());await assert.rejects(api.connect(args));assert.throws(()=>api.disconnect())
 assert.equal(operations.includes('reset'),false)
 scope=a;api.sync();assert.equal(api.state().connected,true)
 consent=false;await assert.rejects(api.navigate({url:'https://example.com/',confirmed:true}));assert.equal(operations.includes('navigate'),false)
 consent=true;await assert.rejects(api.navigate({url:'http://127.0.0.1/',confirmed:true}));await api.navigate({url:'https://example.com/',confirmed:true})
 consent=false;await assert.rejects(api.command({action:'read',expectedScope:a,authority:()=>true,source:'voice'}));assert.equal(operations.includes('read'),false)
 consent=true;assert.equal((await api.command({action:'read',expectedScope:a,authority:()=>true,source:'agent'})).untrusted,true)
 await assert.rejects(api.command({action:'read',expectedScope:b,authority:()=>true,source:'voice'}))
 await assert.rejects(api.command({action:'fill',expectedScope:a,authority:()=>true,source:'voice'}))
 let resolve;deferRead=new Promise(r=>resolve=r);const job=api.read();await new Promise(r=>setImmediate(r))
 scope=b;api.sync();scope=a;api.sync();resolve();await assert.rejects(job);deferRead=null
 scope={...a,accountStamp:'new'};api.sync();await new Promise(r=>setImmediate(r));assert.equal(api.state().owned,false);assert.equal(operations.at(-1),'reset')
 scope=a;api.sync();await api.connect(args);assert.equal((await api.disconnect()).cleanupConfirmed,true)
 assert.equal(api.active(),false);assert.equal(api.state().owned,false)
 assert(confirmCalls.some(x=>x.action==='read'&&x.source==='agent'));assert(events.every(e=>Object.keys(e).join(',')==='kind'))
 console.log('Ego exact chat scope, native consent, stale results discarded, reset, no raw tool: PASS')
})().catch(e=>{console.error(e);process.exitCode=1})
