'use strict'
// Actual Chromium focus geometry, exact updated scoped CSS and existing global CSS.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik22-catalog-focus-'))
app.setPath('userData',home);app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const global=fs.readFileSync(path.join(root,'renderer','app.css'),'utf8'),css=fs.readFileSync(path.join(root,'renderer','mode-catalog-ui.css'),'utf8')
const file=path.join(home,'fixture.html');fs.writeFileSync(file,'<!doctype html><meta charset="utf-8"><style>'+global+'\n'+css+'\nbody{margin:0;--accent:#58f3cd;--base:#132228;--card:#1b3039;--side:#102329;--ink:#eefffa;--line:#386962;--tint:#1d4744;--muted:#9bb5b7;background:var(--base);color:var(--ink)}#modeCatalogPage{position:fixed;inset:0;max-width:100vw;width:100vw;height:100vh;max-height:100vh;box-sizing:border-box}</style><dialog id="modeCatalogPage" class="mc-page"><header class="mc-head"><div class="mc-heading"><h2>Рабочие пространства</h2></div></header><section class="mc-toolbar"><label class="mc-search"><span>⌕</span><input type="search" aria-label="Поиск рабочего пространства" placeholder="Найти рабочее пространство"></label><button class="mc-filter" type="button">Все</button></section></dialog><script>document.getElementById("modeCatalogPage").showModal()</script>')
let win,done=false,checks=[];const wait=ms=>new Promise(r=>setTimeout(r,ms))
function finish(code,error){if(done)return;done=true;fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.stack},null,2));if(error)console.error(error);console.log(home);app.exit(code)}
const ok=(v,label)=>{assert(v,label);checks.push(label);console.log('PASS '+label)}
app.whenReady().then(async()=>{
 win=new BrowserWindow({show:false,width:1280,height:800,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});win.webContents.setBackgroundThrottling(false)
 await win.loadFile(file)
 const q=s=>win.webContents.executeJavaScript(s),state=()=>q("(()=>{const w=document.querySelector('.mc-search'),i=w.querySelector('input'),p=getComputedStyle(w),c=getComputedStyle(i),r=w.getBoundingClientRect();return {outer:p.outlineStyle,width:p.outlineWidth,color:p.outlineColor,shadow:p.boxShadow,border:p.borderTopColor,inner:c.outlineStyle,innerShadow:c.boxShadow,innerBorder:c.borderTopWidth,fit:r.right+4<=innerWidth,focused:document.activeElement===i}})()")
 await q("document.querySelector('.mc-filter').focus()");win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab',modifiers:['shift']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab',modifiers:['shift']});await wait(150)
 let s=await state();ok(s.focused&&s.outer==='solid'&&s.width==='2px'&&s.shadow==='none'&&s.inner==='none'&&s.innerShadow==='none'&&s.innerBorder==='0px'&&s.fit,'actual keyboard single focus ring wide')
 let im=await win.webContents.capturePage();if(!im.isEmpty())fs.writeFileSync(path.join(home,'wide.png'),im.toPNG())
 win.setContentSize(360,740);await wait(220);s=await state();ok(s.focused&&s.outer==='solid'&&s.width==='2px'&&s.inner==='none'&&s.fit,'actual focused search 360px no clipping')
 im=await win.webContents.capturePage();if(!im.isEmpty())fs.writeFileSync(path.join(home,'narrow.png'),im.toPNG())
 finish(0)
}).catch(e=>finish(1,e));setTimeout(()=>finish(2,Error('timeout')),25000).unref()
