'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events')
const {createLiteVoice}=require('../main/lite-voice')
const tick=()=>new Promise(r=>setImmediate(r))
function rig(){
 const session={account:'a'.repeat(24)},db={},window={},chat={id:'chat-a',root:'root',projectId:'project',messages:[]}
 let c={account:session.account,session,db,window,route:'route-a',profileId:'primary',projectId:'project',root:'root',chatId:chat.id,chat,task:{chatId:chat.id,root:chat.root,turnId:'turn-a',status:'responding',provider:'light'}}
 let stored={},sent=[],events=[],sockets=[],armed=0,revoked=0
 const v=createLiteVoice({context:()=>c,proxy:()=>({type:'http',host:'127.0.0.1',port:1234}),emit:e=>events.push(e),arm:()=>armed++,revoke:()=>revoked++,readSettings:()=>stored,writeSettings:(_c,x)=>stored=x,encrypt:x=>'enc:'+Buffer.from(x).toString('base64'),decrypt:x=>Buffer.from(x.slice(4),'base64').toString(),memory:()=>[{enabled:true,text:'favorite green'},{enabled:true,text:'other text'}],
 connector:(_route,key)=>{assert.equal(key,'fixture-key-000000000000000');const ws=new EventEmitter;ws.send=x=>(sent.push(x),true);ws.close=()=>{ws.closed=true};sockets.push(ws);return ws}})
 return {v,events,sent,sockets,set:x=>c={...c,...x},get:()=>stored,armed:()=>armed,revoked:()=>revoked,bind:()=>v.handle('assistant:lite-bind',{root:c.root,chat:c.chatId})}
}
test('Lite personal key, actual setup, scoped status and opt-in memory; no Pro capabilities',async()=>{
 const r=rig(),{v}=r
 assert.equal((await v.handle('assistant:status')).configured,false)
 await assert.rejects(v.handle('assistant:start',{root:'root',chat:'chat-a',dispatcher:false}))
 assert.equal(await r.bind(),true)
 const status=await v.handle('assistant:configure',{key:'fixture-key-000000000000000',memory:true})
 assert.equal(status.configured,true);assert.equal(status.lite,true);assert(!JSON.stringify(status).includes('enc:'))
 assert(!JSON.stringify(r.get()).includes('fixture-key-'))
 for(const op of ['assistant:auto-confirm-enable','assistant:confirmProposal','assistant:tts-speak','assistant:fallback:start'])await assert.rejects(v.handle(op,{}))
 await assert.rejects(v.handle('assistant:arm',{dispatcher:true}))
 await v.handle('assistant:arm',{dispatcher:false});assert.equal(r.armed(),1)
 const {id}=await v.handle('assistant:start',{root:'root',chat:'chat-a',dispatcher:false}),ws=r.sockets[0]
 ws.emit('open');assert.deepEqual(r.sent[0].setup.tools.flatMap(t=>t.functionDeclarations.map(x=>x.name)),['workspace_status','list_memory'])
 ws.emit('message',{setupComplete:{}});await tick();assert(r.events.some(e=>e.kind==='ready'));assert(r.events.some(e=>e.kind==='context'&&e.snapshot.status==='responding'));assert(r.events.some(e=>e.kind==='greeting'))
 ws.emit('message',{toolCall:{functionCalls:[{id:'memory',name:'list_memory',args:{query:'green'}},{id:'bad',name:'propose_action',args:{action:'send_task'}}]}});await tick()
 assert(r.sent.some(x=>x.toolResponse?.functionResponses[0].response.result.entries?.[0]?.text==='favorite green'))
 assert(r.sent.some(x=>x.toolResponse?.functionResponses[0].name==='propose_action'&&x.toolResponse.functionResponses[0].response.result.ok===false))
 await v.handle('assistant:mute',{id,muted:true});assert(r.sent.some(x=>x.realtimeInput?.audioStreamEnd));await v.handle('assistant:stop');assert(ws.closed)
})
test('Changed chat, account, route and stale provider output stop scope',async()=>{
 const r=rig(),{v}=r
 await v.handle('assistant:configure',{key:'fixture-key-000000000000000'})
 await r.bind();await v.handle('assistant:arm',{});await v.handle('assistant:start',{root:'root',chat:'chat-a'});const old=r.sockets[0];old.emit('open');old.emit('message',{setupComplete:{}})
 r.set({account:'b'.repeat(24),session:{account:'b'.repeat(24)}});old.emit('message',{serverContent:{outputTranscription:{text:'stale secret',finished:true}}})
 assert(old.closed);assert(!JSON.stringify(r.events).includes('stale secret'))
})
