'use strict';
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const home=fs.mkdtempSync(path.join(app.getPath('temp'),'chatik20-command-synthetic-'));
app.setPath('userData',home);app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/^\uFEFF/,'');
const timeline=read('renderer/command-timeline.mjs').replaceAll('export function ','function ');
const dispatcher=read('renderer/command-dispatcher.mjs').replace(/^import .*?\r?\n/m,'').replace('export function mountDispatcher','function mountDispatcher');
const script='const {mountCommandTimeline}=(()=>{'+timeline+';return {mountCommandTimeline}})();\n'+dispatcher+'\n'+
function fixture(){
const now=Date.now(),records=[],rows=[],roster=[{id:'primary',name:'Локальный',current:true,running:true,live:{authorized:true,lastSeen:now,state:'working',quotas:[{label:'5 часов',remainingPercent:0,resetAt:now+3600000},{label:'7 дней',remainingPercent:42,resetAt:now+604800000}]}},{id:'peer',name:'Удалённый',running:true},{id:'foreign',name:'Без полномочий'}];
const targets=[{profileId:'primary',epoch:'e1',local:true,busy:true,projects:[{projectId:'p1',name:'Проект',chats:[{chatId:'c1',title:'Чат',access:'read',status:'working',turnId:'turn',canStart:false,canStop:true}]}]},{profileId:'peer',epoch:'e2',busy:false,projects:[{projectId:'p2',name:'Peer',chats:[{chatId:'c2',title:'Peer chat',access:'read',status:'idle',canStart:true}]}]}];
const api=async(op,a)=>{records.push([op,structuredClone(a)]);if(op.endsWith('control-targets'))return targets;if(op.endsWith('control-config'))return {enabled:true,available:true,senders:[]};if(op.endsWith('schedule-list'))return {rows,profileId:'primary',available:true};if(op.endsWith('schedule-create')){let row={...a,id:'schedule-1',revision:'rev1',profileId:'primary',projectName:'Проект',chatTitle:'Чат',promptPreview:a.prompt,status:'planned',resetAt:now+3600000,eligibleAt:now+3600000+(a.offsetMinutes||0)*60000,editable:true};rows.push(row);return {ok:true,row}}if(op.endsWith('schedule-edit')){rows[0]={...rows[0],...a,revision:'rev2',eligibleAt:a.dueAt||rows[0].eligibleAt};return {ok:true,row:rows[0]}}if(op.endsWith('schedule-cancel')){rows[0]={...rows[0],status:'cancelled',editable:false};return {ok:true,row:rows[0]}}throw Error(op)};
const ctl=mountDispatcher({host:document.querySelector('#host'),call:api,notify:()=>{},allowed:()=>true,profileId:()=> 'primary',profiles:async()=>roster,openChat:()=>{},scheduleContext:()=>({model:'mock',effort:'high'})});
window.fixture={records,rows,ctl,change(label,value){let el=[...document.querySelectorAll('select')].find(x=>x.getAttribute('aria-label')===label);el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}))},prompt(v){let el=document.querySelector('.ccd-prompt');el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}))},click(v){const el=[...document.querySelectorAll('button')].find(x=>x.textContent===v&&!x.hidden&&!x.disabled);if(!el)throw Error('button unavailable '+v);el.click()}};
ctl.activate();
}.toString().replace(/^function fixture\(\)\{/,'').replace(/\}$/,'')
const file=path.join(home,'fixture.html');fs.writeFileSync(file,'<!doctype html><meta charset=utf-8><style>body{margin:12px;background:#121518;color:#eee;font:14px system-ui;--base:#171b20;--card:#20252c;--soft:#29313a;--tint:#183d3b;--accent:#44d9c6;--ink:#f1f5f7;--muted:#a0a9b5;--line:#37414b}*{box-sizing:border-box}[hidden]{display:none!important}'+read('renderer/command-dispatcher.css')+read('renderer/command-timeline.css')+'</style><main id="host"></main>');
let checks=[],finished=false;function end(code,error){if(finished)return;finished=true;fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.stack},null,2));if(error)console.error(error);console.log(home);app.exit(code)}
app.whenReady().then(async()=>{
const w=new BrowserWindow({show:false,width:1280,height:850,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true}});
w.webContents.on('console-message',(_event,_level,message)=>console.log('RENDERER',message));new Function(script);await w.loadFile(file);await w.webContents.executeJavaScript('try{'+script+'}catch(e){console.error(e.stack);throw e}');const q=s=>w.webContents.executeJavaScript(s);const wait=ms=>new Promise(r=>setTimeout(r,ms)),until=async s=>{for(let i=0;i<80;i++){if(await q(s))return;await wait(50)}throw Error('Timeout '+s)};
const ok=async(s,label)=>{assert(await q(s),label);checks.push(label);console.log('PASS '+label)};
await until('document.querySelectorAll(".ccd-profile-card").length===3');
await q('fixture.change("Профиль","primary");fixture.change("Проект","p1");fixture.change("Чат","c1");fixture.change("Действие","start");fixture.change("Запуск","quota");fixture.prompt("Синтетическое поручение")');
await ok('!Array.from(document.querySelectorAll("button")).find(x=>x.textContent==="Подтвердить планирование").disabled','busy local can prepare scheduled job');
await q('document.querySelector(".ccd-fields input[type=number]").value="5";fixture.click("Подтвердить планирование")');
await until('fixture.records.some(x=>x[0]==="command-center:schedule-create")');
await ok('fixture.records.filter(x=>x[0]==="command-center:schedule-create").length===1&&!fixture.records.some(x=>x[0]==="command-center:control-submit")&&fixture.rows[0].offsetMinutes===5','exact local schedule no direct send');
await until('document.querySelector(".ct-row[data-status=planned]")');
await q('fixture.click("Перенести")');await ok('!document.querySelector(".ct-editor").hidden','edit opens modal form');await q('fixture.click("Подтвердить перенос")');await until('fixture.records.some(x=>x[0]==="command-center:schedule-edit")');
await q('fixture.click("Отменить")');await until('fixture.records.some(x=>x[0]==="command-center:schedule-cancel")');
await ok('fixture.records.find(x=>x[0]==="command-center:schedule-cancel")[1].revision==="rev2"','cancel exact new revision');
await q('fixture.change("Профиль","peer");fixture.change("Проект","p2");fixture.change("Чат","c2");fixture.change("Действие","start")');
await ok('Array.from(document.querySelectorAll("select")).find(x=>x.getAttribute("aria-label")==="Запуск").parentNode.parentNode.hidden===true','peer not schedulable');
await ok('document.documentElement.scrollWidth<=innerWidth','1280px no overflow');let im=await w.webContents.capturePage();if(!im.isEmpty())fs.writeFileSync(path.join(home,'desktop.png'),im.toPNG());
w.setContentSize(390,844);await wait(150);await ok('document.documentElement.scrollWidth<=innerWidth','390px no overflow');im=await w.webContents.capturePage();if(!im.isEmpty())fs.writeFileSync(path.join(home,'mobile.png'),im.toPNG());
w.destroy();end(0);
}).catch(e=>end(1,e));setTimeout(()=>end(2,Error('timeout')),35000).unref();

