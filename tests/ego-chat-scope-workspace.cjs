'use strict'
// Actual workspace IPC guard + real voice tool interface; only a synthetic Ego
// controller and mock WebSocket. No physical browser, mic, provider or user profile.
const {app,dialog}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events')
const base=path.resolve(__dirname,'../main'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-ego-scope-fixture-')),docs=path.join(home,'docs'),sess=path.join(home,'session')
fs.mkdirSync(docs);fs.mkdirSync(sess);app.setPath('userData',home);app.setPath('documents',docs);app.setPath('sessionData',sess)
app.commandLine.appendSwitch('disable-background-networking')
let ws,sent=[],events=[],handlers={},settings={assistantLive:{keyEnc:'enc:fixture-opaque-key',voice:'Kore'}},dialogResponse=1,dialogs=0,holdDialog=null,resolveDialog=null,stage='startup',done=false,actor,ops=[]
const vendorPath=require.resolve(path.join(base,'ego-browser-session.js')),vendor=require(vendorPath)
require.cache[vendorPath].exports={...vendor,session:({authorized})=>{
 let connected=false,opened=false
 return {state:()=>({state:connected?'connected':'disconnected',connected:connected&&authorized(),eligible:authorized(),installed:true,operations:[],journal:[{event:'fixture'}]}),
  discover:async()=>({available:true}),connect:async()=>{ops.push('connect');connected=true;return {connected:true}},
  navigate:async({url})=>{ops.push('open');opened=true;return {ok:true,url}},
  read:async()=>{assert(opened);ops.push('read');return {url:'https://example.com/',title:'fixture',snapshot:'untrusted page content',untrusted:true}},
  reset:async()=>{ops.push('close');connected=false;return {cleanupConfirmed:true}}
 }
}}
const realPath=require.resolve(path.join(base,'assistant-live.js')),real=require(realPath)
require.cache[realPath].exports={...real,createLiveAssistant:opts=>real.createLiveAssistant({...opts,connector:(_,key)=>{
 assert.equal(key,'fixture-opaque-key');ws=new EventEmitter;ws.send=x=>(sent.push(x),true);ws.close=()=>{};return ws
}})}
dialog.showMessageBox=async()=>{dialogs++;if(holdDialog){holdDialog();return new Promise(r=>resolveDialog=r)}return {response:dialogResponse}}
function finish(error){if(done)return;done=true;console.log(JSON.stringify({passed:!error,stage,dialogs,error:error?String(error.stack||error).slice(0,2000):null}));try{actor?.stop()}catch{}app.exit(error?1:0);setTimeout(()=>process.exit(error?1:0),1000).unref()}
setTimeout(()=>finish(Error('fixture timeout')),60000).unref()
app.whenReady().then(async()=>{
 const guard=(op,fn)=>handlers[op]=fn,wc={id:42,isDestroyed:()=>false,mainFrame:{},send:(_op,e)=>events.push(e)},win=()=>({webContents:wc})
 actor=require(path.join(base,'workspace.js')).workspace({guard,win,backend:'fixture',proxyUrl:()=> 'http://localhost:1',proxy:()=>({type:'http',host:'localhost',port:1}),prepareLogin:async()=>{},localTest:()=>true,isAuthorized:()=>true,loadSettings:()=>settings,saveSettings:s=>settings=s,encrypt:s=>'enc:'+s,decrypt:s=>s.slice(4)})
 const call=(op,a={})=>handlers['work:call']({sender:wc,senderFrame:wc.mainFrame},op,a),wait=()=>new Promise(setImmediate)
 const state=await call('state'),root=state.root
 const a=await call('chat:create',{root,title:'Current chat'}),b=await call('chat:create',{root,title:'Other chat'})
 let n=0;const epoch=()=>('00000000-0000-4000-8000-'+String(++n).padStart(12,'0'))
 const view=async(c)=>assert.equal(await call('artifact:view',{root,chatId:c.id,epoch:epoch()}),true)
 const ego=(op,args={})=>call('integrations:ego-'+op,args),connect={profile:'Default',route:'external-direct',confirmed:true}
 stage='scope';assert.equal((await ego('state')).eligible,false);await view(a);assert.equal((await ego('state')).eligible,true)
 await assert.rejects(handlers['work:call']({sender:{},senderFrame:{}},'integrations:ego-connect',connect))
 assert.equal((await ego('discover')).available,true)
 dialogResponse=0;await assert.rejects(ego('connect',connect));assert.equal(ops.length,0)
 dialogResponse=1;assert.equal((await ego('connect',connect)).connected,true)
 assert.equal((await ego('state')).owned,true)
 await assert.rejects(ego('navigate',{url:'http://127.0.0.1/',confirmed:true}))
 dialogResponse=0;await assert.rejects(ego('navigate',{url:'https://example.com/',confirmed:true}));dialogResponse=1
 assert.equal((await ego('navigate',{url:'https://example.com/',confirmed:true})).ok,true)
 assert.equal((await ego('read')).untrusted,true)
 stage='switch';await view(b);const other=await ego('state');assert.equal(other.otherChat,true);assert.equal(other.connected,false);assert.deepEqual(other.journal,[])
 await assert.rejects(ego('read'));await assert.rejects(ego('disconnect'));await assert.rejects(ego('connect',connect))
 await view(a);assert.equal((await ego('state')).connected,true)
 stage='voice';await call('assistant:arm',{dispatcher:false});await call('assistant:start',{root,chat:a.id,dispatcher:false});ws.emit('open');ws.emit('message',{setupComplete:{}})
 async function ask(action,id){
  const before=sent.length;ws.emit('message',{toolCall:{functionCalls:[{id,name:'ego_browser',args:{action}}]}})
  for(let i=0;i<80;i++){const res=sent.slice(before).flatMap(x=>x.toolResponse?.functionResponses||[]).find(r=>r.id===id);if(res)return res.response.result;await wait()}
  throw Error('Missing tool response '+id)
 }
 assert.equal((await ask('state','state')).owned,true)
 dialogResponse=0;assert.equal((await ask('read','decline')).ok,false);dialogResponse=1
 assert.equal((await ask('read','read')).untrusted,true)
 assert.equal((await ask('fill','denied')).ok,false)
 stage='voice-revocation';const before=ops.filter(x=>x==='read').length
 const dialogStarted=new Promise(r=>holdDialog=r);ws.emit('message',{toolCall:{functionCalls:[{id:'revoked',name:'ego_browser',args:{action:'read'}}]}})
 await dialogStarted;await call('assistant:stop');holdDialog=null;resolveDialog({response:1});for(let i=0;i<10;i++)await wait();assert.equal(ops.filter(x=>x==='read').length,before)
 stage='reset';await call('artifact:view',{root,chatId:null,epoch:epoch()});await wait();assert.equal((await ego('state')).owned,false);assert(ops.includes('close'))
 assert(events.some(e=>e.kind==='ego:chat-state'));assert(events.filter(e=>e.kind==='ego:chat-state').every(e=>Object.keys(e).length===1))
 stage='complete';finish()
}).catch(finish)
