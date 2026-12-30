'use strict'
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const home=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-settings-20-')),repo=path.resolve(__dirname,'..')
app.setPath('userData',home);app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1280,height:800,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}});w.webContents.on('paint',()=>{})
 const source=`import '../renderer/work.css';import '../renderer/finish.css';import '../renderer/chatik.css';import '../renderer/mode-visual.css';import '../renderer/settings-polish.css';import {mountSettingsPalettes} from '../renderer/settings-palettes.mjs';import {syncPlanBrand,syncPlanSettings} from '../renderer/plan-brand.mjs';import catalog from '../main/theme-palettes.js';
 window.profile='a';window.prefs={a:{theme:'dark',themeVariant:'default'},b:{theme:'dark',themeVariant:'graphite'}};window.calls=0;window.catalog=catalog;const dialog=document.querySelector('#settings'),select=document.querySelector('#settingsThemeChoice');const apply=()=>{const v=catalog.normalizeThemePreference(prefs[profile].theme,prefs[profile].themeVariant);document.body.dataset.theme=v.theme;document.body.dataset.themeVariant=v.themeVariant};window.apply=apply;window.setPlan=plan=>{syncPlanBrand(document.querySelector('.brand-title'),plan);syncPlanSettings(dialog,plan,{modelLabel:'Chatik Model',modelCaption:'1 credit'})};
 window.mount=mountSettingsPalettes({dialog,select,getTheme:()=>prefs[profile],onSelect:async id=>{calls++;prefs[profile]=catalog.themePreference(id);apply()}});document.querySelectorAll('[data-settings-page]').forEach(n=>n.hidden=n.dataset.settingsPage!=='appearance');document.querySelectorAll('[data-settings-tab]').forEach(n=>n.setAttribute('aria-selected',String(n.dataset.settingsTab==='appearance')));apply();dialog.showModal();window.ready=true;`
 const bundle=require('esbuild').buildSync({stdin:{resolveDir:__dirname,contents:source},write:false,bundle:true,outfile:'view.js',loader:{'.woff2':'dataurl','.woff':'dataurl','.svg':'dataurl','.png':'dataurl'},logLevel:'silent'})
 for(const x of bundle.outputFiles)fs.writeFileSync(path.join(home,path.basename(x.path)),x.contents)
 const index=fs.readFileSync(path.join(repo,'renderer','index.html'),'utf8'),start=index.indexOf('<dialog id="settings">'),end=index.indexOf('</dialog>',start)+9;assert(start>=0&&end>start)
 fs.writeFileSync(path.join(home,'fixture.html'),`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="view.css"><body data-theme="dark"><div class="layout"><aside id="rail"><div class="brand"><span class="mark"></span><span class="brand-title"></span><button>×</button></div></aside></div>${index.slice(start,end)}<script src="view.js"></script>`)
 await w.loadFile(path.join(home,'fixture.html'));const js=s=>w.webContents.executeJavaScript(s,true);for(let i=0;i<30&&!await js('window.ready===true');i++)await delay(60);assert(await js('window.ready===true'))
 const pick=async id=>{await js(`document.querySelector('[data-palette="${id}"]').click()`);await delay(60)}
 const geom=()=>js(`(()=>{const d=document.querySelector('#settings').getBoundingClientRect(),h=document.querySelector('.settings-heading').getBoundingClientRect(),t=document.querySelector('.settings-heading h2').getBoundingClientRect(),x=document.querySelector('#closeSettings').getBoundingClientRect(),c=document.querySelector('.settings-content');return {window:innerWidth,dialog:d.width,headerLeft:t.left-h.left,headerRight:h.right-x.right,overflow:c.scrollWidth-c.clientWidth,icons:document.querySelectorAll('.settings-tab-icon svg').length,cards:document.querySelectorAll('.settings-palette-card').length}})()`)
 await js("setPlan('light')");assert.equal(await js("document.querySelector('.brand-title').textContent"),'Чатик GPT Лайт');assert.equal(await js("document.querySelector('.brand-title').title"),'Чатик GPT Лайт');assert.equal(await js("document.querySelector('#settings').dataset.plan"),'light')
 await js("setPlan('pro')");assert.equal(await js("document.querySelector('.brand-title').textContent"),'Чатик GPT');assert.equal(await js("document.querySelector('#settings').dataset.plan"),'pro')
 await js("setPlan('light');setPlan('pro')");assert.equal(await js("document.querySelector('.brand-title').getAttribute('aria-label')"),'Чатик GPT')
 let g=await geom();assert.equal(g.cards,13);assert.equal(g.icons,6);assert(g.headerLeft>=17&&g.headerRight>=17&&g.overflow<=1)
 const rgb=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16))
 for(const p of require('../main/theme-palettes').palettes){
  await pick(p.id);assert.equal(await js(`document.querySelector('[data-palette="${p.id}"]').getAttribute('aria-checked')`),'true')
  const base=await js("getComputedStyle(document.querySelector('.layout')).getPropertyValue('--base').trim()")
  assert.equal(base.toLowerCase(),p.base.toLowerCase(),'real applied palette '+p.id)
  assert.equal(await js('catalog.themeChoice(prefs.a.theme,prefs.a.themeVariant)'),p.id)
 }
 assert.equal(await js("catalog.themeChoice(prefs.b.theme,prefs.b.themeVariant)"),'graphite','other profile not changed')
 await js("profile='b';apply();mount.sync()");assert.equal(await js("document.querySelector('[data-palette=graphite]').getAttribute('aria-checked')"),'true')
 await js("document.querySelector('[data-palette=graphite]').focus();document.querySelector('[data-palette=graphite]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");await delay(100);assert.equal(await js("catalog.themeChoice(prefs.b.theme,prefs.b.themeVariant)"),'aubergine')
 await js("profile='a';apply();mount.sync();document.querySelector('.settings-content').scrollTop=0");await pick('dark');await delay(400)
 const neutral=await js("({bg:getComputedStyle(document.querySelector('[data-palette=dark]')).backgroundColor,card:getComputedStyle(document.querySelector('#settings')).getPropertyValue('--card').trim(),close:!!document.querySelector('#closeSettings svg'),footer:(()=>{const m=document.querySelector('.settings-corner-mascot').getBoundingClientRect(),c=document.querySelector('.settings-grid').getBoundingClientRect();return m.top>=c.bottom-.5&&m.width>0})()})")
 console.log('NEUTRAL',JSON.stringify(neutral));assert.equal(neutral.bg,'rgb('+rgb(neutral.card).join(', ')+')','actual neutral palette card');assert(neutral.close&&neutral.footer,'actual close glyph and nonoverlap mascot footer')
 await w.webContents.capturePage();await delay(100);fs.writeFileSync(path.join(home,'wide.png'),(await w.webContents.capturePage()).toPNG())
 w.setContentSize(390,640);await delay(220);g=await geom();assert(g.dialog<390&&g.headerLeft>=12&&g.headerRight>=12&&g.overflow<=1);assert.equal(await js("getComputedStyle(document.querySelector('.settings-corner-mascot')).display"),'none')
 await pick('ice');await js("document.querySelector('.settings-content').scrollTop=0");await delay(100)
 await w.webContents.capturePage();await delay(100);fs.writeFileSync(path.join(home,'narrow.png'),(await w.webContents.capturePage()).toPNG())
 console.log(JSON.stringify({pass:true,allPalettes:13,navIcons:6,scope:true,narrow:g,evidence:home}));w.destroy();app.exit(0)
}).catch(e=>{console.error(e.stack||e);app.exit(1)})
setTimeout(()=>{console.error('timeout');app.exit(2)},60000).unref()
