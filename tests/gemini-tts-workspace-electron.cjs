'use strict'
// Full main/preload/compiled renderer polish smoke, synthetic userData/provider only.
const {app,session,dialog}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const repo=path.resolve(__dirname,'..'),manifest=require('../package.json')
const packed=process.env.CHECK_ASAR==='1',base=packed?path.join(repo,manifest.build.directories.output,'win-unpacked','resources','app.asar','main'):path.join(repo,'main')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-gemini-tts-fixture-')),project=path.join(home,'NestDesk Projects')
fs.mkdirSync(project);fs.mkdirSync(path.join(home,'sessionData'));app.setPath('userData',home);app.setPath('documents',home);app.setPath('sessionData',path.join(home,'sessionData'))
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
fs.writeFileSync(path.join(project,'project.godot'),'[application]\n')
fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({licenseKey:'fixture-license',dolphinTokenEnc:'plain:fixture-token'}))
let providerCalls=0
const setupPath=require.resolve(path.join(base,'setup.js')),realSetup=require(setupPath)
const fixture={ok:true,license:{devices_used:1,devices_limit:2,plan:'pro',expires_at:'2030-01-01'},profile:{country_name:'Netherlands',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'}}
require.cache[setupPath].exports=opts=>realSetup({...opts,validate:async key=>key==='fixture-license'?fixture:{ok:false},run:async()=>({out:'Dolphin Anty'}),fetchJson:async(_,x)=>({status:200,body:{success:JSON.parse(x.body).token==='fixture-token'}})})
let ttsCalls=[],nativeConsent=0
function fixtureWav(){const b=Buffer.alloc(48);b.write('RIFF',0);b.writeUInt32LE(40,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(4,40);return b.toString('base64')}
require(path.join(base,'route.js')).via=async(_p,url,opts)=>{
 if(url==='https://generativelanguage.googleapis.com/v1beta/interactions'){ttsCalls.push(JSON.parse(opts.body));return new Response(JSON.stringify({steps:[{type:'model_output',content:[{type:'audio',data:fixtureWav()}]}]}),{status:200})}
 return {status:200,text:async()=>''}
}
dialog.showMessageBox=async(_win,opts)=>{if(opts.title==='Озвучка сообщений Gemini'){nativeConsent++;return {response:1}}return {response:0}}
const cli=require(path.join(base,'codex.js')),status={installed:true,managed:true,version:'0.180.0',signed:true}
cli.binary=()=> 'fixture';cli.status=async()=>status
cli.controller=()=>({stop(){},cancelLimits:async()=>{},selection:(model,effort)=>({model,effort}),busy:()=>false,async handle(op){if(op==='codex:limits')return [{kind:'primary',label:'5 часов',percent:84,until:0}];if(op==='codex:models')return [{name:'Demo',model:'demo',efforts:['low','medium','high','xhigh']}];return status}})
require(path.join(base,'agents.js')).codex=({emit})=>{++providerCalls;emit({kind:'session',value:'fixture-polish-'+providerCalls});emit({kind:'text',value:'Synthetic completed'});return {done:Promise.resolve(''),stop(){},respond(){}}}
const engine=require(path.join(base,'engine.js'));engine.executable=()=>{throw Error('Real CLI disabled')};engine.start=()=>{throw Error('Real provider disabled')}
const wait=ms=>new Promise(r=>setTimeout(r,ms));let win,done=false,checks=[]
const check=(v,label)=>{assert(v,label);checks.push(label);console.log('PASS '+label)}
function finish(code,error){if(done)return;done=true;if(error)console.error(error.stack||error);fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.message||null},null,2));process.exit(code)}
async function run(){
 const q=s=>win.webContents.executeJavaScript(s),click=s=>q('document.querySelector('+JSON.stringify(s)+').click()'),ipc=(op,a={})=>q('window.nest.call('+JSON.stringify(op)+','+JSON.stringify(a)+')')
 const until=async(s,label,timeout=35000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await q(s))return;await wait(80)}throw Error('timeout '+label)}
 await until('!document.querySelector(".layout").hidden && document.querySelector("#startup").hidden && !document.querySelector(".layout").inert','fixture licensed')
 await click('#mainCodexAction');await wait(200);if(await q('!!document.querySelector("dialog[open] #decisionOK")'))await click('#decisionOK')
 await until('!document.querySelector("#assistantLiveButton").hidden','local ready')
 await ipc('assistant:configure',{key:'synthetic-fixture-key-1234567890'})
 check((await ipc('assistant:tts-status')).enabled===false,'Gemini TTS defaults off')
 const pref=await ipc('assistant:tts-config',{enabled:true,authorized:true})
 check(pref.enabled===true&&nativeConsent===1,'native approval required even renderer claims authorized')
 const before=await ipc('state')
 assert.equal(before.root,project)
 const created=await ipc('chat:create',{root:project,title:'TTS synthetic message',workMode:'code'})
 const sent=await ipc('send',{id:created.id,root:project,prompt:'Synthetic test reply',draft:'Synthetic test reply',agent:'codex',codexModel:'demo',effort:'low',workMode:'code',write:false,files:[],skipWorkspaceContext:true,turnId:require('crypto').randomUUID()})
 check(providerCalls===1&&sent.messages?.some(m=>m.role==='assistant'&&m.text==='Synthetic completed'),'actual main persists synthetic Codex reply')
 const db=await ipc('state'),chat=db.chats.find(c=>c.root===project&&c.id===created.id&&c.messages?.some(m=>m.text==='Synthetic completed'));assert(chat)
 const index=chat.messages.findIndex(m=>m.role==='assistant'&&m.text==='Synthetic completed'),epoch=require('crypto').randomUUID(),scope={profileId:db.workProfile?.id||'primary',projectId:chat.projectId,root:project,chatId:chat.id,epoch}
 check(await ipc('artifact:view',{root:project,chatId:chat.id,epoch}),'exact selected artifact scope')
 const bad={scope:{...scope,epoch:require('crypto').randomUUID()},messageIndex:index,expectedText:'Synthetic completed',authorized:true}
 check(await ipc('assistant:tts-speak',bad).then(()=>false,()=>true),'wrong scope denied')
 check(await ipc('assistant:tts-speak',{scope,messageIndex:index,expectedText:'Other content',authorized:true}).then(()=>false,()=>true),'caller-supplied different text denied')
 check(ttsCalls.length===0,'no external TTS before exact selected message')
 const result=await ipc('assistant:tts-speak',{scope,messageIndex:index,expectedText:'Synthetic completed'})
 check(result.mime==='audio/wav'&&result.playbackRate===1.2&&ttsCalls.length===1&&ttsCalls[0].input[0].content[0].text==='Synthetic completed','exact stored message via official mock endpoint')
 await ipc('assistant:tts-config',{enabled:false})
 check(await ipc('assistant:tts-speak',{scope,messageIndex:index,expectedText:'Synthetic completed'}).then(()=>false,()=>true),'disabled route does not fallback')
 check(ttsCalls.length===1,'zero real provider/network calls')
}
app.on('browser-window-created',(_,w)=>{if(win)return;win=w;win.hide();win.webContents.setBackgroundThrottling(false);win.webContents.once('did-finish-load',()=>{run().then(()=>finish(0),e=>finish(1,e))})})
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))).catch(e=>finish(1,e))
setTimeout(()=>finish(2,Error('full polish fixture timeout')),95000).unref()
require(path.join(base,'main.js'))
