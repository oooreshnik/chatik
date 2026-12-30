'use strict'
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const root=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-result-scope-21-'))
app.setPath('userData',home);app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const source=`import {createEditor} from './renderer/editor.mjs'
 const $=id=>document.getElementById(id),el=(tag,cls='',txt='')=>{const x=document.createElement(tag);x.className=cls;if(txt)x.textContent=txt;return x},icon=()=>el('span'),btn=(i,title,fn)=>{const b=el('button','',title);b.onclick=fn;return b}
 $('startup').hidden=true;$('gate').hidden=true;document.querySelector('.layout')?.removeAttribute('hidden')
 let epoch=1,mediaResolve=null,mediaClosed=0,mediaOpened=0
 const call=async(op,a)=>{if(op==='read')return {text:'<!doctype html><html><body><h1>Preview</h1><script>console.log("MANUAL-SCRIPT")<'+ '/script></body></html>',eol:'lf',hash:'fixture'};if(op==='media:open'){mediaOpened++;return new Promise(r=>mediaResolve=r)}if(op==='media:close'){mediaClosed++;return true}throw Error(op)}
 const editor=createEditor({$,el,btn,icon,call,notify:()=>{},view:()=>{$('design').hidden=false;$('code').hidden=true},treeOpen:()=>{},root:()=>'C:/fixture',attach:()=>{},refresh:()=>{}})
 editor.project()
 window.fixture={open:(rel,scoped=true)=>{const current=epoch;return scoped?editor.open(rel,0,'preview',()=>epoch===current):editor.open(rel,0,'preview')},switchChat(){epoch++;editor.cancelScopedPreview()},resolveMedia(){const token='a'.repeat(64);mediaResolve?.({token,url:'chatik-media://preview/'+token})},counts:()=>({mediaOpened,mediaClosed})}
`
app.whenReady().then(async()=>{
 session.defaultSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false));let outside=0
 session.defaultSession.webRequest.onBeforeRequest((d,cb)=>{const ok=d.url.startsWith('file:')||d.url.startsWith('data:');if(!ok)outside++;cb({cancel:!ok})})
 const bundle=require('esbuild').buildSync({stdin:{resolveDir:root,contents:source},bundle:true,write:false,outfile:'fixture.js',loader:{'.woff2':'dataurl'},logLevel:'silent'})
 for(const x of bundle.outputFiles)fs.writeFileSync(path.join(home,path.basename(x.path)),x.contents)
 let html=fs.readFileSync(path.join(root,'renderer/index.html'),'utf8').replace('href="app.css"','href="fixture.css"').replace('src="app.js"','src="fixture.js"')
 fs.writeFileSync(path.join(home,'index.html'),html)
 for(const x of ['styles.css','work.css','finish.css','lab.css','chatik.css','cloud-chat.css','alarm-view.css','preview-shell.html','bird.svg','polish-193.css','compact-codex-reset.css','command-timeline.css']){const f=path.join(root,'renderer',x);if(fs.existsSync(f))fs.copyFileSync(f,path.join(home,x))}
 const w=new BrowserWindow({show:false,width:1100,height:760,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}})
 await w.loadFile(path.join(home,'index.html'));const q=s=>w.webContents.executeJavaScript(s,true)
 const wait=async(s,label)=>{for(let i=0;i<100;i++){if(await q(s))return;await delay(35)}throw Error('timeout '+label)}
 await wait('!!window.fixture','mount')
 assert.equal(await q("fixture.open('result.html')"),true)
 await wait("!!document.querySelector('#decisionOK')",'explicit script consent')
 await q("fixture.switchChat();document.querySelector('#decisionOK').click()")
 await delay(250)
 assert.equal(await q("document.querySelector('#previewLog').textContent.includes('MANUAL-SCRIPT')"),false)
 assert.equal(await q("document.querySelector('#preview').getAttribute('sandbox')"),'')
 assert.equal(await q("fixture.open('movie.mp4')"),true)
 await wait("fixture.counts().mediaOpened===1",'media opening')
 await q('fixture.switchChat();fixture.resolveMedia()');await wait("fixture.counts().mediaClosed===1",'stale media revoked')
 assert.equal(await q("!!document.querySelector('#previewVideo').getAttribute('src')"),false)
 assert.equal(await q("fixture.open('result.html',false)"),true)
 await delay(100)
 if(!await q("!!document.querySelector('#decisionOK')"))await q("document.querySelector('#previewRun').click()")
 await wait("!!document.querySelector('#decisionOK')",'manual script consent')
 await q("document.querySelector('#decisionOK').click()")
 await wait("document.querySelector('#previewLog').textContent.includes('MANUAL-SCRIPT')",'manual preview unchanged')
 assert.equal(outside,0)
 console.log(JSON.stringify({pass:true,staleScriptDenied:true,staleMediaRevoked:true,manualPreview:true,network:outside}))
 w.destroy();app.exit(0)
}).catch(e=>{console.error(e.stack||e);app.exit(1)})
setTimeout(()=>{console.error('timeout');app.exit(2)},45000).unref()
