'use strict'
const {app,BrowserWindow,session}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-ego-ui-'))
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const source=[
 "import {mountEgoSession} from './renderer/ego-session-ui.mjs'",
 "import {mountEgoChatBadge} from './renderer/ego-chat-badge.mjs'",
 "let data={state:'disconnected',connected:false,eligible:true,owned:false,installed:false,installInfo:{download:'https://lite.ego.app/download',guide:'https://lite.ego.app/document/en/docs/windows/quick-start'},journal:[]},calls=[],consent=false,pending=null,hold=false",
 "const call=async(op,args={})=>{calls.push({op,args});if(op==='integrations:ego-state')return {...data};if(op==='integrations:ego-discover')return {available:true,profile:'Default',route:'external-direct'};if(op==='integrations:ego-connect'){if(!consent)throw Error('Native decline');data={...data,state:'connected',connected:true,owned:true,version:'0.1.7'};return {...data}};if(op==='integrations:ego-navigate'){if(!consent)throw Error('Native decline');return {ok:true,url:args.url}};if(op==='integrations:ego-read'){if(hold)return new Promise(r=>pending=r);return {untrusted:true,title:'Fixture',url:'https://example.com/',snapshot:'<img src=x onerror=window.bad=1>\\nVisible'} };if(op==='integrations:ego-disconnect'){data={...data,state:'disconnected',connected:false,owned:false,cleanupConfirmed:true};return data}throw Error('Forbidden mock op')}",
 "const panel=mountEgoSession(document.getElementById('host'),{call,confirm:async()=>{throw Error('unexpected renderer consent')},notify:()=>{}});let chat={root:'fixture',chatId:'a'};const badge=mountEgoChatBadge(document.getElementById('host'),{call,getScope:()=>chat})",
 "window.fixture={calls:()=>calls.slice(),install:()=>{data.installed=true;return panel.refresh()},allow:v=>{consent=v},hold:()=>{hold=true},release:()=>pending?.({untrusted:true,title:'STALE',url:'https://example.com/',snapshot:'stale-content'}),refreshBadge:async()=>{await badge.refresh();await panel.refresh()},switchChat:async(other)=>{badge.clear();panel.clear();chat={...chat,chatId:other?'b':'a'};data={...data,owned:!other,connected:!other,otherChat:other,state:other?'disconnected':'connected',eligible:!other};await panel.refresh();await badge.refresh()},dispose:()=>{panel.dispose();badge.dispose()}}"
].join('\n')
const build=require('esbuild').buildSync({stdin:{resolveDir:root,contents:source},bundle:true,write:false,outfile:'fixture.js'})
for(const f of build.outputFiles)fs.writeFileSync(path.join(temp,path.basename(f.path)),f.contents)
fs.writeFileSync(path.join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="fixture.css"><div id="host"></div><script src="fixture.js"></script>')
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true}))
 const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}})
 await w.loadFile(path.join(temp,'index.html'));const q=s=>w.webContents.executeJavaScript(s,true)
 const wait=async s=>{for(let i=0;i<80;i++){if(await q(s))return;await new Promise(r=>setTimeout(r,25))}throw Error('wait '+s)}
 const click=text=>q('Array.from(document.querySelectorAll("button")).find(x=>x.textContent==='+JSON.stringify(text)+').click()')
 const count=(op)=>q('fixture.calls().filter(c=>c.op==='+JSON.stringify('integrations:ego-'+op)+').length')
 await wait('!!window.fixture')
 await wait('!document.querySelector(".ego-session-onboarding").hidden')
 assert.equal(await count('discover'),0);assert.equal(await count('connect'),0)
 await q('fixture.install()');assert.equal(await q('document.querySelector(".ego-session-onboarding").hidden'),true)
 await click('Проверить MCP');await wait('!document.querySelector(".ego-session-consent").hidden')
 assert.equal(await count('discover'),1);assert.equal(await count('connect'),0)
 await q('document.querySelector(".ego-session-consent input").click()')
 await click('Подключить');await wait("fixture.calls().filter(c=>c.op==='integrations:ego-connect').length===1");await wait("!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Подключить').disabled")
 await q('fixture.allow(true)');await click('Подключить');await wait('document.querySelector(".ego-session-status").textContent.includes("Подключён")')
 assert.equal(await count('connect'),2)
 await q('fixture.refreshBadge()');assert.equal(await q("document.querySelector('.ego-chat-badge').hidden"),false)
 await q('fixture.switchChat(true)');assert.equal(await q("document.querySelector('.ego-chat-badge').hidden"),true);assert.ok((await q("document.querySelector('.ego-session-status').textContent")).includes('другом чате'))
 await q('fixture.switchChat(false)');assert.equal(await q("document.querySelector('.ego-chat-badge').hidden"),false)
 assert.deepEqual(await q("fixture.calls().find(c=>c.op==='integrations:ego-connect').args"),{profile:'Default',route:'external-direct',confirmed:true})
 assert.equal(await q("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Прочитать страницу').disabled"),true)
 await q("document.querySelector('.ego-session-url').value='https://example.com/';document.querySelector('.ego-session-url').dispatchEvent(new Event('input'))")
 await q('fixture.allow(false)');await click('Открыть адрес');await wait("fixture.calls().filter(c=>c.op==='integrations:ego-navigate').length===1");await wait("!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Открыть адрес').disabled")
 await q('fixture.allow(true)');await click('Открыть адрес');await wait("!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Прочитать страницу').disabled")
 assert.equal(await count('navigate'),2);await click('Прочитать страницу');await wait("document.querySelector('.ego-session-result').textContent.includes('Visible')")
 assert.equal(await q("document.querySelectorAll('.ego-session-result img').length"),0);assert.equal(await q('!!window.bad'),false)
 await q('fixture.hold()');await click('Прочитать страницу');await wait("fixture.calls().filter(c=>c.op==='integrations:ego-read').length===2")
 await click('Остановить / отключить');await wait('document.querySelector(".ego-session-status").textContent.includes("Не подключён")')
 await q('fixture.release()');assert.equal(await q("document.querySelector('.ego-session-result').hidden"),true)
 assert.ok(!(await q("document.querySelector('.ego-session-result').textContent")).includes('STALE'));assert.equal(await count('disconnect'),1)
 await q('fixture.dispose()');await w.destroy();console.log('PASS Ego UI: first-run dependency, explicit discovery/consent, exact navigation, read-only escaped content, stop invalidates stale result, no network')
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
app.on('quit',()=>{try{fs.rmSync(temp,{recursive:true,force:true})}catch{}})
