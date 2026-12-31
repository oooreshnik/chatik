'use strict'
// Real workspace IPC entry point with synthetic local provider and GitHub import; no network or user profile.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),{randomUUID}=require('node:crypto')
const profileId=process.env.QA_GH_SECONDARY==='1'?'11223344-5566-4777-8999-aabbccddeeff':'primary',secondary=profileId!=='primary'
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik27-no-github-')),docs=secondary?path.join(home,'profile-documents'):home,other=path.join(docs,'other'),githubRoot=path.join(docs,'repo');fs.mkdirSync(docs,{recursive:true})
fs.mkdirSync(other);fs.mkdirSync(githubRoot);fs.mkdirSync(path.join(home,'sessionData'))
const desktop=!!process.versions.electron
if(!desktop){const app=Object.assign(new EventEmitter(),{getPath:()=>home,getVersion:()=>require('../package.json').version,getAppPath:()=>path.resolve(__dirname,'..'),whenReady:async()=>{},setPath(){},commandLine:{appendSwitch(){}}});require.cache[require.resolve('electron')]={exports:{app,nativeImage:null,dialog:{},safeStorage:{isEncryptionAvailable:()=>true,encryptString:t=>Buffer.from(t),decryptString:b=>b.toString()},ipcMain:new EventEmitter(),session:{},shell:{},Notification:{isSupported:()=>false}}}}
const {app,dialog}=require('electron');app.setPath('userData',home);app.setPath('documents',home);app.setPath('sessionData',path.join(home,'sessionData'));app.commandLine.appendSwitch('disable-background-networking')
const mod=n=>require('../main/'+n),runs=[],events=[];mod('route').via=async()=>({status:200,text:async()=>''})
Object.assign(mod('codex'),{binary:()=> 'fixture',status:async()=>({signed:true}),controller:()=>({busy:()=>false,stop(){},cancelLimits:async()=>{},selection:()=>({model:'',effort:''}),handle:async()=>null})})
let prepareResolve,prepareStarted=false,blockPrepare=true
Object.assign(mod('github'),{checkout:async()=>({root:githubRoot,id:'owner/repo'}),bins:()=>({node:'fixture'}),prepare:async()=>{prepareStarted=true;if(blockPrepare)await new Promise(r=>prepareResolve=r)}})
mod('agents').codex=({emit,cwd,writable,githubMcp,env:childEnv})=>{assert.equal(githubMcp,undefined);assert.equal(childEnv.CHATIK_PROFILE_ISOLATED,secondary?'1':undefined);const turnId=randomUUID(),threadId=randomUUID(),row={emit,cwd,writable};runs.push(row);emit({kind:'session',value:threadId});emit({kind:'provider-turn',threadId,turnId});let resolve;const done=new Promise(r=>resolve=r);row.finish=(text)=>{emit({kind:'text',value:text});emit({kind:'provider-terminal',threadId,turnId,status:'completed',terminal:true});resolve('')};return {done,stop:()=>row.finish('cancelled'),respond(){},steer:async()=>{}}}
require.cache[require.resolve('node-pty')]={exports:{spawn(){throw Error('PTY not used')}}}
const handlers={},wc={id:1,isDestroyed:()=>false,mainFrame:{},send:(_channel,e)=>events.push(e)},call=(op,a={})=>handlers['work:call']({sender:wc,senderFrame:wc.mainFrame},op,a)
const wait=async f=>{for(let i=0;i<200;i++){if(f())return;await new Promise(r=>setTimeout(r,10))}throw Error('Fixture wait timed out')}
let actor
async function run(){
 actor=mod('workspace').workspace({guard:(op,fn)=>handlers[op]=fn,win:()=>({webContents:wc}),backend:'fixture',proxyUrl:()=> 'http://localhost:1',proxy:()=>({type:'http',host:'localhost',port:1}),localTest:()=>true,isAuthorized:()=>true,loadSettings:()=>({}),saveSettings(){},workProfile:{id:profileId,name:'Synthetic',secondary}})
 const state=await call('state'),root=state.root;assert.deepEqual(state.github||{},{});assert.equal(state.workProfile.id,profileId)
 // Deliberately test prompts that old renderer regex mistook for imports.
 for(const prompt of ['Привет!','Подготовь сценарий для Нейроофиса','Что означает checkout в https://github.com/owner/repo?','Открой мысли о Нейроофисе']){
  const chat=await call('chat:create',{root,title:prompt});const before=runs.length
  const send=call('send',{root,id:chat.id,turnId:randomUUID(),prompt,agent:'codex',write:false,files:[]})
  await wait(()=>runs.length===before+1);runs.at(-1).finish('ordinary response');const result=await send;assert.equal(result.messages.at(-1).text,'ordinary response')
 }
 assert.deepEqual((await call('state')).github||{},{});console.log('PASS '+profileId+' 4/4 ordinary sends through actual work:call, no GitHub binding/MCP; per-profile env preserved')
}
function finish(code){actor?.stop();if(desktop)app.exit(code);else {assert(path.basename(home).startsWith('chatik27-no-github-'));fs.rmSync(home,{recursive:true,force:true,maxRetries:3});process.exit(code)}}
app.whenReady().then(run).then(()=>finish(0),e=>{console.error(e);finish(1)})
