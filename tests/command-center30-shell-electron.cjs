'use strict';
// Renderer navigation and responsive geometry; synthetic IPC only. No account,
// provider connection, user profile, native execution or real scheduler mutation.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(app.getPath('temp'),'chatik30-center-synthetic-'));
app.setPath('userData',home);app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/^\uFEFF/,'');
const moduleSource=f=>read(f).replace(/^import .*?\r?\n/gm,'').replace(/\bexport function /g,'function ');
const bundle=(f,names)=>'(()=>{'+moduleSource(f)+';return {'+names+'}})()';
const script=[
 'const leaseErrors=(()=>{'+read('main/lease-errors.js').replace('module.exports=','return ')+'})()',
 'const {mountCommandTimeline}='+bundle('renderer/command-timeline.mjs','mountCommandTimeline'),
 'const {mountDispatcher}='+bundle('renderer/command-dispatcher.mjs','mountDispatcher'),
 'const {renderOrchestratorOverview}='+bundle('renderer/orchestrator-overview.mjs','renderOrchestratorOverview'),
 'const {mountNotificationCenter}='+bundle('renderer/notification-center.mjs','mountNotificationCenter'),
 // No Lottie/package dependency in this shell fixture. Static mascot behavior
 // is covered by the dedicated profile tests and remains unchanged here.
 'const normalizeIdentity=()=>null,mascotMark=()=>null',
 'const {mountCommandCenter}='+bundle('renderer/command-center.mjs','mountCommandCenter')
].join(';\n')+';\n'+function fixture(){
 const now=Date.now(),calls=[],openedChats=[];
 const roster=[{id:'primary',name:'Основной профиль',current:true,running:true,status:'active',live:{authorized:true,lastSeen:now,state:'working',provider:'Codex',model:'Astra',quotas:[{label:'5 часов',remainingPercent:38,resetAt:now+3600000},{label:'7 дней',remainingPercent:76,resetAt:now+604800000}],tasksKnown:true,activeTasks:[]}},{id:'peer',name:'Профиль дизайна',running:true,status:'active'},{id:'closed',name:'Медиа-профиль',running:false,status:'active'}];
 const targets=[{profileId:'primary',epoch:'e1',asOf:now,local:true,busy:false,projects:[{projectId:'p1',name:'Синтетический проект',chats:[{chatId:'c1',title:'Чат 1',access:'read',status:'idle',canStart:true}]}]}];
 const rows=[{projectId:'p1',projectName:'Синтетический проект',chatId:'c1',chatName:'Проверить структуру отчёта',provider:'codex',label:'Astra',status:'completed',outcome:'completed',active:false,startedAt:now-300000,endedAt:now-1000,updatedAt:now-1000,durationMs:299000,tokens:{input:120,output:280},canOpen:true}];
 const schedules=[{profileId:'primary',id:'s1',revision:'r1',editable:true,status:'planned',trigger:'timer',eligibleAt:now+7200000,dueAt:now+7200000,projectName:'Проект 1',chatTitle:'Чат 1',promptPreview:'Синтетическое запланированное задание'}];
 const overview={version:1,available:true,profileId:'primary',observedAt:now,local:{name:roster[0].name,activity:{state:'observed',count:0,rows:[]},pool:{version:1,profileId:'primary',total:1,sources:{},rows:[{source:'planner',label:'Проверка документов',status:'active-unverified',updatedAt:now}]},quota:{state:'observed',checkedAt:now,windows:[{durationMins:300,remainingPercent:38,resetAt:now+3600000}]}},peers:[]};
 const api=async(op,a)=>{calls.push([op,a]);switch(op){
  case 'command-center:control-targets':return targets;
  case 'command-center:control-config':return {enabled:true,available:true,configurable:true,senders:[]};
  case 'command-center:readiness':return {version:1,state:'local-channel-ready',observedAt:now};
  case 'command-center:schedule-list':return {rows:schedules,profileId:'primary',available:true};
  case 'command-center:snapshot':return {healthy:true,now:Date.now(),rows,sharing:false,sharingAvailable:true,localSummary:{coverage:'observed'},other:[],overview};
  case 'notifications:list':return {healthy:true,sharingAvailable:true,sharing:false,localUnread:1,allUnread:1,proxyMinutes:20,events:[{eventId:'ev1',profileId:'primary',type:'task-completed',severity:'info',local:true,read:false,at:now,source:'agent',projectId:'p1',chatId:'c1'}]};
  case 'command-center:quota-config':return {available:true,canShare:true,revision:'r1',profiles:[]};
  default:throw Error(op)
 }};
 const ctl=mountCommandCenter({button:document.querySelector('#open'),notificationButton:document.querySelector('#notify'),call:api,profileId:()=> 'primary',openChat:async ref=>{openedChats.push(ref);return true},notify:()=>{},allowed:()=>true,profiles:async()=>roster,openProfile:async()=>true,scheduleContext:()=>({model:'Astra',effort:'high'})});
 window.fixture={calls,openedChats,ctl,jump(title){const b=[...document.querySelectorAll('.cc-jump button')].find(x=>x.textContent===title);if(!b||b.hidden||b.disabled)throw Error('Missing shortcut '+title);b.click()}};
}.toString().replace(/^function fixture\(\)\s*\{/,'').replace(/\}$/,'');
const css=['command-center.css','command-dispatcher.css','command-timeline.css','notification-center.css','panels28.css'].map(f=>read('renderer/'+f)).join('\n');
const file=path.join(home,'fixture.html');
fs.writeFileSync(file,'<!doctype html><html lang="ru"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><style>body{margin:0;min-height:100vh;background:var(--base);color:var(--ink);font:13px system-ui;--base:#1b1c1f;--side:#151619;--card:#25262a;--soft:#303136;--line:#393b41;--ink:#f3f3f5;--muted:#b1b3bc;--accent:#81dec3;--tint:#233e39}body.light{--base:#faf9f7;--side:#f1efeb;--card:#fff;--soft:#e9e6e2;--line:#dad7d3;--ink:#242528;--muted:#615f5c;--accent:#006e5b;--tint:#d7efe6}[hidden]{display:none!important}*{box-sizing:border-box}'+css+'</style><body><button id=open>Командный центр</button><button id=notify>Уведомления</button>');
let checks=[];function end(code,error){if(error)console.error(error);fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.stack},null,2));console.log(home);app.exit(code)}
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1280,height:850,minWidth:360,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true}});
 const q=s=>w.webContents.executeJavaScript(s),wait=ms=>new Promise(r=>setTimeout(r,ms)),until=async s=>{for(let i=0;i<80;i++){if(await q('Boolean('+s+')'))return;await wait(50)}throw Error('Timeout '+s)};
 const ok=async(s,label)=>{assert(await q(s),label);checks.push(label);console.log('PASS '+label)};
 await w.loadFile(file);new Function(script);await q(script+';void 0');
 for(const width of [1280,920,390,360])for(const theme of ['dark','light']){
  w.setContentSize(width,820);await wait(100);
  await q('document.body.classList.toggle("light",'+(theme==='light')+');document.querySelector("#open").click()');
  await until('document.querySelector(".cc-cards section")&&document.querySelector(".ccd-profile-card")');
  await ok('document.querySelectorAll(".cc-jump button").length===7',width+' '+theme+' all seven shortcuts');
  for(const [title,selector] of [['Назначить','.ccd-detail'],['Расписание','.ct-host'],['Очередь','.ccd-queue'],['Пул задач','.co-host'],['Уведомления','.nc-host'],['Статистика','.ccd-legacy-heading']]){
   await q('fixture.jump('+JSON.stringify(title)+')');
   await ok('document.activeElement.matches('+JSON.stringify(selector)+')',width+' '+theme+' '+title+' focus');
   await ok('[...document.querySelectorAll(".command-center-dialog,.ccd-host,.ccd,.ccd-body,.ccd-detail,.ccd-profile-grid,.ccd-queue,.ct-host,.cc-statistics,.cc-filters,.cc-cards,.cc-list,.co-host,.nc-host")].every(n=>!n.clientWidth||n.scrollWidth<=n.clientWidth+2)',width+' '+theme+' '+title+' no horizontal overflow');
  }
  await q('fixture.jump("Профили")');await ok('document.querySelector(".command-center-dialog").scrollTop<=3',width+' '+theme+' top shortcut');
  let shot=await w.webContents.capturePage();if(!shot.isEmpty())fs.writeFileSync(path.join(home,width+'-'+theme+'.png'),shot.toPNG());
  for(const type of ['keyDown','keyUp'])w.webContents.sendInputEvent({type,keyCode:'Escape'});
  await until('!document.querySelector(".command-center-dialog").open');
  await q('document.querySelector("#notify").click()');await until('document.querySelector(".nc-row")');
  await ok('document.activeElement.matches(".nc-host")',width+' '+theme+' notification button focuses inbox');
  await q('document.querySelector(".cc-close").click()');await until('!document.querySelector(".command-center-dialog").open');
 }
 await ok('!fixture.calls.some(([op])=>op.includes("submit")||op.includes("configure"))','navigation sends no commands or changes permissions');
 w.destroy();end(0);
}).catch(e=>end(1,e));setTimeout(()=>end(2,Error('timeout')),60000).unref();
