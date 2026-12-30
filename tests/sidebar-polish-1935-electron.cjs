'use strict'
// 1.9.3.5 actual Chromium layout regression using production CSS + rail.mjs only.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-sidebar-1935-'))
app.setPath('userData',home)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8')
const source=read('renderer/rail.mjs').replace('export function mountRail','function mountRail')
const css=['renderer/work.css','renderer/finish.css','renderer/project-memory.css','renderer/mode-visual.css','chatik-assets/avatar.css','renderer/activity-status.css','renderer/polish-193.css'].map(read).join('\n')
const fixture=path.join(home,'fixture.html')
const base='<style>html,body{margin:0;min-height:100%;font:13px system-ui;--ink:#eef3f6;--muted:#a9b5b7;--base:#171b20;--card:#252a30;--line:#555;--tint:#233f41;--soft:#263237;--green:#73d8a8;--accent:#65d5c7;background:var(--base);color:var(--ink)}*{box-sizing:border-box}button{font:inherit;color:inherit;display:inline-flex;align-items:center;min-height:30px;border:0;background:transparent}#rail{width:242px;min-width:242px;max-width:242px;position:relative;}[hidden]{display:none!important}.layout{display:flex;min-height:700px}#messages{flex:1;min-width:0;padding:20px;max-width:720px}.fixture-dock{display:none}</style>'
const rows=['Нейроофис Центр','Lottie Studio','Медиа Control Center / производство','Очень длинный проект с названием которое должно переноситься а не превращаться в многоточие']
const body='<div class="layout"><aside id="rail"><button id="collapse">Collapse</button><div class="projectCard"><button id="selectProject"><svg width="16" height="16"></svg><span id="activeProject">Нейроофис</span></button><div class="environment"><span></span><button id="localStatus">На этом ПК</button><button id="projectMore">…</button></div><div id="projectActivityPanel" class="project-activity-panel">2 задачи в работе</div></div><div id="projectList" class="railMenu" popover><small>Проекты</small><div id="projects">'+rows.map((n,i)=>'<div class="pm-project-row"><button title="C:/Fixture/'+n+'"><svg width="16" height="16"><path d="M1 1h14v14H1z"/></svg><span>'+n+'</span></button><button title="Настройки проекта">…</button></div>').join('')+'<button>Управление проектами</button></div><button id="project">Открыть папку</button></div><div id="projectMenu" class="railMenu" popover><button>Проект</button></div><button id="toolsButton">Инструменты</button><div id="toolsMenu" class="railMenu" popover><button id="downloadCenterOpen"><svg width="16" height="16"></svg> Центр загрузок</button></div><div id="modeSlot"></div><div class="nd-work-modes"><select id="ndWorkMode"><option value="code">Разработка</option></select><button class="nd-library-btn">Скиллы</button></div><div id="sessions"></div><div id="sideTree" hidden></div></aside><div id="messages"><article class="assistant"><strong class="speaker mode-speaker"><span class="chatikActor" data-state="think"><span><svg width="100%" height="100%"><rect x="10" y="10" width="60" height="60"/></svg></span><span role="status">Думаю</span></span><svg width="16" height="16"></svg><span class="mode-agent-identity"><strong>Чатик</strong><span class="mode-agent-provider"> (Codex)</span></span><small class="accessTag">Правки</small><small class="turnMeta">1 мин</small></strong><details class="runTrail" open><summary>Ход работы</summary><p>Событие задачи</p></details></article></div><div class="fixture-dock">'+['treePanel','chatTab','fileTab','expand','recentDock','fileDock','files','hideTree','new','search','roomOpen'].map(id=>'<button id="'+id+'"></button>').join('')+'</div></div>'
fs.writeFileSync(fixture,'<meta charset=utf-8>'+base+'<style>'+css+'</style>'+body)
let win
app.whenReady().then(async()=>{
 win=new BrowserWindow({show:false,width:1280,height:800,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
 win.webContents.setBackgroundThrottling(false)
 await win.loadFile(fixture)
 await win.webContents.executeJavaScript(source+'\nconst $=id=>document.getElementById(id);mountRail({$,layout:document.querySelector(".layout"),icon:()=>document.createElement("span"),treeOpen:()=>{}});void 0')
 const q=s=>win.webContents.executeJavaScript(s),wait=ms=>new Promise(r=>setTimeout(r,ms)),check=(v,label)=>{assert(v,label);console.log('PASS '+label)}
 await q('document.getElementById("selectProject").click()');await wait(100)
 const metrics=()=>q('(()=>{const pop=document.getElementById("projectList"),rows=[...document.querySelectorAll(".pm-project-row")];return {w:pop.getBoundingClientRect().width,viewport:innerWidth,edge:pop.getBoundingClientRect().right,scroll:document.getElementById("projects").scrollWidth,client:document.getElementById("projects").clientWidth,rows:rows.map(r=>({name:r.firstElementChild.querySelector("span").textContent,span:r.firstElementChild.querySelector("span").getBoundingClientRect().width,button:r.firstElementChild.getBoundingClientRect().width,action:r.lastElementChild.getBoundingClientRect().width,icon:r.firstElementChild.querySelector("svg").getBoundingClientRect().width,scroll:r.scrollWidth,client:r.clientWidth,white:getComputedStyle(r.firstElementChild.querySelector("span")).whiteSpace,tooltip:r.firstElementChild.title}))}})()')
 let x=await metrics()
 check(x.w>=300&&x.edge<=x.viewport,'popover readable and viewport-clamped')
 check(x.rows.every(r=>r.span>175&&r.button>200&&Math.abs(r.action-30)<1&&Math.abs(r.icon-16)<1),'folder + full name gets width, ellipsis action fixed')
 check(x.rows.every(r=>r.white==='normal'&&r.tooltip.includes(r.name)&&r.scroll<=r.client+1)&&x.scroll<=x.client+1,'long names wrap, full path tooltip, no horizontal overflow')
 check(await q('document.getElementById("projectActivityPanel").textContent.includes("2")&&document.getElementById("localStatus").textContent==="На этом ПК"'),'activity panel retains environment control')
 await q('document.getElementById("projectList").hidePopover()')
 const alignment=()=>q('(()=>{const s=document.querySelector(".speaker"),a=s.querySelector(".chatikActor>span:first-child").getBoundingClientRect(),n=s.querySelector(".mode-agent-identity").getBoundingClientRect(),l=s.querySelector(".chatikActor>span:last-child").getBoundingClientRect(),r=document.querySelector(".runTrail").getBoundingClientRect();return{a:a.height,delta:Math.abs((a.top+a.bottom)/2-(n.top+l.bottom)/2),below:r.top>=s.getBoundingClientRect().bottom-.5,box:s.querySelector(".chatikActor").getBoundingClientRect().height,subgrid:CSS.supports("grid-template-rows","subgrid")}})()')
 await wait(500);let y=await alignment();console.log('wide metrics',JSON.stringify(y))
 check(y.subgrid&&Math.abs(y.a-92)<1&&y.box>=92&&y.delta<5&&y.below,'92px real actor box, identity+status centered, run trail below')
 win.setContentSize(380,780);await wait(100)
 await q('document.getElementById("selectProject").click()');await wait(100);x=await metrics()
 check(x.edge<=x.viewport&&x.scroll<=x.client+1&&x.rows.every(r=>r.scroll<=r.client+1&&r.span>100),'narrow project list no horizontal overflow')
 await q('document.getElementById("projectList").hidePopover()');win.setContentSize(700,780);await wait(500);y=await alignment();console.log('narrow metrics',JSON.stringify(y))
 check(Math.abs(y.a-72)<1&&y.box>=72&&y.delta<5&&y.below,'72px narrow actor center, trail below')
 console.log('ALL SIDEBAR POLISH CHECKS PASSED',home);process.exit(0)
}).catch(e=>{console.error(e.stack||e);process.exit(1)})
setTimeout(()=>{console.error('timeout');process.exit(2)},22000).unref()
