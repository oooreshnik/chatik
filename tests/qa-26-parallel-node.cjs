'use strict'
// Cloud/Node-only adaptation of parallel-25-electron.cjs: exercise real
// workspace IPC and Git while intentionally not claiming native Windows PTY,
// Electron/DPAPI, CLI authentication or true provider execution.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const Module=require('node:module'),{EventEmitter}=require('node:events'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik26-workspace-')),other=path.join(home,'other')
fs.mkdirSync(other);fs.mkdirSync(path.join(home,'sessionData'))
const app=Object.assign(new EventEmitter(),{getPath:()=>home,getVersion:()=>require('../package.json').version,getAppPath:()=>path.resolve(__dirname,'..'),whenReady:async()=>{},setPath(){},commandLine:{appendSwitch(){}}})
const electron={app,nativeImage:null,dialog:{showOpenDialog:async()=>({canceled:false,filePaths:[other]})},safeStorage:{isEncryptionAvailable:()=>true,encryptString:t=>Buffer.from(t),decryptString:b=>b.toString()},ipcMain:new EventEmitter(),session:{},shell:{},Notification:{isSupported:()=>false}}
const originalLoad=Module._load
Module._load=function(name,...args){if(name==='electron')return electron;if(name==='node-pty')throw Error('Native PTY not part of this fixture');return originalLoad.call(this,name,...args)}
const mod=name=>require(path.join(__dirname,'../main',name))
const runs=[],events=[],handlers={},wc={id:1,isDestroyed:()=>false,mainFrame:{},send:(_channel,e)=>events.push(e)}
const call=(op,a={})=>handlers['work:call']({sender:wc,senderFrame:wc.mainFrame},op,a)
const git=(cwd,...args)=>execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-C',cwd,...args],{stdio:'ignore'})
const wait=async n=>{for(let i=0;i<800&&runs.length<n;i++)await new Promise(r=>setTimeout(r,25));assert.equal(runs.length,n)}
let actor
async function scenario(){
 mod('route').via=async()=>({status:200,text:async()=>''})
 Object.assign(mod('codex'),{binary:()=> 'fixture',status:async()=>({signed:true}),controller:()=>({busy:()=>false,stop(){},cancelLimits:async()=>{},selection:()=>({model:'',effort:''}),handle:async()=>null})})
 mod('agents').codex=({emit,cwd})=>{
  const turnId=randomUUID(),threadId=randomUUID(),row={emit,cwd,turnId,threadId};runs.push(row);emit({kind:'session',value:threadId});emit({kind:'provider-turn',threadId,turnId})
  let resolve;const done=new Promise(r=>resolve=r)
  row.finish=(status='completed')=>{emit({kind:'text',value:'answer '+turnId});emit({kind:'provider-terminal',threadId,turnId,status,terminal:true});resolve('')}
  return {done,stop:()=>row.finish('cancelled'),respond:(id,allow)=>row.approval={id,allow},steer:async text=>{row.steer=text;emit({kind:'steered',value:text})}}
 }
 actor=mod('workspace').workspace({guard:(op,fn)=>handlers[op]=fn,win:()=>({webContents:wc}),backend:'fixture',proxyUrl:()=> 'http://localhost:1',proxy:()=>({type:'http',host:'localhost',port:1}),localTest:()=>true,isAuthorized:()=>true,loadSettings:()=>({}),saveSettings(){}})
 const {root}=await call('state');assert(path.isAbsolute(root));fs.writeFileSync(path.join(root,'shared.txt'),'base')
 git(root,'init','-b','main');git(root,'add','shared.txt');git(root,'commit','-m','base');fs.writeFileSync(path.join(root,'shared.txt'),'owner')
 const create=async(root,title)=>call('chat:create',{root,title})
 const start=chat=>{const scope={root:chat.root,chatId:chat.id,turnId:randomUUID()};const response=call('send',{...scope,id:chat.id,prompt:'fixture '+chat.id,agent:'codex',write:true,files:[]});response.catch(()=>{});return {scope,response}}
 const first=await create(root,'original'),turns=[start(first)];await wait(1)
 for(let i=1;i<=2;i++){
  const origin=await create(root,'fork '+i),a={root,chatId:origin.id,write:true},plan=await call('worktree:plan',a)
  assert.equal(plan.mode,'fork');assert(plan.preview.dirty)
  const copy=await call('worktree:fork',{...a,worktreeToken:plan.preview.token,worktreeConfirmed:true,worktreeAcceptDirty:true})
  const db=await call('project',{root:copy.root}),chat=db.chats.find(c=>c.id===copy.chatId);assert.equal(chat.fork.baseHead,plan.preview.head)
  turns.push(start(chat));await wait(i+1);assert.equal(runs[i].cwd,copy.root);fs.writeFileSync(path.join(copy.root,'shared.txt'),'work '+i);await call('project',{root})
 }
 if(process.platform!=='win32')await assert.rejects(call('terminal',{root,chatId:first.id}),/только на Windows/)
 const db=await call('project'),fourth=await create(db.root,'other');turns.push(start(fourth));await wait(4)
 assert.equal(new Set(runs.map(r=>r.cwd)).size,4);assert.equal((await call('active-projects:list')).rows.length,4)
 runs[0].emit({kind:'ask',id:'question',name:'test'});await call('reply',{...turns[0].scope,id:'question',allow:true})
 assert.deepEqual(runs[0].approval,{id:'question',allow:true});assert.equal(runs[1].approval,undefined)
 await call('project',{root});await call('steer',{...turns[0].scope,profileId:'primary',text:'check',files:['shared.txt']})
 assert.match(runs[0].steer,/shared.txt/);assert.equal(runs[3].steer,undefined)
 await call('stop',turns[1].scope);await turns[1].response;assert.equal((await call('active-projects:list')).rows.length,3)
 for(const i of [0,2,3])runs[i].finish()
 const chats=await Promise.all(turns.map(t=>t.response));chats.forEach((c,i)=>assert.equal(c.messages.at(-1).text,'answer '+runs[i].turnId))
 assert.equal(fs.readFileSync(path.join(root,'shared.txt'),'utf8'),'owner')
 actor.reset();const restored=await call('state');assert.equal(restored.activeTurns.length,0);assert.equal(runs.length,4)
 for(const c of chats)assert.equal(restored.chats.find(r=>r.id===c.id).messages.length,c.messages.length)
 console.log('PASS production workspace IPC, 3 real Git + 1 other, scoped approval/steer/stop, restart; native PTY explicitly not tested')
}
scenario().then(()=>finish(0),e=>{console.error(e);finish(1)})
function finish(code){try{actor?.stop()}finally{Module._load=originalLoad;fs.rmSync(home,{recursive:true,force:true,maxRetries:3});process.exit(code)}}
