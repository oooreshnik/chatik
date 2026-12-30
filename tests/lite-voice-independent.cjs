'use strict'
// Independent Lite voice policy adversarial fixture; real controller, fake WS only.
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events')
const {createLiteVoice}=require('../main/lite-voice')
const dbA={},dbB={},sessionA={},sessionB={},window={},route={type:'http',host:'fixture.example',port:1}
const make=(account,session,db,chatId)=>({account,session,db,window,route:'route-1',profileId:'primary',projectId:'p',root:'C:/fixture',chatId,chat:{id:chatId,projectId:'p',root:'C:/fixture',messages:[]},task:null})
const a=make('a'.repeat(24),sessionA,dbA,'chat-a'),b={...a,chatId:'chat-b',chat:{id:'chat-b',projectId:'p',root:a.root,messages:[]}},other=make('b'.repeat(24),sessionB,dbB,'chat-other')
let context=a,settings=new Map(),events=[],sockets=[],revokes=0
const secret='fixture-opaque-user-key-aaaaa',ctl=createLiteVoice({
 context:()=>context,proxy:()=>route,emit:e=>events.push(e),arm:()=>{},revoke:()=>revokes++,
 readSettings:c=>settings.get(c.account)||{},writeSettings:(c,v)=>settings.set(c.account,v),
 encrypt:s=>'enc:'+s,decrypt:s=>s.slice(4),memory:()=>[{enabled:true,text:'fixture selected memory'}],
 connector:(p,key)=>{assert.equal(p,route);assert.equal(key,secret);const ws=new EventEmitter;ws.sent=[];ws.closed=false;ws.send=x=>(ws.sent.push(x),true);ws.close=()=>{ws.closed=true};sockets.push(ws);return ws}
})
const wait=()=>new Promise(setImmediate)
async function start(c){
 assert.equal(await ctl.handle('assistant:lite-bind',{root:c.root,chat:c.chatId}),true)
 await ctl.handle('assistant:arm',{dispatcher:false})
 const res=await ctl.handle('assistant:start',{root:c.root,chat:c.chatId,dispatcher:false}),ws=sockets.at(-1)
 ws.emit('open');ws.emit('message',{setupComplete:{}});await wait()
 return {res,ws}
}
async function tool(ws,name,args,id){
 const before=ws.sent.length;ws.emit('message',{toolCall:{functionCalls:[{id,name,args}]}})
 for(let i=0;i<80;i++){const res=ws.sent.slice(before).flatMap(x=>x.toolResponse?.functionResponses||[]).find(x=>x.id===id);if(res)return res.response.result;await wait()}
 throw Error('missing tool response '+id)
}
;(async()=>{
 assert.equal(await ctl.handle('assistant:lite-bind',{root:a.root,chat:'forged'}),false)
 assert.equal((await ctl.handle('assistant:status')).configured,false)
 await assert.rejects(ctl.handle('assistant:configure',{key:secret,search:true}))
 await ctl.handle('assistant:configure',{key:secret,memory:false,voice:'Kore'})
 assert(!JSON.stringify(await ctl.handle('assistant:status')).includes(secret))
 const {ws,res}=await start(a);assert(ctl.active())
 const declarations=ws.sent.find(x=>x.setup)?.setup?.tools?.flatMap(x=>x.functionDeclarations||[]).map(x=>x.name)||[]
 assert.deepEqual(declarations,['workspace_status'])
 assert.equal((await tool(ws,'workspace_status',{},'status')).snapshot.chatId,a.chatId)
 for(const name of ['propose_action','ego_browser','propose_dispatch','list_memory'])assert.equal((await tool(ws,name,{},name)).ok,false)
 for(const op of ['assistant:auto-confirm-enable','assistant:confirmProposal','assistant:fallback:start','assistant:tts-speak','assistant:text'])await assert.rejects(ctl.handle(op,{}))
 await assert.rejects(ctl.handle('assistant:scope',{id:res.id,root:a.root,chat:b.chatId}))
 // Same-account chat switch via status, not normal renderer bind, must revoke.
 context=b;await ctl.handle('assistant:status');assert.equal(ctl.active(),false);assert.equal(ws.closed,true)
 const previous=events.length;ws.emit('message',{serverContent:{outputTranscription:{text:'STALE_SECRET'}}});await wait()
 assert(!JSON.stringify(events.slice(previous)).includes('STALE_SECRET'))
 context=a;const second=await start(a);context=other
 await ctl.handle('assistant:status');assert.equal(second.ws.closed,true);assert.equal(ctl.active(),false)
 assert.equal((await ctl.handle('assistant:status')).configured,false)
 assert(!JSON.stringify(await ctl.handle('assistant:status')).includes(secret))
 context=a;assert.equal((await ctl.handle('assistant:status')).configured,true);const third=await start(a)
 context={...a,route:'route-2'};ctl.updateContext();assert.equal(third.ws.closed,true);assert.equal(ctl.active(),false)
 context=null;await assert.rejects(ctl.handle('assistant:status'));ctl.stop();assert(revokes>0)
 console.log('PASS independent Lite voice: exact selected chat/account/route, BYOK key isolation, restricted tools, stale socket revocation, no real provider.')
})().catch(e=>{console.error(e);process.exitCode=1})
