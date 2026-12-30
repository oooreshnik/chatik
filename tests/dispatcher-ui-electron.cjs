
'use strict'
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-dispatcher-ui-'))
app.setPath('userData',home)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const source=fs.readFileSync(path.resolve(__dirname,'../renderer/command-dispatcher.mjs'),'utf8').replace('export function mountDispatcher','function mountDispatcher')
const style=fs.readFileSync(path.resolve(__dirname,'../renderer/command-dispatcher.css'),'utf8')
const fixture=path.join(home,'fixture.html')
fs.writeFileSync(fixture,'<!doctype html><meta charset=utf-8><style>body{margin:18px;font:14px system-ui;--base:#171b20;--card:#20252c;--soft:#29313a;--tint:#183d3b;--accent:#44d9c6;--ink:#f1f5f7;--muted:#a0a9b5;--line:#37414b;background:var(--base);color:var(--ink)}*{box-sizing:border-box}[hidden]{display:none!important}'+style+'</style><main id="host"></main>')

const script=source+'\n'+"\nconst records=[],now=Date.now(),roster=[{id:'primary',name:'Основной',current:true,running:true,status:'active',live:{authorized:true,provider:'Codex',model:'Demo',state:'working',projectName:'Нейроофис',taskName:'Серия 7',startedAt:now-72000,lastSeen:now,quotas:[{label:'5 часов',remainingPercent:75,resetAt:now+60000}]}},{id:'p1',name:'Сценарист',running:true,status:'active'},{id:'p2',name:'Разработчик',running:true,status:'active'},{id:'p3',name:'Архив',running:false,status:'archived'}]\nlet targets=[{profileId:'p1',epoch:'e1',busy:false,projects:[{projectId:'a',name:'Нейроофис',chats:[{chatId:'a1',title:'Серия 7',access:'read',status:'idle',canStart:true}]}]},{profileId:'p2',epoch:'e2',busy:false,projects:[{projectId:'b',name:'Чатик',chats:[{chatId:'b1',title:'Лендинг',access:'write',status:'idle',canStart:true}]}]}]\nconst config={available:true,enabled:false,senders:[],profiles:roster,currentProfileId:'primary'};let seq=0\nconst call=async(op,data)=>{records.push([op,structuredClone(data)]);if(op==='command-center:control-config')return config;if(op==='command-center:control-targets')return targets;if(op==='command-center:control-submit'||op==='command-center:control-confirm')return{commandId:'command-'+(++seq),state:'queued'};if(op==='command-center:control-status')return{commandId:data.commandId,state:'started'};if(op==='command-center:control-discard')return true;if(op==='command-center:control-configure'){config.enabled=data.enabled;config.senders=data.senders;return config}throw Error(op)}\nwindow.test={records,roster,change:(label,value)=>{const n=Array.from(document.querySelectorAll('select')).find(n=>n.getAttribute('aria-label')===label);n.value=value;n.dispatchEvent(new Event('change',{bubbles:true}))},prompt:t=>{const n=document.querySelector('.ccd-prompt');n.value=t;n.dispatchEvent(new Event('input',{bubbles:true}))},click:title=>{const n=Array.from(document.querySelectorAll('.ccd button')).find(n=>n.textContent===title);if(!n||n.disabled||n.hidden)throw Error('button unavailable '+title);n.click()},replaceEpoch:(id,epoch)=>{targets=targets.map(t=>t.profileId===id?{...t,epoch}:t)},activeStop:()=>{targets=targets.map(t=>t.profileId==='p2'?{...t,busy:true,projects:[{projectId:'b',name:'Чатик',chats:[{chatId:'b1',title:'Лендинг',access:'write',status:'editing',turnId:'turn-b',canStart:false,canStop:true,canSteer:true}]}]}:t)}}\nconst controller=window.test.controller=mountDispatcher({host:document.querySelector('#host'),call,notify:t=>records.push(['notice',t]),allowed:()=>true,profileId:()=>'primary',profiles:async()=>({profiles:roster}),openProfile:id=>records.push(['open-profile',id]),openVoice:()=>records.push(['voice']),voiceAvailable:()=>true})\ncontroller.activate()\n";

