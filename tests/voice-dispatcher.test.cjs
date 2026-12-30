'use strict'
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events')
const {TOOLS,createVoiceDispatcher,projectBrokerTargets}=require('../main/voice-dispatcher'),{createLiveAssistant}=require('../main/assistant-live')
const wait=()=>new Promise(setImmediate)
async function run(){
 const scope={dispatcher:true,dispatcherSession:'session-one'},now=Date.now()
 let live=true,epoch='epoch-one',events=[],prepared=[],discarded=[],counter=0
 const target=()=>({profileId:'profile-one',epoch,name:'Profile 1',status:'working',available:true,email:'secret-email',identity:'hidden-identity',projects:[{id:'p1',name:'Project',root:'C:/private',canCreate:true,createAccess:['read','write'],chats:[{id:'c1',title:'Chat one',access:'write',canStart:false,canStop:true,canSteer:false,model:'demo',effort:'high',messages:['private transcript']},{id:'c2',title:'Chat two',access:'read',canStart:true},{id:'c3',title:'Chat three',access:'read',canStart:false,canSteer:true,canStop:true}]}],tasks:[{projectId:'p1',chatId:'c1',turnId:'t1',access:'write',status:'running',startedAt:now,prompt:'private prompt'},{projectId:'p1',chatId:'c3',turnId:'t3',access:'read',status:'running',startedAt:now}]})
 let held=null
 const reply=cmd=>({...cmd,proposalId:'proposal-'+(++counter),expiresAt:Date.now()+120000,profileName:'Profile 1',projectName:'Project',chatTitle:cmd.title||'Chat',actualAccess:cmd.chatId==='c1'?'write':cmd.access,identity:'hidden-identity'})
 const dispatcher=createVoiceDispatcher({authorized:s=>live&&s.dispatcherSession===scope.dispatcherSession,targets:()=>[target(),{...target(),profileId:'not-opted-in',available:false}],prepare:async cmd=>{prepared.push(cmd);if(held)await held;return reply(cmd)},discard:k=>discarded.push(k),emit:e=>events.push(e)})
 await assert.rejects(dispatcher.invoke('list_profiles',{},{}))
 const adapted=projectBrokerTargets([{profileId:'p',epoch:'e',identity:'secret',busy:true,projects:[{projectId:'a',name:'A',chats:[{chatId:'c',title:'C',access:'read',canStart:false,turnId:'t',status:'editing'}]}]}],()=> 'Named profile');assert.equal(adapted[0].tasks[0].turnId,'t');assert.equal(adapted[0].name,'Named profile');assert.ok(!JSON.stringify(adapted).includes('secret'))
 const profiles=await dispatcher.invoke('list_profiles',{},scope);assert.deepEqual(profiles.profiles.map(p=>p.profileId),['profile-one']);assert.ok(!JSON.stringify(profiles).includes('secret'))
 const projects=await dispatcher.invoke('list_profile_projects',{profileId:'profile-one'},scope);assert.ok(!JSON.stringify(projects).includes('C:/private'))
 const chats=await dispatcher.invoke('list_profile_chats',{profileId:'profile-one',projectId:'p1'},scope);assert.ok(!JSON.stringify(chats).includes('private transcript'))
 const tasks=await dispatcher.invoke('list_tasks',{profileId:'profile-one'},scope);assert.ok(!JSON.stringify(tasks).includes('private prompt'));assert.equal(tasks.tasks[0].turnId,'t1')
 const input={profileId:'profile-one',projectId:'p1',chatId:'c2',prompt:'New project task',access:'read'}
 await assert.rejects(dispatcher.invoke('propose_task',{...input,access:'write'},scope));await assert.rejects(dispatcher.invoke('propose_task',{...input,unknown:true},scope))
 await assert.rejects(dispatcher.invoke('propose_task',{...input,chatId:'c1',access:'write'},scope))
 epoch='epoch-changed';await assert.rejects(dispatcher.invoke('propose_task',input,scope));assert.equal(prepared.length,0)
 await dispatcher.invoke('list_profiles',{},scope)
 const [p,q]=await Promise.all([dispatcher.invoke('propose_task',input,scope),dispatcher.invoke('propose_task',input,scope)])
 assert.equal(p.proposalId,q.proposalId);assert.equal(prepared.length,1);assert.equal(events.length,1);assert.match(p.message,/не запускалась/);assert.ok(!JSON.stringify(p).includes('epoch'));assert.equal(events[0].proposal.prompt,input.prompt)
 await assert.rejects(dispatcher.invoke('propose_steer',{...input,turnId:'t1'},scope))
 await assert.rejects(dispatcher.invoke('propose_steer',{profileId:'profile-one',projectId:'p1',chatId:'c1',turnId:'t1',prompt:'Write steering unavailable'},scope))
 const steer={profileId:'profile-one',projectId:'p1',chatId:'c3',turnId:'t3',prompt:'Clarification'}
 assert.equal((await dispatcher.invoke('propose_steer',steer,scope)).proposalCreated,true);assert.equal(prepared.at(-1).access,'read')
 await assert.rejects(dispatcher.invoke('propose_stop',{profileId:'profile-one',projectId:'p1',chatId:'c1',turnId:'different'},scope))
 const stopInput={profileId:'profile-one',projectId:'p1',chatId:'c1',turnId:'t1'}
 let release;held=new Promise(r=>release=r)
 const late=dispatcher.invoke('propose_stop',stopInput,scope);await wait();dispatcher.clear();live=false;release();await assert.rejects(late);assert.equal(discarded.length,3);assert.equal(events.filter(e=>e.kind==='command-center:voice-proposal').length,2)
 // New chat is an exact proposal only; allowed private project, title, access, optional task.
 const newScope={dispatcher:true,dispatcherSession:'new-session'}
 let createAllowed=true,created=[],newEvents=[]
 const creator=createVoiceDispatcher({authorized:s=>s.dispatcherSession==='new-session',targets:()=>{const t=target();t.projects[0].canCreate=createAllowed;return [t]},prepare:async cmd=>{created.push(cmd);return reply(cmd)},emit:e=>newEvents.push(e)})
 const projectsNew=await creator.invoke('list_profile_projects',{profileId:'profile-one'},newScope)
 assert.equal(projectsNew.projects[0].canCreate,true);assert.deepEqual(projectsNew.projects[0].createAccess,['read','write'])
 const newInput={profileId:'profile-one',projectId:'p1',title:'  New scoped chat  ',access:'read'}
 await assert.rejects(creator.invoke('propose_new_chat',{...newInput,title:'bad\nname'},newScope))
 await assert.rejects(creator.invoke('propose_new_chat',{...newInput,prompt:10},newScope))
 createAllowed=false;await assert.rejects(creator.invoke('propose_new_chat',newInput,newScope));createAllowed=true
 assert.equal(created.length,0)
 let n=await creator.invoke('propose_new_chat',newInput,newScope)
 assert.equal(n.proposalCreated,true);assert.equal(created[0].kind,'create-chat');assert.equal(created[0].chatId,null);assert.equal(created[0].title,'New scoped chat');assert.equal(created[0].prompt,undefined)
 assert.equal(newEvents[0].proposal.title,'New scoped chat')
 n=await creator.invoke('propose_new_chat',{...newInput,title:'With task',access:'write',prompt:'One bounded task'},newScope)
 assert.equal(n.proposalCreated,true);assert.equal(created[1].prompt,'One bounded task');assert.equal(newEvents[1].proposal.access,'write')
 let settings={assistantLive:{keyEnc:'enc:opaque-fake-key'}},sent=[],calls=[],ws,toolHold=null
 const assistant=createLiveAssistant({proxy:()=>({}),allowed:()=>true,emit:()=>{},arm:()=>{},revoke:()=>{},loadSettings:()=>settings,saveSettings:s=>settings=s,encrypt:s=>'enc:'+s,decrypt:s=>s.slice(4),tools:TOOLS,invokeTool:async(name,args,s)=>{calls.push(s);if(toolHold)await toolHold;return {ok:true}},connector:()=>{ws=new EventEmitter;ws.send=x=>(sent.push(x),true);ws.close=()=>{};return ws}})
 await assistant.handle('assistant:arm',{dispatcher:false});await assert.rejects(assistant.handle('assistant:start',{dispatcher:true}))
 await assistant.handle('assistant:arm');let a=await assistant.handle('assistant:start',{root:'r1',chat:'c1'});ws.emit('open');assert.equal(JSON.stringify(sent.at(-1)).includes('list_profiles'),false);ws.emit('message',{setupComplete:{}})
 ws.emit('message',{toolCall:{functionCalls:[{id:'bad',name:'list_profiles',args:{}}]}});await wait();assert.equal(calls.length,0)
 await assistant.handle('assistant:scope',{id:a.id,root:'r2',chat:'c2',dispatcher:true});assert.equal(assistant.dispatcherAllowed({dispatcher:true,dispatcherSession:a.id}),false)
 await assistant.handle('assistant:stop')
 await assistant.handle('assistant:arm',{dispatcher:true});a=await assistant.handle('assistant:start',{root:'r1',chat:'c1',dispatcher:true});ws.emit('open');assert.equal(JSON.stringify(sent.at(-1)).includes('list_profiles'),true);assert.equal(JSON.stringify(sent.at(-1)).includes('dispatcherOnly'),false);assert.match(sent.at(-1).setup.systemInstruction.parts[0].text,/Чатик-диспетчер/);assert.match(sent.at(-1).setup.systemInstruction.parts[0].text,/не расширяй разрешения/i);assert.match(sent.at(-1).setup.systemInstruction.parts[0].text,/по каждому профилю отдельно/);assert.match(sent.at(-1).setup.systemInstruction.parts[0].text,/не повторяй команду автоматически/);ws.emit('message',{setupComplete:{}})
 await assistant.handle('assistant:scope',{id:a.id,root:'r2',chat:'c2',dispatcher:false})
 ws.emit('message',{toolCall:{functionCalls:[{id:'allowed',name:'list_profiles',args:{}}]}});await wait()
 assert.equal(calls[0].dispatcherSession,a.id);assert.equal(calls[0].chat,'c2');assert.equal(assistant.dispatcherAllowed({...calls[0],dispatcherCall:undefined}),true);assert.equal(assistant.dispatcherAllowed(calls[0]),false)
 let unlock;toolHold=new Promise(r=>unlock=r)
 const sentBefore=sent.length;ws.emit('message',{toolCall:{functionCalls:[{id:'cancelled',name:'list_profiles',args:{}}]}});await wait()
 assert.equal(assistant.dispatcherAllowed(calls.at(-1)),true)
 ws.emit('message',{toolCallCancellation:{ids:['cancelled']}});assert.equal(assistant.dispatcherAllowed(calls.at(-1)),false)
 unlock();await wait();assert.equal(sent.length,sentBefore)
 await assistant.handle('assistant:stop');assert.equal(assistant.dispatcherAllowed(calls[0]),false);assert.equal(settings.assistantLive.dispatcher,undefined)
 console.log('voice dispatcher: session consent, scoped projections, stale epoch, exact start/steer/stop/create-chat proposal only, deduplication, ended session revocation, no credentials or provider calls PASS')
}
run().catch(e=>{console.error(e);process.exitCode=1})
