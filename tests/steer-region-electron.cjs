'use strict'
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-steer-region-')),root=path.resolve(__dirname,'..')
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const source=`
import {renderTurn,disposeTurns} from './dialogue/index.jsx'
import {renderProxyFlag} from './renderer/mode-visual.mjs'
import {createRouteStatus,displayRegion,regionClock} from './renderer/profile-diagnostics.mjs'
import history from './main/steer-history.js'
import {parseArtifactAddress} from './main/artifact-address.js'
const host=document.querySelector('#turn'),head=document.querySelector('#network')
let calls=0,pending
const route=createRouteStatus({check:()=>{calls++;return new Promise(r=>pending=r)},changed:v=>renderProxyFlag(head,v.result?.country||null,v.status)})
head.onclick=()=>{document.body.dataset.nav='browser'}
document.querySelector('#verify').onclick=()=>route.retry()
let steers=[],text='',links=[]
const opts={notify:()=>{},link:(raw,check=false)=>{const parsed=parseArtifactAddress(raw,'C:/fixture/project');if(!parsed.ok)return false;if(!check)links.push(raw);return true}}
const paint=(phase='running')=>renderTurn(host,text,phase,{...opts,steers})
window.fixture={
 enter:(id,allowed)=>{route.enter({id,allowed})},resolve:r=>pending(r),route:()=>route.current(),calls:()=>calls,
 clear:()=>route.reset(),
 text:s=>{text+=s;paint()},
 steer:r=>{steers=history.addAcceptedSteer(steers,r).steers;paint()},
 commit:()=>paint('done'),links:()=>links,begin:()=>{text='';steers=[];links=[];paint('done')},
 archived:(s,h)=>{text=s;steers=h;paint('done')},
 region:()=>displayRegion({country_name:'Germany',locale:'de_DE',timezone:'Europe/Berlin'}),
 noClock:()=>regionClock({locale:'de-DE',timezone:null},0),
 dispose:()=>disposeTurns(document.body)
}
`
const build=require('esbuild').buildSync({stdin:{resolveDir:root,contents:source},bundle:true,write:false,outfile:'fixture.js'})
for(const f of build.outputFiles)fs.writeFileSync(path.join(temp,path.basename(f.path)),f.contents)
fs.writeFileSync(path.join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="fixture.css"><button id="network"><span id="country"></span></button><button id="verify">Retry</button><div id="turn"></div><script src="fixture.js"></script>')
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}})
 await w.loadFile(path.join(temp,'index.html'));const q=s=>w.webContents.executeJavaScript(s,true)
 const wait=async s=>{for(let i=0;i<60;i++){if(await q(s))return;await new Promise(r=>setTimeout(r,25))}throw Error('fixture wait timeout: '+s)}
 await wait('!!window.fixture')
 await q("fixture.enter('primary',true)");await wait('fixture.calls()===1')
 assert.equal(await q("fixture.route().status"),'checking')
 await q("document.querySelector('#network').click()")
 assert.equal(await q('fixture.calls()'),1)
 await q("fixture.resolve({ok:true,data:{ip:'192.0.2.1',country:'DE',city:'Berlin'}})")
 await wait("fixture.route().status==='verified'")
 assert.equal(await q("document.querySelector('#network').dataset.proxyStatus"),'verified')
 assert.ok(!/онлайн|online/i.test(await q("document.querySelector('#network').textContent")))
 assert.equal(await q("!!document.querySelector('.mode-proxy-flag svg')"),true)
 await q("document.querySelector('#verify').click()");await wait('fixture.calls()===2')
 await q("fixture.enter('light',false)")
 await q("fixture.resolve({ok:true,data:{ip:'192.0.2.1',country:'DE'}})")
 assert.equal(await q("fixture.route().status"),'unavailable')
 assert.equal(await q("fixture.route().result"),null)
 assert.equal(await q("fixture.calls()"),2)
 assert.equal(await q('fixture.region().declared.locale'),'de-DE');assert.equal(await q('fixture.noClock()'),null)
 await q("fixture.text('До уточнения.')");await wait("document.querySelector('#turn').textContent.includes('До уточнения.')")
 const steer={v:1,id:'a',text:'Уточнить цвет',at:100,offset:'До уточнения.'.length}
 await q('fixture.steer('+JSON.stringify(steer)+')')
 await wait("document.querySelectorAll('.clarify').length===1")
 await q('fixture.steer('+JSON.stringify(steer)+')')
 await q("fixture.text(' После уточнения.');fixture.commit()")
 const order=await q("document.querySelector('#turn').textContent")
 assert.ok(order.indexOf('До уточнения.')<order.indexOf('Уточнить цвет')&&order.indexOf('Уточнить цвет')<order.indexOf('После уточнения.'))
 assert.equal(await q("document.querySelectorAll('.clarify').length"),1)
 await q("fixture.archived('Старый ответ',['Старое уточнение'])")
 assert.ok((await q("document.querySelector('#turn').textContent")).includes('позиция неизвестна'))
 // Long assistant markdown: accepted clarification between complete paragraphs.
 await q("fixture.begin()")
 const first=('Описание результата. '.repeat(400))+'\n\n[HTML](report.html)\n\n'
 await q('fixture.text('+JSON.stringify(first)+')')
 const rec={v:1,id:'long',text:'<img src=x onerror=window.bad=1> Уточнить',at:100,offset:first.length}
 await q('fixture.steer('+JSON.stringify(rec)+')')
 await q('fixture.steer('+JSON.stringify(rec)+')')
 const tail='\n\n[Видео](file:///C:/fixture/project/clip.mp4)\n\n<script>window.bad=1</script>\n\n<img src=x onerror=window.bad=2>'
 await q('fixture.text('+JSON.stringify(tail)+');fixture.commit()')
 assert.equal(await q("document.querySelectorAll('.clarify').length"),1)
 assert.equal(await q("document.querySelectorAll('#turn img,#turn script').length"),0)
 assert.equal(await q("!!window.bad"),false)
 const checkButtons=()=>q("Array.from(document.querySelectorAll('#turn a[role=button]')).map(x=>x.textContent)")
 assert.deepEqual(await checkButtons(),['HTML','Видео'])
 await q("document.querySelector('#turn a[role=button]').click()")
 await q("document.querySelectorAll('#turn a[role=button]')[1].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))")
 assert.deepEqual(await q("fixture.links()"),['report.html','file:///C:/fixture/project/clip.mp4'])
 assert.ok((await q("document.querySelector('#turn').textContent")).indexOf('HTML')<(await q("document.querySelector('#turn').textContent")).indexOf('Уточнить'))
 await q('fixture.archived('+JSON.stringify(first+tail)+','+JSON.stringify([rec])+')')
 assert.deepEqual(await checkButtons(),['HTML','Видео'])
 assert.equal(await q("document.querySelectorAll('.clarify').length"),1)
 console.log('PASS long markdown normal boundary: click and key activation, archived reload, one clarify, raw HTML ignored')
 // Mid-fence clarification must not suppress valid artifact links before or after fenced code.
 await q("fixture.begin()")
 const splitFirst='[До](report.html)\n\n```html\n<p>escaped one'
 const splitTail=' escaped two</p>\n```\n\n[После](file:///C:/fixture/project/clip.mp4)\n\n<img src=x onerror=window.bad=3>'
 const split={v:1,id:'split',text:'Уточнение в коде',at:101,offset:splitFirst.length}
 await q('fixture.text('+JSON.stringify(splitFirst)+')')
 await q('fixture.steer('+JSON.stringify(split)+')')
 await q('fixture.text('+JSON.stringify(splitTail)+');fixture.commit()')
 assert.equal(await q("document.querySelectorAll('#turn img,#turn script').length"),0)
 assert.equal(await q("!!window.bad"),false)
 assert.equal(await q("document.querySelectorAll('.clarify').length"),1)
 const splitButtons=await checkButtons()
 assert.deepEqual(splitButtons,['До','После'],'Artifact links outside a split code block must stay interactive')
 console.log('PASS mid-fence clarification: safe raw code and links on both sides')
 await q('fixture.archived('+JSON.stringify(splitFirst+splitTail)+','+JSON.stringify([split])+')')
 assert.deepEqual(await checkButtons(),['До','После'])
 assert.equal(await q("document.querySelectorAll('.clarify').length"),1)
 await q("fixture.begin()")
 const inlineFirst='[До](report.html)\n\n`prefix'
 const inlineTail=' suffix`\n\n[После](file:///C:/fixture/project/clip.mp4)'
 const inline={v:1,id:'inline',text:'Уточнение внутри inline code',at:102,offset:inlineFirst.length}
 await q('fixture.text('+JSON.stringify(inlineFirst)+')')
 await q('fixture.steer('+JSON.stringify(inline)+')')
 await q('fixture.text('+JSON.stringify(inlineTail)+');fixture.commit()')
 assert.deepEqual(await checkButtons(),['До','После'])
 assert.equal(await q("document.querySelectorAll('.clarify').length"),1)
 await q("document.querySelector('#turn a[role=button]').click()")
 await q("document.querySelectorAll('#turn a[role=button]')[1].click()")
 assert.deepEqual(await q("fixture.links()"),['report.html','file:///C:/fixture/project/clip.mp4'])
 console.log('PASS inline code split and fenced archive: local links remain interactive')
 await q("fixture.dispose()");await w.destroy()
 console.log('PASS: real React inline steer, duplicate replay, archive; synthetic proxy entry/manual/retry/stale/Light; no provider/network')
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
app.on('quit',()=>{try{fs.rmSync(temp,{recursive:true,force:true})}catch{}})