let win,done=false,checks=[]
const wait=ms=>new Promise(r=>setTimeout(r,ms))
function finish(code,error){if(done)return;done=true;if(error)console.error(error.stack||error);fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:code===0,checks,error:error?.message||null},null,2));process.exit(code)}
app.whenReady().then(async()=>{
 win=new BrowserWindow({show:false,width:1380,height:920,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
 win.webContents.setBackgroundThrottling(false)
 await win.loadFile(fixture);await win.webContents.executeJavaScript(script)
 const q=s=>win.webContents.executeJavaScript(s),check=(v,label)=>{assert(v,label);checks.push(label);console.log('PASS '+label)}
 const until=async(s,label)=>{for(let i=0;i<80;i++){if(await q(s))return;await wait(50)}throw Error('Timeout: '+label)}
 const setup=async(p,project,chat,prompt)=>q('test.change("Профиль",'+JSON.stringify(p)+');test.change("Проект",'+JSON.stringify(project)+');test.change("Чат",'+JSON.stringify(chat)+');test.change("Действие","start");test.prompt('+JSON.stringify(prompt)+');test.click("＋ В очередь")')
 const click=label=>q('test.click('+JSON.stringify(label)+')')
 await until('document.querySelectorAll(".ccd-profile-card").length===4','roster')
 check(await q('document.querySelector(".ccd-profile-card[data-profile-id=primary]").textContent.includes("75%")'),'actual quota')
 check(await q('document.querySelector(".ccd-profile-card[data-profile-id=p1]").textContent.includes("Остаток квоты: Неизвестно")'),'unknown receiver quota')
 await setup('p1','a','a1','Проверить сценарий');await setup('p2','b','b1','Начать сайт')
 check(await q('document.querySelectorAll(".ccd-queue-row[data-state=draft]").length===2 && !test.records.some(x=>x[0]==="command-center:control-submit")'),'two tasks without implicit submission')
 await click('Проверить поручения');check(await q('!Array.from(document.querySelectorAll(".ccd button")).find(b=>b.textContent==="Подтвердить и отправить (2)").hidden'),'explicit review confirmation')
 try{const img=await win.webContents.capturePage();if(!img.isEmpty())fs.writeFileSync(path.join(home,'desktop.png'),img.toPNG())}catch{}
 await click('Подтвердить и отправить (2)');await until('test.records.filter(x=>x[0]==="command-center:control-submit").length===2','confirmed requests')
 const submits=await q('test.records.filter(x=>x[0]==="command-center:control-submit").map(x=>x[1])')
 check(submits[0].targetProfileId==='p1'&&submits[0].access==='read'&&submits[1].targetProfileId==='p2'&&submits[1].access==='write'&&!submits.some(x=>x.identity||x.root),'exact scope and rights')
 await setup('p1','a','a1','stale');await q('test.replaceEpoch("p1","new-e1");test.controller.refresh(true)');await wait(150)
 await click('Проверить поручения');await click('Подтвердить и отправить (1)');await until('!!document.querySelector(".ccd-queue-row[data-state=rejected]")','stale epoch')
 check(await q('test.records.filter(x=>x[0]==="command-center:control-submit").length===2'),'stale request rejected before dispatch')
 const proposal={proposalId:'voice1',expiresAt:Date.now()+10000,targetProfileId:'p2',profileName:'Разработчик',projectId:'b',projectName:'Чатик',chatId:'b1',chatTitle:'Лендинг',kind:'start',access:'write',prompt:'Голосовое поручение'}
 await q('test.controller.voiceProposal('+JSON.stringify(proposal)+')')
 check(await q('document.querySelector(".ccd-queue-row[data-state=draft]").textContent.includes("Голосовое поручение") && !test.records.some(x=>x[0]==="command-center:control-confirm")'),'voice proposal visible, no automatic execution')
 await click('Подтвердить и отправить (1)');await until('test.records.some(x=>x[0]==="command-center:control-confirm")','voice confirmation')
 check(await q('test.records.find(x=>x[0]==="command-center:control-confirm")[1].proposalId==="voice1"'),'same native voice proposal ID')
 await q('test.roster[0].live.lastSeen=Date.now()-60000;test.activeStop();test.controller.refresh(true)');await wait(150)
 check(await q('document.querySelector(".ccd-profile-card[data-profile-id=primary]").dataset.status==="unknown" && !document.querySelector(".ccd-profile-card[data-profile-id=primary]").textContent.includes("75%")'),'stale telemetry withheld')
 await q('test.change("Профиль","p2");test.change("Проект","b");test.change("Чат","b1");test.change("Действие","stop");test.click("＋ В очередь");test.click("Проверить поручения");test.click("Подтвердить и отправить (1)")')
 await until('test.records.filter(x=>x[0]==="command-center:control-submit").length===3','stop request')
 check(await q('(()=>{const x=test.records.filter(x=>x[0]==="command-center:control-submit").at(-1)[1];return x.kind==="stop"&&x.turnId==="turn-b"&&x.access==="read"&&!x.prompt})()'),'exact turn stop read authority')
 win.setContentSize(390,844);await wait(200);check(await q('document.documentElement.scrollWidth<=innerWidth'),'390px reflow no horizontal overflow')
 try{const img=await win.webContents.capturePage();if(!img.isEmpty())fs.writeFileSync(path.join(home,'mobile.png'),img.toPNG())}catch{}
 console.log('ALL ACTUAL DISPATCHER UI CHECKS PASSED',home);finish(0)
}).catch(e=>finish(1,e))
setTimeout(()=>finish(2,Error('fixture timeout')),35000).unref()
