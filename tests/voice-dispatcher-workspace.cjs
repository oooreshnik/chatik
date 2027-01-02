'use strict'
// Actual workspace guard + assistant-live + voice dispatcher + native confirmation flow.
// Synthetic broker/connector only: no real profile, API, microphone, or network.
const {app,dialog}=require('electron'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),{EventEmitter}=require('events')
const root=path.resolve(__dirname,'..'),manifest=require('../package.json')
// QA-only selection of a direct project release directory. Never inspect an
// installed app or follow a reparse point outside the verified build.
function releaseOutput(root,manifest,disk){
 const name=process.env.QA_RELEASE_DIR??manifest.build.directories.output
 assert(typeof name==='string'&&/^release-310-preview1(?:-[A-Za-z0-9][A-Za-z0-9._-]{0,80})?$/.test(name),'QA_RELEASE_DIR must be a direct 3.1 release directory name')
 const realRoot=disk.realpathSync.native(root),out=path.join(realRoot,name)
 assert.equal(path.dirname(out),realRoot)
 for(const dir of [out,path.join(out,'win-unpacked'),path.join(out,'win-unpacked','resources')]){
  const st=disk.lstatSync(dir)
  assert(st.isDirectory()&&!st.isSymbolicLink(),'Invalid release directory: '+dir)
  assert.equal(disk.realpathSync.native(dir),dir,'Release path redirects through a link')
 }
 const archive=path.join(out,'win-unpacked','resources','app.asar'),st=disk.lstatSync(archive)
 assert(st.isFile()&&!st.isSymbolicLink()&&disk.realpathSync.native(archive)===archive,'Expected physical release ASAR')
 return out
}
const base=process.env.CHECK_ASAR==='1'?path.join(releaseOutput(root,manifest,require('original-fs')),'win-unpacked','resources','app.asar','main'):path.join(root,'main')
const home=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-voice-workspace-'));app.setPath('userData',home);app.setPath('documents',home)
const wait=()=>new Promise(setImmediate)
let ws,sent=[],events=[],handlers={},submitted=[],identity='a'.repeat(64),epoch='current-epoch',dialogResponse=0,dialogHold=null
const target=()=>({profileId:'fixture-target',epoch,identity,busy:false,projects:[{projectId:'target-project',name:'Target project',canCreate:true,createAccess:['read','write'],chats:[{chatId:'target-chat',title:'Target chat',access:'read',canStart:true,status:'idle'}]}]})
const broker={config:()=>({enabled:true,available:true}),targets:()=>[target()],heartbeat:()=>{},poll:()=>{},submit:(intent,{confirmed})=>{assert.equal(confirmed,true);submitted.push(intent);return {commandId:'synthetic-command-'+submitted.length,state:'queued'}},close(){}}
const brokerModule=require(path.join(base,'profile-command-broker'));brokerModule.createProfileCommandBroker=()=>broker
const receiver=require(path.join(base,'profile-command-receiver'));receiver.createProfileCommandReceiver=()=>({identity:()=>identity,refresh:async()=>identity,clear(){}})
const liveModule=require.resolve(path.join(base,'assistant-live.js')),realLive=require(liveModule)
require.cache[liveModule].exports={...realLive,createLiveAssistant:opts=>realLive.createLiveAssistant({...opts,connector:(_,key)=>{
 assert.equal(key,'fixture-opaque-key');ws=new EventEmitter;ws.send=x=>(sent.push(x),true);ws.close=()=>{};return ws
}})}
dialog.showMessageBox=async()=>{if(dialogHold)await dialogHold;return {response:dialogResponse}}
app.whenReady().then(async()=>{
 const guard=(op,fn)=>handlers[op]=fn
 const wc={id:42,isDestroyed:()=>false,mainFrame:{},send:(op,e)=>events.push(e)},win=()=>({webContents:wc})
 let settings={assistantLive:{keyEnc:'enc:fixture-opaque-key',voice:'Kore'}}
 const activityShare={base:home,authorized:()=>true,profiles:()=>[{id:'primary',name:'Primary'},{id:'fixture-target',name:'Fixture target'}]}
 const actor=require(path.join(base,'workspace.js')).workspace({guard,win,backend:'fixture',proxyUrl:()=> 'http://localhost:1',proxy:()=>({type:'http',host:'localhost',port:1}),prepareLogin:async()=>{},localTest:()=>true,isAuthorized:()=>true,loadSettings:()=>settings,saveSettings:s=>settings=s,encrypt:s=>'enc:'+s,decrypt:s=>s.slice(4),activityShare})
 const call=(op,a={})=>handlers['work:call']({sender:wc,senderFrame:wc.mainFrame},op,a)
 const db=await call('state'),context={root:db.root,chat:''}
 async function ask(name,args,id){
  const before=sent.length;ws.emit('message',{toolCall:{functionCalls:[{id,name,args}]}})
  for(let n=0;n<20&&sent.length===before;n++)await wait()
  const response=sent.at(-1)?.toolResponse?.functionResponses?.[0]
  assert.equal(response?.id,id);return response.response.result
 }
 await call('assistant:arm',{dispatcher:false});let a=await call('assistant:start',{...context,dispatcher:false});ws.emit('open');ws.emit('message',{setupComplete:{}})
 assert.ok(!JSON.stringify(sent.findLast(m=>m.setup)).includes('list_profiles'));assert.equal((await ask('list_profiles',{},'denied')).ok,false);assert.equal(submitted.length,0);await call('assistant:stop')
 await call('assistant:arm',{dispatcher:true});a=await call('assistant:start',{...context,dispatcher:true});ws.emit('open');ws.emit('message',{setupComplete:{}})
 assert.match(JSON.stringify(sent.findLast(m=>m.setup)),/list_profiles/)
 let profiles=await ask('list_profiles',{},'list');assert.equal(profiles.profiles[0].name,'Fixture target');assert.ok(!JSON.stringify(profiles).includes(identity));assert.ok(!JSON.stringify(profiles).includes(epoch))
 const prompt={profileId:'fixture-target',projectId:'target-project',chatId:'target-chat',access:'read',prompt:'Synthetic prompt'}
 let p=await ask('propose_task',prompt,'proposal1')
 assert.equal(p.proposalCreated,true);assert.equal(submitted.length,0);const visible=events.find(e=>e.kind==='command-center:voice-proposal').proposal;assert.equal(visible.prompt,prompt.prompt);assert.equal(visible.profileName,'Fixture target')
 dialogResponse=0;assert.equal((await call('command-center:control-confirm',{proposalId:p.proposalId})).state,'cancelled');assert.equal(submitted.length,0)
 p=await ask('propose_task',prompt,'proposal2');dialogResponse=1;assert.equal((await call('command-center:control-confirm',{proposalId:p.proposalId})).state,'queued');assert.equal(submitted.length,1);assert.equal(submitted[0].prompt,prompt.prompt)
 await assert.rejects(call('command-center:control-confirm',{proposalId:p.proposalId}));assert.equal(submitted.length,1)
 const newChat={profileId:'fixture-target',projectId:'target-project',title:'Fixture remote new chat',access:'write',prompt:'Start the exact task after creating'}
 const newProject=await ask('list_profile_projects',{profileId:'fixture-target'},'project-capability');assert.equal(newProject.projects[0].canCreate,true)
 p=await ask('propose_new_chat',newChat,'create-proposal');assert.equal(p.proposalCreated,true);assert.equal(submitted.length,1)
 const createdCard=events.find(e=>e.kind==='command-center:voice-proposal'&&e.proposal.proposalId===p.proposalId).proposal
 assert.equal(createdCard.kind,'create-chat');assert.equal(createdCard.chatId,null);assert.equal(createdCard.title,newChat.title);assert.equal(createdCard.prompt,newChat.prompt)
 assert.equal((await call('command-center:control-confirm',{proposalId:p.proposalId})).state,'queued');assert.equal(submitted.length,2)
 assert.equal(submitted[1].kind,'create-chat');assert.equal(submitted[1].chatId,null);assert.equal(submitted[1].title,newChat.title);assert.equal(submitted[1].prompt,newChat.prompt)
 p=await ask('propose_task',{...prompt,prompt:'Must be revoked'},'proposal3')
 let release;dialogHold=new Promise(r=>release=r);const confirming=call('command-center:control-confirm',{proposalId:p.proposalId});await wait()
 await call('assistant:stop');release();assert.equal((await confirming).state,'cancelled');assert.equal(submitted.length,2);assert.ok(events.some(e=>e.kind==='command-center:voice-clear'&&e.ids.includes(p.proposalId)))
 actor.stop()
 console.log('voice workspace actual guard: ordinary session denied, opted-in safe metadata, proposal no auto-send, native decline/confirm exactly once, exact remote chat+task proposal, cleared pending native dialog on session stop PASS')
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
