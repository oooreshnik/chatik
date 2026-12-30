'use strict'
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-mode-visual-'))
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const template=fs.readFileSync(path.join(root,'renderer','index.html'),'utf8')
const layout=template.slice(template.indexOf('<div class="layout'),template.indexOf('</body>')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
const result=require('esbuild').buildSync({stdin:{resolveDir:root,contents:`
import './renderer/work.css'
import './renderer/finish.css'
import './renderer/chatik.css'
import {headerState,mountHeaderProvider,renderProxyFlag,flagCode,agentIdentity,renderModeIdentity,modeChangeDecision} from './renderer/mode-visual.mjs'
let selected='codex',codex=false,claude=false,blocked=false,changes=0
const select=document.getElementById('agent')
select.replaceChildren(new Option('Codex','codex'),new Option('Claude','claude'));select.value=selected
const header=mountHeaderProvider({select,read:()=>({selected:select.value,codex,claude,blocked}),change:next=>{select.value=next;changes++}})
const speaker=document.createElement('strong');speaker.className='speaker';document.getElementById('messages').append(speaker)
agentIdentity(speaker,'codex','Codex','done')
window.fixture={flagCode,headerState,renderModeIdentity,modeChangeDecision,auth:(a,b,c=false)=>{codex=a;claude=b;blocked=c;header.sync()},profile:(name,status)=>renderProxyFlag(document.getElementById('network'),name,status),changes:()=>changes,select:()=>select.value}
`},write:false,bundle:true,loader:{'.woff2':'dataurl'},outfile:'mode.js'})
for(const x of result.outputFiles)fs.writeFileSync(path.join(temp,path.basename(x.path)),x.contents)
fs.writeFileSync(path.join(temp,'index.html'),`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="mode.css"><body>${layout}<script src="mode.js"></script></body>`)
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1360,height:840,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}})
 await w.loadFile(path.join(temp,'index.html'))
 const q=s=>w.webContents.executeJavaScript(s,true)
 assert.equal(await q('!!window.fixture'),true)
 assert.equal(await q("document.querySelector('.mode-header-provider').hidden"),true)
 await q('fixture.auth(true,false)')
 assert.equal(await q("document.querySelector('.mode-header-provider').textContent"),'Кодекс')
 assert.equal(await q("document.querySelector('.mode-header-provider').disabled"),true)
 await q('fixture.auth(true,true)')
 assert.equal(await q("document.querySelector('.mode-header-provider').disabled"),false)
 await q("document.querySelector('.mode-header-provider').click()")
 assert.equal(await q('fixture.select()'),'claude')
 assert.equal(await q("document.querySelector('.mode-header-provider').textContent"),'Клод')
 await q('fixture.auth(true,true,true)')
 await q("document.querySelector('.mode-header-provider').click()")
 assert.equal(await q('fixture.changes()'),1)
 await q('fixture.auth(false,false)')
 assert.equal(await q("document.querySelector('.mode-header-provider').hidden"),true)
 await q("fixture.profile('Germany','online')")
 assert.equal(await q("document.getElementById('network').dataset.proxyStatus"),'online')
 assert.equal(await q("!!document.querySelector('.mode-proxy-flag svg')"),true)
 assert.equal(await q("fixture.flagCode('Германия')"),'DE')
 assert.equal(await q("fixture.flagCode('not a country')"),'')
 await q("fixture.profile('','offline')")
 assert.equal(await q("!!document.querySelector('.mode-proxy-flag')"),false)
 assert.equal(await q("document.getElementById('network').dataset.proxyStatus"),'offline')
 assert.equal(await q("document.querySelector('.mode-agent-identity').textContent"),'Чатик (Codex)')
 assert.equal(await q("document.querySelector('.mode-agent-action').textContent"),'Завершено')
 assert.equal(await q("fixture.modeChangeDecision({current:'code',next:'game',modes:[{id:'game'}]})"),true)
 assert.equal(await q("fixture.modeChangeDecision({current:'code',next:'game',modes:[{id:'game'}],pending:true})"),false)
 assert.equal(await q("fixture.modeChangeDecision({current:'code',next:'unknown',modes:[{id:'unknown'}]})"),false)
 assert.equal(await q("fixture.modeChangeDecision({current:'code',next:'neurooffice',modes:[{id:'neurooffice'}]})"),false)
 assert.equal(await q("fixture.modeChangeDecision({current:'code',next:'neurooffice',modes:[{id:'neurooffice'}],internalNeuroOffice:true})"),true)
 assert.equal(await q("fixture.modeChangeDecision({current:'neurooffice',next:'game',modes:[{id:'game'}],internalNeuroOffice:true})"),true)
 for(const theme of ['light','dark']){
  const colors=[]
  for(const mode of ['code','game','slides']){
   colors.push(await q(`document.body.dataset.theme='${theme}';fixture.renderModeIdentity('${mode}');getComputedStyle(document.querySelector('.layout')).getPropertyValue('--mode-color').trim()`))
   assert.equal(await q("document.querySelector('.layout').dataset.work"),mode)
  }
  assert.equal(new Set(colors).size,3)
 }
 const variants=[]
 for(const variant of ['default','midnight','graphite','aubergine'])variants.push(await q(`document.body.dataset.theme='dark';document.body.dataset.themeVariant='${variant}';getComputedStyle(document.querySelector('.layout')).getPropertyValue('--base').trim()`))
 assert.equal(new Set(variants).size,4)
 await q("fixture.profile('Germany','online')")
 assert.equal(await q("getComputedStyle(document.querySelector('#network .dot')).animationName"),'proxyOnline')
 await q("fixture.profile('Germany','offline')")
 assert.notEqual(await q("getComputedStyle(document.querySelector('#network .dot')).animationName"),'proxyOnline')
 await w.destroy();console.log('PASS: 0/1/2 verified providers, actual selection switch/blocked, scoped modes in dark/light, Germany flag/unknown/offline, agent identity')
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
app.on('quit',()=>{try{fs.rmSync(temp,{recursive:true,force:true})}catch{}})
