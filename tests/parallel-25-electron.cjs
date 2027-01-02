'use strict'
// Use Node for the storage/IPC fixture or Electron for native storage and ASAR.
// Both paths use the production workspace and Git, with no paid provider or user data.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {EventEmitter}=require('node:events'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process')
const desktop=!!process.versions.electron,packed=process.env.CHECK_ASAR==='1'
if(!desktop&&packed)throw Error('Use Electron for ASAR')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik25-parallel-')),other=path.join(home,'other')
fs.mkdirSync(other);fs.mkdirSync(path.join(home,'sessionData'))
if(!desktop){
 const app=Object.assign(new EventEmitter(),{getPath:key=>home,getVersion:()=>require('../package.json').version,getAppPath:()=>path.resolve(__dirname,'..'),whenReady:async()=>{},setPath(){},commandLine:{appendSwitch(){}}})
 require.cache[require.resolve('electron')]={exports:{app,nativeImage:null,dialog:{},safeStorage:{isEncryptionAvailable:()=>true,encryptString:t=>Buffer.from(t),decryptString:b=>b.toString()},ipcMain:new EventEmitter(),session:{},shell:{},Notification:{isSupported:()=>false}}}
}
const {app,dialog}=require('electron')
app.setPath('userData',home);app.setPath('documents',home);app.setPath('sessionData',path.join(home,'sessionData'))
app.commandLine.appendSwitch('disable-background-networking')
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[other]})
const base=!desktop&&process.env.QA25_EXTRACTED==='1'?path.resolve(__dirname,'../qa/extracted25/main'):packed?path.resolve(__dirname,'..',require('../package.json').build.directories.output,'win-unpacked/resources/app.asar/main'):path.resolve(__dirname,'../main')
const mod=name=>require(path.join(base,name))
const runs=[],events=[],ptys=[]
mod('route').via=async()=>({status:200,text:async()=>''})
Object.assign(mod('codex'),{binary:()=> 'fixture',status:async()=>({signed:true}),controller:()=>({busy:()=>false,stop(){},cancelLimits:async()=>{},selection:()=>({model:'',effort:''}),handle:async()=>null})})
mod('agents').codex=({emit,cwd})=>{
 const turnId=randomUUID(),threadId=randomUUID(),row={emit,cwd,turnId,threadId}
 runs.push(row);emit({kind:'session',value:threadId});emit({kind:'provider-turn',threadId,turnId})
 let resolve
 const done=new Promise(r=>resolve=r)
 row.finish=(status='completed')=>{emit({kind:'text',value:'answer '+turnId});emit({kind:'provider-terminal',threadId,turnId,status,terminal:true});resolve('')}
 return {done,stop:()=>row.finish('cancelled'),respond:(id,allow)=>row.approval={id,allow},steer:async text=>{row.steer=text;emit({kind:'steered',value:text})}}
}
require.cache[require.resolve('node-pty')]={exports:{spawn(_exe,_args,{cwd}){
 const row={cwd,onData:f=>row.output=f,onExit:f=>row.exit=f,kill:()=>row.exit(),write:value=>row.input=value,resize:(...a)=>row.size=a}
 ptys.push(row);return row
}}}
const actorEvents={},wc={id:1,isDestroyed:()=>false,mainFrame:{},send:(_channel,e)=>events.push(e)}
const call=(op,a={})=>actorEvents['work:call']({sender:wc,senderFrame:wc.mainFrame},op,a)
const git=(cwd,...args)=>execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-C',cwd,...args],{windowsHide:true,stdio:'ignore'})
// Both preflight and pre-dispatch validate the real Git worktree. Windows
// runners under load can take more than 25 s across the two validations.
const wait=async n=>{const deadline=Date.now()+90000;while(runs.length<n&&Date.now()<deadline)await new Promise(r=>setTimeout(r,50));assert.equal(runs.length,n)}
let actor
async function scenario(){
 actor=mod('workspace').workspace({guard:(op,fn)=>actorEvents[op]=fn,win:()=>({webContents:wc}),backend:'fixture',proxyUrl:()=> 'http://localhost:1',proxy:()=>({type:'http',host:'localhost',port:1}),localTest:()=>true,isAuthorized:()=>true,loadSettings:()=>({}),saveSettings(){}})
 const {root}=await call('state')
 fs.writeFileSync(path.join(root,'shared.txt'),'base')
 git(root,'init','-b','main');git(root,'add','shared.txt');git(root,'commit','-m','base')
 fs.writeFileSync(path.join(root,'shared.txt'),'owner')
 const create=async(root,title)=>call('chat:create',{root,title})
 const start=(chat,queued=false)=>{
  const scope={root:chat.root,chatId:chat.id,turnId:randomUUID()}
  const response=call('send',{...scope,id:chat.id,prompt:'fixture '+chat.id,agent:'codex',write:true,files:[]})
  if(!queued)response.catch(e=>{console.error(e.message);process.exitCode=1})
  return {scope,response}
 }
 const first=await create(root,'original'),turns=[start(first)]
 await wait(1)
 for(let i=1;i<=2;i++){
  const origin=await create(root,'fork '+i),a={root,chatId:origin.id,write:true}
  const {mode,preview}=await call('worktree:plan',a)
  assert.equal(mode,'fork');assert(preview.dirty)
  const copy=await call('worktree:fork',{...a,worktreeToken:preview.token,worktreeConfirmed:true,worktreeAcceptDirty:true})
  const db=await call('project',{root:copy.root}),chat=db.chats.find(c=>c.id===copy.chatId)
  assert.equal(chat.fork.baseHead,preview.head)
  turns.push(start(chat));await wait(i+1)
  assert.equal(runs[i].cwd,copy.root)
  fs.writeFileSync(path.join(copy.root,'shared.txt'),'work '+i)
  await call('project',{root})
 }
 const termA=await call('terminal',{root,chatId:first.id})
 const db=await call('project'),fourth=await create(db.root,'other')
 turns.push(start(fourth));await wait(4)
 const termB=await call('terminal',{root:db.root,chatId:fourth.id})
 assert.equal(new Set(runs.map(r=>r.cwd)).size,4)
 assert.equal((await call('active-projects:list')).rows.length,4)
 const fifth=await create(db.root,'waiting'),waiting=start(fifth,true)
 const cancelled=assert.rejects(waiting.response,/снята с очереди/)
 for(let i=0;i<200&&!events.some(e=>e.turnId===waiting.scope.turnId&&e.status==='queued');i++)await new Promise(r=>setTimeout(r,25))
 await call('project',{root})
 const queueRow=(await call('active-projects:list')).rows.find(row=>row.chatId===fifth.id)
 assert.equal(queueRow.status,'queued');assert.equal(queueRow.providerStarted,false)
 assert.equal(queueRow.projectId,fifth.projectId);assert.equal(queueRow.turnId,waiting.scope.turnId)
 assert.equal(Object.hasOwn(queueRow,'root'),false)
 const opened=await call('active-projects:open',queueRow)
 assert.equal(opened.state.root,db.root);assert.equal(opened.chatId,fifth.id)
 assert.equal(opened.state.activeTurns.find(t=>t.chatId===fifth.id).status,'queued')
 await assert.rejects(call('chat:workshop',{root:db.root,id:fifth.id,from:'code',to:'game'}))
 assert.equal(await call('stop',{...waiting.scope,chatId:fourth.id}),false)
 assert.equal(await call('stop',waiting.scope),true)
 await cancelled
 assert.equal(events.filter(e=>e.turnId===waiting.scope.turnId&&e.kind==='agent-work'&&e.phase==='end'&&e.status==='cancelled').length,1)
 assert.equal((await call('active-projects:list')).rows.length,4)
 await assert.rejects(call('active-projects:open',queueRow))
 assert.equal(runs.length,4)
 await call('stdin',{terminalId:termA.terminalId,value:'one'})
 await call('resize',{terminalId:termB.terminalId,cols:90,rows:30})
 ptys[0].output('first');ptys[1].output('second')
 assert.equal(ptys[0].input,'one');assert.deepEqual(ptys[1].size,[90,30])
 assert.deepEqual(events.filter(e=>e.kind==='pty').map(e=>e.terminalId),[termA.terminalId,termB.terminalId])
 await call('close',termA);assert(await call('stdin',{...termB,value:'still open'}))
 runs[0].emit({kind:'ask',id:'question',name:'test'})
 await call('reply',{...turns[0].scope,id:'question',allow:true})
 assert.deepEqual(runs[0].approval,{id:'question',allow:true})
 assert.equal(runs[1].approval,undefined)
 await call('project',{root})
 await call('steer',{...turns[0].scope,profileId:'primary',text:'check',files:['shared.txt']})
 assert.match(runs[0].steer,/shared.txt/);assert.equal(runs[3].steer,undefined)
 await call('stop',turns[1].scope);await turns[1].response
 assert.equal((await call('active-projects:list')).rows.length,3)
 for(const i of [0,2,3])runs[i].finish()
 const chats=await Promise.all(turns.map(t=>t.response))
 chats.forEach((c,i)=>assert.equal(c.messages.at(-1).text,'answer '+runs[i].turnId))
 assert.equal(fs.readFileSync(path.join(root,'shared.txt'),'utf8'),'owner')
 await call('close',termB)
 actor.reset()
 const restored=await call('state')
 assert.equal(restored.activeTurns.length,0);assert.equal(runs.length,4)
 for(const c of chats)assert.equal(restored.chats.find(r=>r.id===c.id).messages.length,c.messages.length)
 console.log('PASS 3 Git + 1 other + queued open/cancel, 2 synthetic PTY, scoped approval/steer/stop, restart',desktop?'Electron':'Node',packed?'ASAR':process.env.QA25_EXTRACTED?'extracted ASAR':'source')
}
app.whenReady().then(scenario).then(()=>finish(0),e=>{console.error(e);finish(1)})
function finish(code){actor?.stop();if(desktop)app.exit(code);else process.exit(code)}
