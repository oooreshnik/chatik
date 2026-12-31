'use strict'
// Real workspace IPC entry point with synthetic local provider and GitHub import; no network or user profile.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),{randomUUID}=require('node:crypto')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik26-project-scope-')),other=path.join(home,'other'),githubRoot=path.join(home,'repo')
fs.mkdirSync(other);fs.mkdirSync(githubRoot);fs.mkdirSync(path.join(home,'sessionData'))
const desktop=!!process.versions.electron
if(!desktop){const app=Object.assign(new EventEmitter(),{getPath:()=>home,getVersion:()=>require('../package.json').version,getAppPath:()=>path.resolve(__dirname,'..'),whenReady:async()=>{},setPath(){},commandLine:{appendSwitch(){}}});require.cache[require.resolve('electron')]={exports:{app,nativeImage:null,dialog:{},safeStorage:{isEncryptionAvailable:()=>true,encryptString:t=>Buffer.from(t),decryptString:b=>b.toString()},ipcMain:new EventEmitter(),session:{},shell:{},Notification:{isSupported:()=>false}}}}
const {app,dialog}=require('electron');app.setPath('userData',home);app.setPath('documents',home);app.setPath('sessionData',path.join(home,'sessionData'));app.commandLine.appendSwitch('disable-background-networking')
const mod=n=>require('../main/'+n),runs=[],events=[];mod('route').via=async()=>({status:200,text:async()=>''})
Object.assign(mod('codex'),{binary:()=> 'fixture',status:async()=>({signed:true}),controller:()=>({busy:()=>false,stop(){},cancelLimits:async()=>{},selection:()=>({model:'',effort:''}),handle:async()=>null})})
let prepareResolve,prepareStarted=false,blockPrepare=true
Object.assign(mod('github'),{checkout:async()=>({root:githubRoot,id:'owner/repo'}),bins:()=>({node:'fixture'}),prepare:async()=>{prepareStarted=true;if(blockPrepare)await new Promise(r=>prepareResolve=r)}})
mod('agents').codex=({emit,cwd,writable})=>{const turnId=randomUUID(),threadId=randomUUID(),row={emit,cwd,writable};runs.push(row);emit({kind:'session',value:threadId});emit({kind:'provider-turn',threadId,turnId});let resolve;const done=new Promise(r=>resolve=r);row.finish=(text)=>{emit({kind:'text',value:text});emit({kind:'provider-terminal',threadId,turnId,status:'completed',terminal:true});resolve('')};return {done,stop:()=>row.finish('cancelled'),respond(){},steer:async()=>{}}}
require.cache[require.resolve('node-pty')]={exports:{spawn(){throw Error('PTY not used')}}}
const handlers={},wc={id:1,isDestroyed:()=>false,mainFrame:{},send:(_channel,e)=>events.push(e)},call=(op,a={})=>handlers['work:call']({sender:wc,senderFrame:wc.mainFrame},op,a)
const wait=async f=>{for(let i=0;i<200;i++){if(f())return;await new Promise(r=>setTimeout(r,10))}throw Error('Fixture wait timed out')}
let actor,routeBroken=false
async function run(){
 actor=mod('workspace').workspace({guard:(op,fn)=>handlers[op]=fn,win:()=>({webContents:wc}),backend:'fixture',proxyUrl:()=> 'http://localhost:1',proxy:()=>routeBroken?null:({type:'http',host:'localhost',port:1}),localTest:()=>true,isAuthorized:()=>true,loadSettings:()=>({}),saveSettings(){}})
 const state=await call('state'),root=state.root,p=state.projectRegistry.find(x=>x.root===root)
 let pick;dialog.showOpenDialog=()=>new Promise(r=>pick=r)
 const selecting=call('project');await wait(()=>pick);await assert.rejects(call('project',{root}),/выбор проекта/);pick({canceled:false,filePaths:[other]})
 assert.equal((await selecting).root,other);await call('project',{root});await assert.rejects(call('projects:edit',{id:p.id,expectedRoot:other,name:'Wrong'}),/изменилась/)
 await call('projects:edit',{id:p.id,expectedRoot:root,name:'Fixture project'});assert.equal((await call('state')).projectRegistry.find(x=>x.id===p.id).root,root)
 // A failed route before Git starts must not leave the global import lock stuck.
 routeBroken=true;await assert.rejects(call('github:open',{repo:'owner/repo'}),/прокси/i)
 routeBroken=false;assert.equal((await call('state')).root,root)
 const importing=call('github:open',{repo:'owner/repo',prepare:true});importing.catch(()=>{});await wait(()=>prepareStarted);await call('github:stop');prepareResolve();await assert.rejects(importing,/отменено|Остановлено/)
 let db=await call('state');assert.equal(db.github?.[githubRoot],undefined);assert.equal(db.projects.includes(githubRoot),false);assert.equal(db.root,root)
 blockPrepare=false;const ready=await call('github:open',{repo:'owner/repo',prepare:true});db=await call('state');assert.equal(db.github[githubRoot],'owner/repo');assert.equal(db.root,root);assert.equal(db.projectRegistry.find(x=>x.root===githubRoot).id,ready.projectId)
 const readonly=await call('chat:create',{root,title:'Read'}),readId=randomUUID();const read=call('send',{root,id:readonly.id,turnId:readId,prompt:'Explain this file',agent:'codex',write:false,files:[]});await wait(()=>runs.length===1)
 fs.writeFileSync(path.join(root,'unrelated.txt'),'another process');runs[0].finish('Read only');const rr=(await read).messages.at(-1);assert.equal(rr.key,undefined);assert.equal(rr.partial,undefined);assert.equal(rr.checkpointStatus,undefined)
 const work=await call('chat:create',{root,title:'Video'}),turnId=randomUUID(),scope={profileId:'primary',projectId:p.id,chatId:work.id,turnId,root,epoch:randomUUID()};assert.equal(await call('artifact:view',{root,chatId:work.id,epoch:scope.epoch}),true)
 const send=call('send',{root,id:work.id,turnId,prompt:'Render a WebM video',agent:'codex',write:true,files:[]});await wait(()=>runs.length===2);const bytes=Buffer.alloc(64);bytes.writeUInt32BE(0x1a45dfa3,0);fs.writeFileSync(path.join(root,'result.webm'),bytes)
 runs[1].finish('Done\nCHATIK_PRIMARY_RESULT: {"kind":"video","path":"result.webm"}');const reply=(await send).messages.at(-1);assert.equal(reply.resultContract.status,'fulfilled');assert.equal(reply.resultContract.result.rel,'result.webm')
 const proof=await call('result:resolve',scope);assert.equal(proof.ok,true);assert.match(proof.hash,/^[a-f0-9]{64}$/);assert.equal(proof.rel,'result.webm')
 await call('project',{root:other});assert.equal((await call('result:resolve',scope)).ok,false)
 console.log('PASS real work:call scope: concurrent selection denied, rename identity, canceled import no binding, deliberate GitHub project registration, read-only no checkpoint, WebM completion contract and stale result denied')
}
function finish(code){actor?.stop();if(desktop)app.exit(code);else process.exit(code)}
app.whenReady().then(run).then(()=>finish(0),e=>{console.error(e);finish(1)})
