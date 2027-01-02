'use strict'
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik21-task-status-'))
app.setPath('userData',home)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const bundle=require('esbuild').buildSync({stdin:{contents:"import {mountActivityStatus} from './renderer/activity-status.mjs';window.mountActivityStatus=mountActivityStatus",resolveDir:root,loader:'js'},bundle:true,write:false,outfile:'fixture.js',platform:'browser',format:'iife'}).outputFiles
const script=bundle.find(x=>x.path.endsWith('.js')).text,css=bundle.find(x=>x.path.endsWith('.css')).text+['workshops.css','shell28.css'].map(f=>fs.readFileSync(path.join(root,'renderer',f),'utf8')).join('\n')
const html='<!doctype html><meta charset=utf-8><style>body{margin:0;--accent:#27cbb9;--line:#40515b;--card:#17262e;--ink:#fafafa;--muted:#a9bdc7;font:14px sans-serif;background:#09151b;color:var(--ink)}#workbench{max-width:100%;padding:8px;box-sizing:border-box}#inputArea{container-type:inline-size}#composer,#deck{height:42px;width:100%;border:1px solid var(--line);box-sizing:border-box}'+css+'</style><main class=layout><div id=workbench><div id=inputArea><button id=quotaAlert hidden></button><div id=activity>В работе</div><form id=composer><textarea id=prompt></textarea></form><div id=deck>Проект · Правки · Один агент</div></div></div></main>'
let w,done=false,checks=[]
const check=(v,label)=>{assert(v,label);checks.push(label);console.log('PASS '+label)}
function finish(e){if(done)return;done=true;fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!e,checks,error:e?.message??null},null,2));if(e)console.error(e.stack);try{w?.destroy()}catch{};app.exit(e?1:0)}
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))
 w=new BrowserWindow({show:false,width:1000,height:500,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}})
 await w.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html))
 const q=s=>w.webContents.executeJavaScript(s)
 await q(script)
 await q("window.stamp=Date.UTC(2026,1,1,12);window.t={id:'a',provider:'codex',started:stamp-61500};window.summary={events:43,active:1,current:{type:'command'}};window.quota={checked:stamp,source:'provider-event',rows:[{label:'5 часов',item:{remaining:40},stale:false},{label:'7 дней',item:{remaining:9},stale:true}]};window.stops=0;window.details=0;window.c=mountActivityStatus({now:()=>stamp,getSummary:()=>summary,getQuota:()=>quota,onStop:()=>stops++,onDetails:()=>details++});c.sync(t,'tool')")
 check(await q("document.querySelector('.nd-task-clock').textContent==='1 мин 1 с'&&document.querySelector('.nd-task-events').textContent.includes('43 события')&&document.querySelector('.nd-task-operation').textContent==='Выполняет команду'"),'actual elapsed, real count and action')
 check(await q("document.querySelector('.nd-task-limits').textContent.includes('40%')&&document.querySelector('.nd-task-limits').textContent.includes('устарело')&&document.querySelector('.nd-task-quota-note').textContent.includes('не расход этой задачи')"),'account scope, stale and actual received percent')
 check(await q("document.querySelector('.nd-activity-strip').nextElementSibling.id==='composer'&&document.querySelector('#composer').nextElementSibling.id==='deck'&&Math.abs(document.querySelector('.nd-activity-strip').getBoundingClientRect().width-document.querySelector('#composer').getBoundingClientRect().width)<1"),'fullwidth above composer, controls below')
 check(await q("document.querySelector('.nd-task-extra').hidden&&document.querySelector('.nd-task-more').getAttribute('aria-expanded')==='false'&&document.querySelector('.nd-task-limits').parentElement===document.querySelector('.nd-activity-main')"),'compact task status and account limits in one visible row')
 check(await q("parseInt(getComputedStyle(document.querySelector('.nd-activity-strip')).paddingTop)===4&&document.querySelector('.nd-activity-strip').getBoundingClientRect().height<=45"),'final CSS cascade preserves thin strip')
 await q("document.querySelector('.nd-task-more').click()")
 check(await q("!document.querySelector('.nd-task-extra').hidden&&document.querySelector('.nd-task-more').getAttribute('aria-expanded')==='true'"),'details expand by explicit action')
 await q("document.querySelector('.nd-task-details').click();document.querySelector('.nd-task-stop').click();stamp+=1000;summary={events:44,active:1,current:{type:'web'}};c.refresh()")
 check(await q("details===1&&stops===1&&document.querySelector('.nd-task-clock').textContent==='1 мин 2 с'&&document.querySelector('.nd-task-operation').textContent.includes('интернете')"),'exact callbacks and event changes')
 for(const width of [390,760,1380]){w.setContentSize(width,500);await new Promise(r=>setTimeout(r,80));check(await q("document.querySelector('.nd-activity-strip').scrollWidth<=document.querySelector('.nd-activity-strip').clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1"),'no horizontal overflow '+width)}
 await q("quota={rows:[]};summary={events:0,active:0};c.sync({...t,provider:'claude'},'approval')")
 check(await q("document.querySelector('.nd-task-operation').textContent==='Ждёт подтверждения'&&document.querySelector('.nd-task-quota-note').textContent.includes('нет подтверждённых данных')"),'unsupported provider no guessed quota')
 await q("c.sync(null,'completed')")
 check(await q("document.querySelector('.nd-activity-strip').hidden"),'completion hides current strip')
 finish()
}).catch(finish)
setTimeout(()=>finish(Error('fixture timeout')),30000).unref()
