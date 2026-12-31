'use strict'
// Full main/preload/renderer path. The provider and native approvals are synthetic.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
module.exports=({dialog,project,agents})=>{
 const approvals=[],jobs=[],tasks=[1,2,3].map(slot=>({slot,taskId:'step'+slot,goal:['Подобрать типографику и цветовую гамму','Проверить структуру страницы и доступность','Подготовить критерии финальной проверки'][slot-1],output:'Проверяемое резюме',dependsOn:slot===3?['step1','step2']:[]}))
 const original=dialog.showMessageBox
 dialog.showMessageBox=async(w,o)=>{
  if(!['Windsurf','Субагент Чатика'].includes(o.title))return original(w,o)
  approvals.push(o.title);return {response:1}
 }
 let failure
 agents.codex=({emit,ephemeral,writable,prompt,cwd,codexModel,effort})=>{
  const id=jobs.length,threadId='offline-thread-'+id,turnId='offline-turn-'+id
  let complete
  const done=new Promise(resolve=>{complete=resolve})
  emit({kind:'session',value:threadId})
  emit({kind:'provider-turn',turnId,threadId})
  const finish=status=>{
   try{
    assert.equal(path.resolve(cwd),path.resolve(project))
    if(id<4){
     assert(ephemeral&&!writable)
     assert.equal(codexModel,'demo')
     assert.equal(effort,'low')
     if(id===3)assert(prompt.includes('answer-1')&&prompt.includes('answer-2'))
     emit({kind:'text',value:JSON.stringify(id?{summary:'answer-'+id,tests:['Офлайн-проверка']}:{tasks})})
    }else{
     assert(writable&&!ephemeral)
     assert([1,2,3].every(n=>prompt.includes('answer-'+n)))
     fs.writeFileSync(path.join(project,'index.html'),'<!doctype html><title>Fixture</title><h1>Local team result</h1>')
     emit({kind:'text',value:'Итог собран.\nCHATIK_PRIMARY_RESULT: {"kind":"website","path":"index.html"}'})
    }
   }catch(e){failure=e;status='failed'}
   emit({kind:'provider-terminal',terminal:true,status,threadId,turnId});complete('')
  }
  jobs.push({finish})
  if(id===0||id>=3)setImmediate(()=>finish('completed'))
  return {done,stop:()=>finish('cancelled'),respond(){},steer:async()=>{}}
 }
 return async({win,q,click,until,wait,ok,repo,packed})=>{
  const dir=path.join(repo,'qa','windsurf24',packed?'asar':'after')
  fs.mkdirSync(dir,{recursive:true})
  const shot=async label=>{
   await wait(350);win.webContents.invalidate()
   await win.webContents.capturePage();await wait(300)
   fs.writeFileSync(path.join(dir,label+'.png'),(await win.webContents.capturePage()).toPNG())
   ok(await q("['.wind','.wind-top','.wind-grid','.wind-compose'].every(s=>{const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1})"),label+' width')
  }
  const pointer=async selector=>{
   const point=await q(`(()=>{const e=document.querySelector('${selector}');e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return {x:Math.floor(r.x+r.width/2),y:Math.floor(r.y+r.height/2)}})()`)
   for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...point,button:'left',clickCount:1})
   await wait(150)
  }
  win.setMinimumSize(360,580);win.setContentSize(1280,820)
  await until("document.getElementById('ndWorkMode')?.options.length===29&&!document.getElementById('ndWorkMode').disabled",'local Codex ready')
  await wait(650)
  await click('#windOpen')
  await until('!!document.querySelector(".wind[open] .wind-send:enabled")','windsurf ready',3000)
  await shot('team-idle')
  await pointer('.wind-settings')
  await q(`document.querySelectorAll('.wind fieldset').forEach(box=>{const [m,e]=[...box.querySelectorAll('select')].slice(-2);m.value='demo';m.dispatchEvent(new Event('change'));e.value='low'});document.querySelector('#access').value='write'`)
  await pointer('.wind-primary')
  await until("document.querySelector('.wind-drawer').hidden",'settings saved',3000)
  await q(`Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{
   window.micAudio=new AudioContext()
   await micAudio.resume()
   const output=micAudio.createMediaStreamDestination()
   const signal=micAudio.createBufferSource()
   signal.buffer=micAudio.createBuffer(1,48000,48000)
   const channel=signal.buffer.getChannelData(0)
   for(let i=0;i<channel.length;i++)channel[i]=(Math.random()-.5)*.05
   signal.loop=true;signal.connect(output);signal.start()
   window.micStream=output.stream
   return micStream
  }}});true`)
  await pointer('.wind-mic')
  await until("document.querySelector('.wind-mic').classList.contains('recording')",'synthetic mic',2000)
  await wait(1600)
  await pointer('.wind-mic')
  await until("document.querySelector('.wind-compose textarea').value.includes('трёх')",'editable voice draft',3000)
  ok(await q("micStream.getAudioTracks()[0].readyState==='ended'")&&jobs.length===0,'dictation releases microphone and waits for explicit send')
  await q("micAudio.close()")
  await pointer('.wind-send')
  await until("document.querySelectorAll('.wind-actor[data-state=running]').length===2",'two active tasks',6000)
  ok(jobs.length===3&&approvals.length===4,'plan and two independent confirmed launches')
  await shot('team-live')
  await q("document.querySelector('.wind-compose textarea').value='Что делает дизайнер?'")
  await pointer('.wind-send')
  await until("!document.querySelector('.wind-drawer').hidden",'agent status')
  ok(await q("document.querySelector('.wind-drawer').textContent.includes('Подобрать типографику')")&&jobs.length===3,'status opens the assigned task without sending a chat turn')
  await pointer('.wind-drawer>div button')
  await q("document.querySelector('.wind-compose textarea').value=''")
  await pointer('.wind-mic')
  await until("document.querySelector('.wind-mic').classList.contains('recording')",'mic before exit',2000)
  await pointer('.wind-exit')
  await wait(300)
  ok(await q("micStream.getAudioTracks()[0].readyState==='ended'"),'exit releases microphone')
  await q("micAudio.close()")
  await click('#windOpen')
  await until("document.querySelectorAll('.wind-actor[data-state=running]').length===2&&!!document.querySelector('.wind[open]')",'return')
  win.setContentSize(360,800)
  await shot('team-compact')
  await pointer('.wind-log')
  await shot('team-journal')
  await pointer('.wind-drawer>div button')
  win.setContentSize(1280,820)
  jobs[1].finish('completed');await wait(250)
  ok(jobs.length===3,'dependency blocked until both results')
  jobs[2].finish('completed')
  await until("document.querySelector('.wind-captain p').textContent.includes('Готово')||!document.querySelector('.wind').open",'integration',7000).catch(async e=>{console.log(await q("document.querySelector('.wind-tip').textContent"));throw failure||e})
  if(failure)throw failure
  ok(jobs.length===5&&approvals.length===5,'three real harness tasks and single integration with synthetic provider')
  await until("!document.querySelector('#previewBox').hidden&&document.querySelector('#previewAddress').value.includes('index.html')",'verified HTML preview',5000)
  ok(await q("document.querySelectorAll('#sessions .session').length===1"),'one chat')
 }
}
