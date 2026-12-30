'use strict'
// Visual-only Chromium regression for full-window catalog and inline onboarding.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const repo=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik-catalog-visual-1936-'));app.setPath('userData',home)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const read=name=>fs.readFileSync(path.join(repo,name),'utf8'),source=read('renderer/mode-catalog-ui.mjs').replaceAll('export function','function')
const css=['renderer/work.css','renderer/finish.css','renderer/chatik.css','renderer/polish-193.css','renderer/mode-catalog-ui.css'].map(read).join('\n')
const fixture=path.join(home,'fixture.html'),data=require('../main/mode-catalog.js').publicCatalog({neuroofficeEnabled:true})
const html=read('renderer/index.html'),banner=html.slice(html.indexOf('<section id="mainCodexBanner"'),html.indexOf('</section>',html.indexOf('<section id="mainCodexBanner"'))+10).replace(' hidden aria-label',' aria-label')
fs.writeFileSync(fixture,'<meta charset=utf-8><style>body{margin:0;--ink:#edf2f2;--muted:#a9b5b7;--base:#171b20;--card:#252a30;--line:#3a4248;--tint:#233f41;--soft:#263237;--green:#73d8a8;--accent:#65d5c7;background:var(--base);color:var(--ink);font:14px system-ui}*{box-sizing:border-box}#bannerHost{width:min(670px,calc(100% - 24px));margin:40px auto;container-type:inline-size}</style><style>'+css+'</style><body data-theme="dark"><button id="modeCatalogOpen">Каталог</button><main id="bannerHost">'+banner+'</main></body>')
let win,checks=[]
const wait=ms=>new Promise(r=>setTimeout(r,ms))
app.whenReady().then(async()=>{
 win=new BrowserWindow({show:false,width:1280,height:800,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});win.webContents.setBackgroundThrottling(false)
 win.webContents.on('console-message',(_e,...a)=>console.log('RENDERER',...a));await win.loadFile(fixture)
 await win.webContents.executeJavaScript(source+'\n'+`document.getElementById("mainCodexHint").textContent="Включите локальный режим для Codex в обычном интерфейсе. Изоляция WSL не обязательна, но прокси обязателен. Черновики не переносятся автоматически.";let calls=[];window.test={calls,ui:mountModeCatalog({button:document.getElementById('modeCatalogOpen'),getCatalog:()=>(${JSON.stringify(data)}),getCurrent:()=>'code',onSelect:id=>{calls.push(id);return true},profileId:()=>'fixture',allowed:()=>true})};test.ui.open();void 0`)
 const q=s=>win.webContents.executeJavaScript(s),check=(v,label)=>{assert(v,label);checks.push(label);console.log('PASS '+label)}
 const until=async(s)=>{for(let i=0;i<60;i++){if(await q(s))return;await wait(30)}throw Error('timeout '+s)}
 async function shot(n){try{const img=await win.webContents.capturePage();if(!img.isEmpty())fs.writeFileSync(path.join(home,n+'.png'),img.toPNG())}catch{}}
 await until('document.querySelectorAll(".mc-card").length===30');await wait(150)
 check(await q('document.querySelectorAll(".mc-card[data-kind=planned]").length===26&&document.querySelectorAll(".mc-card[data-kind=integrated]").length===4&&document.querySelectorAll(".mc-category").length===8'),'30 actual cards / 7 categories, planned status')
 check(await q('(()=>{const p=document.querySelector(".mc-page").getBoundingClientRect(),b=document.querySelector(".mc-body");return p.width===innerWidth&&p.height===innerHeight&&b.scrollWidth<=b.clientWidth+1})()'),'fullscreen and no horizontal content overflow')
 await shot('catalog-wide')
 for(const w of [760,390]){win.setContentSize(w,820);await wait(180);check(await q('(()=>{const b=document.querySelector(".mc-body"),cards=[...document.querySelectorAll(".mc-card")];return b.scrollWidth<=b.clientWidth+1&&cards.every(c=>c.getBoundingClientRect().right<=innerWidth+1)})()'),w+'px cards reflow');await shot('catalog-'+w)}
 await q('document.querySelector(".mc-card[data-kind=planned] .mc-card-select").click()')
 check(await q('!document.querySelector(".mc-detail").hidden&&test.calls.length===0&&document.querySelector(".mc-detail").textContent.includes("В разработке")'),'planned detail has no execution')
 await shot('catalog-planned')
 await q('test.ui.close()');win.setContentSize(768,760);await wait(180)
 const measure=()=>q('(()=>{const b=document.getElementById("mainCodexBanner"),a=document.getElementById("mainCodexAction"),r=document.getElementById("mainCodexRoom"),t=document.getElementById("mainCodexStatus"),h=document.getElementById("mainCodexHint");return{width:b.clientWidth,scroll:b.scrollWidth,height:b.clientHeight,primary:a.getBoundingClientRect().height,secondary:r.getBoundingClientRect().height,title:parseFloat(getComputedStyle(t).fontSize),hint:parseFloat(getComputedStyle(h).fontSize),roomVisible:r.getBoundingClientRect().width>0&&!r.disabled}})()')
 let m=await measure();console.log('banner wide',JSON.stringify(m));check(m.height>=105&&m.primary>=42&&m.secondary>=36&&m.title>=17&&m.hint>=13&&m.roomVisible&&m.scroll<=m.width+1,'larger readable protected banner and WSL action')
 await shot('banner-wide')
 win.setContentSize(390,760);await wait(180);m=await measure();console.log('banner narrow',JSON.stringify(m));check(m.primary>=42&&m.roomVisible&&m.scroll<=m.width+1,'narrow protected banner no overflow, explicit options')
 await shot('banner-narrow')
 console.log('ALL CATALOG VISUAL CHECKS PASSED',home);process.exit(0)
}).catch(e=>{console.error(e.stack||e);process.exit(1)})
setTimeout(()=>{console.error('timeout');process.exit(2)},25000).unref()
