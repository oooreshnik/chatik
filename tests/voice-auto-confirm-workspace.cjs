'use strict'
// Actual workspace guard + real assistant-live tool transport; synthetic WebSocket
// only. No user profile, microphone, Google call, provider task, or browser.
const {app,dialog}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events')
const base=path.resolve(__dirname,'../main'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-voice-auto-fixture-')),docs=path.join(home,'docs'),sess=path.join(home,'session')
fs.mkdirSync(docs);fs.mkdirSync(sess);app.setPath('userData',home);app.setPath('documents',docs);app.setPath('sessionData',sess)
app.commandLine.appendSwitch('disable-background-networking')
let ws,sent=[],events=[],handlers={},settings={assistantLive:{keyEnc:'enc:fixture-opaque-key',voice:'Kore'}},dialogResponse=1,dialogs=0,stage='startup',done=false,actor
const realPath=require.resolve(path.join(base,'assistant-live.js')),real=require(realPath)
require.cache[realPath].exports={...real,createLiveAssistant:opts=>real.createLiveAssistant({...opts,connector:(_,key)=>{
 assert.equal(key,'fixture-opaque-key');ws=new EventEmitter;ws.send=x=>(sent.push(x),true);ws.close=()=>{};return ws
}})}
dialog.showMessageBox=async()=>{dialogs++;return {response:dialogResponse}}
function finish(error){if(done)return;done=true;console.log(JSON.stringify({passed:!error,stage,dialogs,error:error?String(error.stack||error).slice(0,2000):null,home}));try{actor?.stop()}catch{}app.exit(error?1:0);setTimeout(()=>process.exit(error?1:0),1000).unref()}
setTimeout(()=>finish(Error('fixture timeout')),60000).unref()
app.whenReady().then(async()=>{
 const guard=(op,fn)=>handlers[op]=fn,wc={id:42,isDestroyed:()=>false,mainFrame:{},send:(_op,e)=>events.push(e)},win=()=>({webContents:wc})
 actor=require(path.join(base,'workspace.js')).workspace({guard,win,backend:'fixture',proxyUrl:()=> 'http://localhost:1',proxy:()=>({type:'http',host:'localhost',port:1}),prepareLogin:async()=>{},localTest:()=>true,isAuthorized:()=>true,loadSettings:()=>settings,saveSettings:s=>settings=s,encrypt:s=>'enc:'+s,decrypt:s=>s.slice(4)})
 const call=(op,a={})=>handlers['work:call']({sender:wc,senderFrame:wc.mainFrame},op,a),wait=()=>new Promise(setImmediate)
 const state=await call('state'),root=state.root,project=state.projectRegistry.find(p=>p.root===root)
 const a=await call('chat:create',{root,title:'Current chat'}),b=await call('chat:create',{root,title:'Other chat'})
 const file='fixture-note.md',secret='.secret-note.md';fs.writeFileSync(path.join(root,file),'Synthetic safe preview');fs.writeFileSync(path.join(root,secret),'Synthetic hidden preview')
 const view=async(c,epoch)=>assert.equal(await call('artifact:view',{root,chatId:c.id,epoch}),true)
 await view(a,'11111111-1111-4111-8111-111111111111')
 const context=c=>({root,chat:c.id}),autoState=()=>call('assistant:auto-confirm-state',{}),enable=enabled=>call('assistant:auto-confirm-enable',{enabled})
 async function start(c,dispatcher=false){await call('assistant:arm',{dispatcher});const s=await call('assistant:start',{...context(c),dispatcher});ws.emit('open');ws.emit('message',{setupComplete:{}});return s}
 async function askTool(name,args,id){
  const before=sent.length;ws.emit('message',{toolCall:{functionCalls:[{id,name,args}]}})
  for(let n=0;n<40&&!sent.slice(before).some(x=>x.toolResponse?.functionResponses?.some(r=>r.id===id));n++)await wait()
  const response=sent.slice(before).flatMap(x=>x.toolResponse?.functionResponses||[]).find(r=>r.id===id)
  assert(response,'missing tool response '+id);return response.response.result
 }
 const ask=(action,args,id)=>askTool('propose_action',{action,...args},id)
 const autos=()=>events.filter(e=>e.kind==='assistant:auto-approved'),manuals=()=>events.filter(e=>e.kind==='assistant:proposal')
 const target={projectId:project.id,chatId:a.id}
 stage='default-off';const pre=await autoState();assert.equal(pre.enabled,false)
 let live=await start(a);assert.equal((await autoState()).enabled,false);assert.equal((await autoState()).eligible,true)
 const snap=await askTool('workspace_status',{},'status')
 assert.equal(snap.snapshot.bound,true);assert.equal(snap.snapshot.chatId,a.id);assert.equal(snap.snapshot.status,'idle');assert(!JSON.stringify(snap).includes(b.id))
 assert(events.some(e=>e.kind==='context'&&e.snapshot?.chatId===a.id));assert(events.some(e=>e.kind==='greeting'&&e.summary));assert(sent.some(x=>x.realtimeInput?.text?.includes('Системное событие подключения')))
 let p=await ask('draft_task',{...target,prompt:'manual draft',agent:'codex',access:'read'},'manual')
 assert.equal(autos().length,0);assert(manuals().length>0);await call('assistant:confirmProposal',{id:p.proposalId,accept:false,...context(a)})
 stage='native-grant';dialogResponse=0;const declined=await enable(true);assert.equal(declined.enabled,false)
 dialogResponse=1;const granted=await enable(true);assert.equal(granted.enabled,true);assert.equal(granted.chatId,a.id);assert(granted.expiresAt>Date.now());assert.deepEqual([...granted.allowedActions].sort(),['draft_task','focus_chat','open_preview'])
 assert(dialogs>=2)
 stage='allowed';let n=autos().length
 p=await ask('draft_task',{...target,prompt:'safe draft',agent:'codex',access:'read'},'auto-draft')
 assert.equal(autos().length,n+1);assert.equal((await autoState()).remaining,granted.remaining-1)
 if(p.proposalId){let replay;try{replay=await call('assistant:confirmProposal',{id:p.proposalId,accept:true,...context(a)})}catch{};assert(!replay)}
 n=autos().length;await ask('focus_chat',target,'auto-focus');assert.equal(autos().length,n+1)
 n=autos().length;await ask('open_preview',{...target,path:file},'auto-preview');assert.equal(autos().length,n+1)
 stage='manual-fallback';const before=autos().length
 for(const [i,[action,args]] of [
  ['send_task',{...target,prompt:'Do not execute',access:'read',agent:'codex'}],
  ['draft_task',{...target,prompt:'Write must be manual',access:'write',agent:'codex'}],
  ['focus_chat',{projectId:project.id,chatId:b.id}],
  ['open_preview',{...target,path:secret}],
  ['create_chat',{projectId:project.id,title:'Not auto created'}],
  ['remember',{...target,memoryScope:'chat',prompt:'Not auto remembered'}]
 ].entries()){
  const m=manuals().length,p=await ask(action,args,'manual-'+i)
  assert.equal(autos().length,before,action+' auto-approved')
  assert(manuals().length>m||p.ok===false,action+' did not fall back or reject')
  if(p.proposalId)await call('assistant:confirmProposal',{id:p.proposalId,accept:false,...context(a)})
 }
 assert.equal((await call('state')).chats.filter(c=>c.title==='Not auto created').length,0)
 stage='scope-revoke';await view(b,'22222222-2222-4222-8222-222222222222')
 await call('assistant:scope',{id:live.id,...context(b)});assert.equal((await autoState()).enabled,false)
 const beforeSwitch=autos().length,p2=await ask('draft_task',{projectId:project.id,chatId:b.id,prompt:'manual after switch',agent:'codex',access:'read'},'after-scope')
 assert.equal(autos().length,beforeSwitch);if(p2.proposalId)await call('assistant:confirmProposal',{id:p2.proposalId,accept:false,...context(b)})
 assert.equal((await enable(true)).enabled,true)
 await call('assistant:stop');assert.equal((await autoState()).enabled,false)
 stage='dispatcher-local-only';live=await start(b,true);const peer=await enable(true);assert.equal(peer.enabled,true);assert.equal(peer.chatId,b.id)
 const count=autos().length;await ask('draft_task',{projectId:project.id,chatId:b.id,prompt:'Local safe in dispatcher',agent:'codex',access:'read'},'dispatch-local')
 assert.equal(autos().length,count+1)
 const p3=await ask('focus_chat',{projectId:project.id,chatId:a.id},'dispatch-foreign');assert.equal(autos().length,count+1);if(p3.proposalId)await call('assistant:confirmProposal',{id:p3.proposalId,accept:false,...context(b)})
 await call('assistant:stop')
 stage='stale-selection';assert.equal(await call('artifact:view',{root,chatId:null,epoch:'33333333-3333-4333-8333-333333333333'}),false)
 await call('assistant:arm',{dispatcher:false});await assert.rejects(call('assistant:start',{...context(b),dispatcher:false}));await call('assistant:stop')
 await view(b,'44444444-4444-4444-8444-444444444444');live=await start(b);assert.equal((await autoState()).eligible,true);await call('assistant:stop')
 stage='complete';finish()
}).catch(finish)
