'use strict'
// Actual setup entitlement, guarded workspace IPC, real Lite voice controller.
// No provider, microphone, user account, browser, or real alarm alert.
const {app,BrowserWindow,safeStorage}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{EventEmitter}=require('node:events')
const base=path.resolve(__dirname,'../main'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-lite-voice-ipc-')),docs=path.join(home,'docs'),sess=path.join(home,'session')
fs.mkdirSync(docs);fs.mkdirSync(sess);app.setPath('userData',home);app.setPath('documents',docs);app.setPath('sessionData',sess)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-http-cache')
const proxy={type:'http',host:'fixture.example',port:1,login:'only-test-user',password:'only-test-secret'}
const keyA='fixture-opaque-user-key-aaaaa',accounts={a:'a'.repeat(24),b:'b'.repeat(24)}
const usage={enabled:true,daily:20,monthly:300,today:1,period:1,reset:1900000000,cost:{flash:1}}
const fixture=name=>({ok:true,license:{plan:name==='pro'?'pro':'light',expires_at:'2030-01-01',devices_used:1,devices_limit:1},profile:{country_name:'Fixture',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy,...(name==='pro'?{}:{light:{account:accounts[name],token:'fixture-'+name,usage}})})
let settings={},win,actor,stage='startup',done=false,sockets=[],providerRequests=0
require(path.join(base,'route.js')).via=async()=>{providerRequests++;throw Error('Network prohibited')}
const realPath=require.resolve(path.join(base,'assistant-live.js')),real=require(realPath)
require.cache[realPath].exports={...real,createLiveAssistant:opts=>real.createLiveAssistant({...opts,connector:(p,key)=>{
 assert.equal(p,proxy);assert.equal(key,keyA)
 const ws=new EventEmitter;ws.sent=[];ws.closed=false;ws.send=x=>(ws.sent.push(x),true);ws.close=()=>{ws.closed=true};sockets.push(ws);return ws
}})}
function finish(error){if(done)return;done=true;console.log(JSON.stringify({passed:!error,stage,providerRequests,sockets:sockets.length,error:error?String(error.stack||error).slice(0,2000):null}));try{actor?.stop()}catch{}app.exit(error?1:0);setTimeout(()=>process.exit(error?1:0),1000).unref()}
setTimeout(()=>finish(Error('fixture timeout')),75000).unref()
app.whenReady().then(async()=>{
 const setup=require(path.join(base,'setup.js'))({validate:async name=>['a','b','pro'].includes(name)?fixture(name):{ok:false},run:async()=>{throw Error('Pro process forbidden')},fetchJson:async()=>{throw Error('Network prohibited')},loadSettings:()=>settings,saveSettings:s=>settings=s,authorize:e=>e.sender===win?.webContents&&e.senderFrame===e.sender?.mainFrame,onLock:()=>actor?.reset()})
 actor=require(path.join(base,'workspace.js')).workspace({guard:setup.guard,lightSession:setup.lightSession,backend:'https://fixture.invalid',win:()=>win,proxyUrl:()=> 'http://fixture.example:1',proxy:setup.proxy,isAuthorized:setup.isAuthorized,neuroOfficeEnabled:()=>false,prepareLogin:async()=>{throw Error('Pro login forbidden')},setLocalTest:setup.setLocalTest,localTest:setup.localTest,loadSettings:()=>settings,saveSettings:s=>settings=s,encrypt:v=>'enc:'+safeStorage.encryptString(v).toString('base64'),decrypt:v=>safeStorage.decryptString(Buffer.from(v.slice(4),'base64')),workProfile:{id:'primary',name:'Fixture',secondary:false}})
 win=new BrowserWindow({show:false,width:360,height:300,webPreferences:{preload:path.join(base,'preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}})
 win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true}))
 await win.loadURL('data:text/html;charset=utf-8,<html><body></body></html>')
 const js=s=>win.webContents.executeJavaScript(s),call=(op,a={})=>js("window.nest.call("+JSON.stringify(op)+","+JSON.stringify(a)+")"),wait=()=>new Promise(setImmediate)
 async function activate(name){assert.equal((await js("window.nest.validateLicense("+JSON.stringify(name)+")")).ok,true);return js("window.nest.workspace()")}
 await js('window.events=[];window.nest.event(e=>window.events.push(e));true')
 stage='a';assert.equal((await activate('a')).license.plan,'light');const st=await call('state'),root=st.root
 const ca=await call('chat:create',{root,title:'Lite A'}),cb=await call('chat:create',{root,title:'Lite A other'})
 assert.equal((await call('assistant:status')).configured,false)
 await assert.rejects(call('assistant:configure',{key:keyA,search:true}))
 const config=await call('assistant:configure',{key:keyA,voice:'Kore',memory:false});assert.equal(config.configured,true);assert.equal(config.lite,true)
 assert(!JSON.stringify(config).includes(keyA));assert(!JSON.stringify(await call('state')).includes('liteVoiceSettings'))
 const future=new Date(Date.now()+300000),pad=n=>String(n).padStart(2,'0'),localDateTime=future.getFullYear()+'-'+pad(future.getMonth()+1)+'-'+pad(future.getDate())+'T'+pad(future.getHours())+':'+pad(future.getMinutes())
 const alarmA=await call('alarm:set',{localDateTime});assert.equal(alarmA.status,'armed');assert.match(alarmA.scopeTag,/^[a-f0-9]{64}$/)
 async function start(c){
  assert.equal(await call('assistant:lite-bind',{root,chat:c.id}),true)
  await assert.rejects(call('assistant:arm',{dispatcher:true}));await call('assistant:arm',{dispatcher:false})
  const permission=require(path.join(base,'voice-permission')),url=win.webContents.getURL(),detail={isMainFrame:true,requestingUrl:url,mediaTypes:['audio']}
  assert.equal(permission.request(win.webContents,url,{...detail,isMainFrame:false}),false)
  assert.equal(permission.request(win.webContents,url,detail),true);assert.equal(permission.request(win.webContents,url,detail),false)
  const res=await call('assistant:start',{root,chat:c.id,dispatcher:false}),ws=sockets.at(-1)
  ws.emit('open');ws.emit('message',{setupComplete:{}});return {res,ws}
 }
 async function tool(ws,name,args,id){const before=ws.sent.length;ws.emit('message',{toolCall:{functionCalls:[{id,name,args}]}});for(let i=0;i<80;i++){const res=ws.sent.slice(before).flatMap(x=>x.toolResponse?.functionResponses||[]).find(x=>x.id===id);if(res)return res.response.result;await wait()}throw Error('Missing tool '+id)}
 stage='scope';assert.equal(await call('assistant:lite-bind',{root,chat:'invalid'}),false)
 let active=await start(ca);const decl=active.ws.sent.find(x=>x.setup)?.setup?.tools?.flatMap(x=>x.functionDeclarations||[]).map(x=>x.name)||[];assert.deepEqual(decl,['workspace_status'])
 const status=await tool(active.ws,'workspace_status',{},'status');assert.equal(status.snapshot.chatId,ca.id);assert(!JSON.stringify(status).includes(cb.id))
 for(const name of ['propose_action','ego_browser','propose_dispatch','list_memory'])assert.equal((await tool(active.ws,name,{},name)).ok,false)
 for(const op of ['assistant:auto-confirm-enable','assistant:confirmProposal','assistant:fallback:start','assistant:tts-speak','assistant:text','codex:status','integrations:ego-connect','command-center:control-confirm'])await assert.rejects(call(op,{}))
 await assert.rejects(call('assistant:scope',{id:active.res.id,root,chat:cb.id}))
 assert.equal(await call('assistant:lite-bind',{root,chat:cb.id}),true);assert.equal(active.ws.closed,true)
 active=await start(cb);stage='switch-b'
 assert.equal((await activate('b')).license.plan,'light');assert.equal(active.ws.closed,true)
 const stB=await call('state');assert.equal(stB.chats.some(c=>c.id===ca.id||c.id===cb.id),false)
 assert.equal((await call('assistant:status')).configured,false)
 assert.equal(await call('assistant:lite-bind',{root:stB.root,chat:ca.id}),false)
 const alarmB=await call('alarm:state');assert.equal(alarmB.status,'idle');assert.notEqual(alarmB.scopeTag,alarmA.scopeTag)
 active.ws.emit('message',{serverContent:{outputTranscription:{text:'STALE_OLD_ACCOUNT'}}});await wait()
 assert(!(await js('JSON.stringify(window.events)')).includes('STALE_OLD_ACCOUNT'))
 stage='pro';assert.equal((await activate('pro')).license.plan,'pro');setup.setLocalTest(true);await call('state')
 assert.equal((await call('assistant:status')).configured,false);const proAlarm=await call('alarm:state');assert.equal(proAlarm.status,'idle');assert.notEqual(proAlarm.scopeTag,alarmA.scopeTag)
 stage='restore-a';await activate('a');await call('state');assert.equal((await call('assistant:status')).configured,true);assert.equal((await call('alarm:state')).scopeTag,alarmA.scopeTag);assert.equal((await call('alarm:state')).status,'armed')
 assert.equal(providerRequests,0);stage='complete';finish()
}).catch(finish)
