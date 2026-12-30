'use strict'
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-game-studio-ui-'))
app.setPath('userData',home)
app.commandLine.appendSwitch('disable-background-networking')
const source=fs.readFileSync(path.resolve(__dirname,'../renderer/game-studio.mjs'),'utf8').replaceAll('export function','function')
const css=fs.readFileSync(path.resolve(__dirname,'../renderer/game-studio.css'),'utf8')
const fixture=path.join(home,'fixture.html'),root=path.join(home,'project');fs.mkdirSync(root)
const {state}=require('../main/game-studio')
const skillsView={effectiveIds:['game-loop'],skills:[{id:'game-loop',title:'Game loop',mode:'game'},{id:'game-assets',title:'Game assets',mode:'game'}]}
const unknown=state({root,skillsView});fs.writeFileSync(path.join(root,'project.godot'),'[application]\n')
const detected=state({root,skillsView})
fs.writeFileSync(fixture,'<meta charset=utf-8><style>body{margin:10px;font:14px system-ui;--base:#171b20;--card:#252a30;--line:#555;--ink:#fff;--muted:#aaa;--accent:#48dec4;background:var(--base);color:var(--ink)}*{box-sizing:border-box}[hidden]{display:none!important}button{font:inherit;color:inherit;background:var(--card);cursor:pointer}'+css+'</style><div id="host"></div>')
let win
const delay=ms=>new Promise(r=>setTimeout(r,ms))
app.whenReady().then(async()=>{
 win=new BrowserWindow({show:false,width:690,height:780,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
 win.webContents.setBackgroundThrottling(false)
 await win.loadFile(fixture)
 await win.webContents.executeJavaScript(source+'\n'+`
 let data=${JSON.stringify(unknown)},scope={root:'demo',profileId:'a',chatId:'1'},allowed=true,records=[],plans=[],waiter=null
 const studio=mountGameStudio({host:document.getElementById('host'),call:async(op,args)=>{records.push([op,args]);if(waiter)await waiter;return structuredClone(data)},notify:t=>records.push(['notice',t]),allowed:()=>allowed,context:()=>scope,onUsePlan:t=>plans.push(t)})
 window.fixture={studio,records,plans,scope:()=>{scope={...scope,profileId:'b'}},detect:()=>{data=${JSON.stringify(detected)}},allow:v=>{allowed=v},goal:v=>{const x=document.querySelector('.gs-goal textarea');x.value=v;x.dispatchEvent(new Event('input',{bubbles:true}))},byText:t=>Array.from(document.querySelectorAll('button')).find(b=>b.textContent===t),delay:()=>{let resolve;waiter=new Promise(r=>resolve=r);window.fixture.release=()=>{waiter=null;resolve()}}}
 studio.select(true);void 0`)
 const q=s=>win.webContents.executeJavaScript(s),check=(v,label)=>{assert(v,label);console.log('PASS '+label)}
 const until=async(s,label)=>{for(let i=0;i<50;i++){if(await q(s))return;await delay(35)}throw Error('timeout '+label)}
 await until('document.querySelector(".gs-status").textContent==="Выберите движок"','unknown')
 check(await q('!document.querySelector(".gs-engine[data-engine=godot]").disabled&&!document.querySelector(".gs-engine[data-engine=unreal]").disabled&&document.querySelector(".gs-engine[data-engine=unity]").disabled'),'explicit Godot/Unreal, Unity gated')
 await q('document.querySelector(".gs-engine[data-engine=unreal]").click();fixture.goal("A playable original prototype")')
 check(await q('document.querySelector(".gs-tool").textContent.includes("Каталог")&&document.querySelector(".gs-skill").textContent.includes("Активен")'),'catalog only, actual skill state')
 await q('fixture.byText("Сформировать план").click()')
 check(await q('!document.querySelector(".gs-plan").hidden&&document.querySelector(".gs-plan").value.includes("Unreal Engine")&&fixture.plans.length===0'),'plan generated only, not submitted')
 await q('fixture.byText("Вставить в поле запроса").click()')
 check(await q('fixture.plans.length===1&&fixture.plans[0].includes("A playable original prototype")'),'explicit insert callback exact text')
 await q('fixture.scope();fixture.byText("Вставить в поле запроса").click();fixture.studio.select(true)')
 await delay(120)
 check(await q('fixture.plans.length===1&&document.querySelector(".gs-goal textarea").value===""'),'scope change cannot insert prior draft')
 await q('fixture.detect();fixture.studio.refresh()')
 await until('document.querySelector(".gs-status").textContent==="Определён: Godot"','detected')
 check(await q('document.querySelector(".gs-engine[data-engine=godot]").getAttribute("aria-pressed")==="true"&&document.querySelector(".gs-engine[data-engine=unreal]").disabled'),'detected engine locked, no migration')
 try{const img=await win.webContents.capturePage();if(!img.isEmpty())fs.writeFileSync(path.join(home,'desktop.png'),img.toPNG())}catch{}
 win.setContentSize(360,680);await delay(150)
 check(await q('document.documentElement.scrollWidth<=innerWidth'),'360px no overflow')
 try{const img=await win.webContents.capturePage();if(!img.isEmpty())fs.writeFileSync(path.join(home,'mobile.png'),img.toPNG())}catch{}
 await q('fixture.allow(false);fixture.studio.select(false)')
 check(await q('document.getElementById("host").hidden&&fixture.records.every(x=>x[0]==="game-studio:state")'),'game scope only, no execution API')
 console.log('ALL GAME STUDIO UI CHECKS PASSED',home);process.exit(0)
}).catch(e=>{console.error(e.stack||e);process.exit(1)})
setTimeout(()=>{console.error('timeout');process.exit(2)},22000).unref()
