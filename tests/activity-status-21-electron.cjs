'use strict'
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik21-task-status-'))
app.setPath('userData',home)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const bundle=require('esbuild').buildSync({stdin:{contents:"import {mountActivityStatus} from './renderer/activity-status.mjs';import {mountQuestions} from './renderer/codex-questions.mjs';window.mountQuestions=mountQuestions;window.mountActivityStatus=mountActivityStatus",resolveDir:root,loader:'js'},bundle:true,write:false,outfile:'fixture.js',platform:'browser',format:'iife'}).outputFiles

const script=bundle.find(x=>x.path.endsWith('.js')).text
const dir=path.join(root,'renderer')
const css=[...fs.readFileSync(path.join(dir,'index.html'),'utf8').matchAll(/href="([\w.-]+\.css)"/g)].map(m=>fs.readFileSync(path.join(dir,m[1]),'utf8')).join('\n')
assert(css.includes('nd-running'))
const html='<!doctype html><meta charset=utf-8><style>'+css+'</style><style>body .layout,#workbench,#code{display:block!important;box-sizing:border-box!important;width:100%!important;min-width:0!important;height:auto!important;margin:0!important;padding:0!important;position:static!important}#inputArea{container-type:inline-size;position:static!important;margin:0 auto!important;width:96%!important}</style><body data-theme="dark"><main class=layout><div id=workbench><main id=code><div id=inputArea><button id=quotaAlert hidden>Проверьте лимит запросов</button><div id=activity>В работе</div><form id=composer><textarea id=prompt placeholder="Напишите Чатику"></textarea></form><div id=deck>Проект · Правки · Один агент</div></div></main></div></main>'
fs.writeFileSync(path.join(home,'fixture.html'),html)
const {PassThrough,Writable}=require('node:stream'),{EventEmitter}=require('node:events')
const sent=[],events=[],child=new EventEmitter()
child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>{}
const send=m=>child.stdout.write(JSON.stringify(m)+'\n')
child.stdin=new Writable({write(data,enc,cb){
 const m=JSON.parse(data);sent.push(m);cb()
 const answer=result=>setImmediate(()=>send({id:m.id,result}))
 if(m.method==='initialize')answer({})
 if(m.method==='thread/start')answer({thread:{id:'thread'},cwd:home,sandbox:{type:'readOnly'},approvalPolicy:'never'})
 if(m.method==='turn/start')answer({turn:{id:'turn'}})
}})
const pause=ms=>new Promise(r=>setTimeout(r,ms))
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest((_d,cb)=>cb({cancel:!/^file:|^data:/.test(_d.url)}))
 const w=new BrowserWindow({show:false,width:1280,height:780,useContentSize:true,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}})
 const q=x=>w.webContents.executeJavaScript(x,true)
 await w.loadFile(path.join(home,'fixture.html'));await q(script)
 const shot=async label=>{await pause(380);fs.mkdirSync(path.join(root,'qa31','status'),{recursive:true});fs.writeFileSync(path.join(root,'qa31','status',label+'.png'),(await w.webContents.capturePage()).toPNG())}
 await q("window.stamp=Date.now();window.t={id:'a',provider:'codex',started:stamp-61500};window.summary={events:43,active:1,current:{type:'command'}};window.stops=0;window.details=0;window.c=mountActivityStatus({now:()=>stamp,getSummary:()=>summary,getQuota:()=>({rows:[{label:'5 ч',item:{remaining:5}}]}),onStop:()=>stops++,onDetails:()=>details++});c.sync(t,'tool');window.scope={profileId:'a',chatId:'one',turnId:'a',root:'demo'};window.calls=[];window.question=mountQuestions({scope:()=>scope,composer,call:async(op,x)=>{calls.push(x);return true},changed:b=>{if(b)inputArea.dataset.question='true';else delete inputArea.dataset.question;c.refresh()}});window.strip=document.querySelector('.nd-activity-strip')")
 const task=require('../main/agents').codex({cwd:home,env:{},prompt:'synthetic',bin:'fixture',launch:()=>child,emit:e=>events.push(e)})
 for(let n=0;n<100&&!events.some(e=>e.kind==='provider-turn');n++)await pause(10)
 assert(events.some(e=>e.kind==='provider-turn'))
 const frame={threadId:'thread',turnId:'turn',itemId:'item',isBlocking:true,autoResolutionMs:null}
 const option={id:'format',header:'Формат',question:'В каком формате подготовить отчёт?',isOther:true,options:[{label:'Таблица',description:'Для сравнения результатов'},{label:'Заметка',description:'Для чтения'},{label:'Презентация',description:'Для встречи'}]}
 const show=async id=>{
  send({method:'item/tool/requestUserInput',id,params:{...frame,questions:[option]}});await pause(15)
  const ev=events.at(-1);assert.equal(ev.kind,'question')
  await q('question.event({...scope,...'+JSON.stringify(ev)+'})')
 }
 await show(55)
 const dimensions=[]
 for(const width of [1280,920,390,360]){
  w.setContentSize(width,760)
  for(const theme of ['dark','light']){
   await q("document.body.dataset.theme='"+theme+"';document.getElementById('quotaAlert').hidden=false")
   await shot('question-'+width+'-'+theme)
   const result=await q("(()=>{const style=getComputedStyle(strip,'::before');return [getComputedStyle(strip).borderRadius,getComputedStyle(composer).borderRadius,style.display,style.animationName,strip.scrollWidth-strip.clientWidth,document.querySelector('.nd-questions').scrollWidth-document.querySelector('.nd-questions').clientWidth,document.documentElement.scrollWidth-innerWidth,strip.clientHeight,quotaAlert.offsetHeight]})()")
   console.log(width,theme,result);assert.equal(result[0],result[1]);assert.notEqual(result[2],'none');assert.equal(result[3],'nd-running');assert(result.slice(4,7).every(n=>n<2));assert(result[7]<=46&&result[8]>0)
  }
 }
 await q("scope.chatId='two';question.sync()");assert(await q("document.querySelector('.nd-questions').hidden"))
 await q("scope.chatId='one';question.sync();document.querySelector('.nd-questions input').focus()")
 w.webContents.sendInputEvent({type:'keyDown',keyCode:'Space'});w.webContents.sendInputEvent({type:'keyUp',keyCode:'Space'});await pause(40)
 assert(await q("document.querySelector('.nd-questions input').checked"))
 for(const id of [55,'other']){
  if(id==='other'){await show(id);await q("const f=document.querySelector('.nd-questions input[type=text]');f.value='Список';f.dispatchEvent(new Event('input'))")}
  const a=await q("document.querySelector('.nd-questions button').click();document.querySelector('.nd-questions button').click();calls.splice(0)")
  assert.equal(a.length,1);assert(task.answerQuestion(a[0].id,a[0].values));assert(!task.answerQuestion(a[0].id,a[0].values))
  assert.deepEqual(sent.at(-1),{id,result:{answers:{format:{answers:[id===55?'Таблица':'Список']}}}})
  send({method:'serverRequest/resolved',params:{threadId:'thread',requestId:id}});await pause(15)
  assert.equal(events.at(-1).kind,'question-end');await q('question.event({...scope,...'+JSON.stringify(events.at(-1))+'})')
 }
 assert.equal(sent.filter(m=>m.method==='turn/start').length,1);assert(!sent.some(m=>m.method==='turn/steer'))
 await show('cancel')
 const cancelled=await q("document.querySelector('.nd-q-cancel').click();calls.splice(0)")
 assert.equal(cancelled.length,1);assert(task.cancelQuestion(cancelled[0].id))
 assert.equal(task.answerQuestion(cancelled[0].id,['Таблица']),false)
 assert.equal(sent.at(-1).error.code,-32000)
 await q('question.event({...scope,...'+JSON.stringify(events.at(-1))+'})')
 task.stop();task.stop()
 assert.equal(sent.filter(m=>m.method==='turn/interrupt').length,1)
 let ended=false;task.done.then(()=>ended=true)
 send({id:sent.at(-1).id,result:{}})
 send({method:'turn/completed',params:{threadId:'thread',turn:{id:'wrong',status:'interrupted'}}})
 await pause(15);assert.equal(ended,false)
 send({method:'turn/completed',params:{threadId:'thread',turn:{id:'turn',status:'interrupted'}}})
 await task.done
 assert.equal(events.filter(x=>x.kind==='provider-terminal').at(-1).status,'cancelled')
 await q('quotaAlert.hidden=true')
 for(const width of [1280,920,390,360]){
  w.setContentSize(width,760)
  const heights=[]
  for(const [kind,type] of [['tool','command'],['reading','file'],['thinking',null],['editing','file'],['tool','mcp'],['responding',null],['approval',null]]){
   const theme=kind==='reading'||kind==='editing'?'light':'dark'
   heights.push(await q("document.body.dataset.theme='"+theme+"';summary.current="+(type?"{type:'"+type+"'}":"null")+";c.sync(t,'"+kind+"');strip.getBoundingClientRect().height"))
   if(kind==='tool'&&type==='command')assert(await q("document.querySelector('.nd-task-operation').textContent==='Выполняет команду'"))
   if(width===360||width===1280||kind==='tool')await shot(kind+'-'+type+'-'+width)
  }
  assert(Math.max(...heights)-Math.min(...heights)<2)
  dimensions.push(heights)
 }
 assert(await q("!document.querySelector('.nd-task-limits')&&document.querySelector('.nd-task-clock').textContent==='1 мин 1 с'"))
 assert(await q("document.querySelector('.nd-task-more').click();document.querySelector('.nd-task-details').click();document.querySelector('.nd-task-stop').click();details===1&&stops===1"))
 w.webContents.debugger.attach('1.3')
 await w.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
 assert.equal(await q("getComputedStyle(strip,'::before').animationName"),'none')
 assert(await q("c.sync(t,'completed');strip.hidden&&!inputArea.dataset.livePhase"))
 const latency=await q("(()=>{const samples=[];for(let i=0;i<100;i++){const start=performance.now();c.sync(t,i%2?'reading':'thinking');strip.getBoundingClientRect();samples.push(performance.now()-start)}c.sync(null);c.dispose();return samples.sort((a,b)=>a-b)[94]})()")
 console.log('PASS JSONL native request + choice + custom input + scoped resolution, phase heights',JSON.stringify(dimensions),'p95 refresh + layout ms',latency)
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
setTimeout(()=>app.exit(2),50000).unref()
