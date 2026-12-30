'use strict'
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-pr2-wizard-ui-'))
app.setPath('userData',temp);app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const source=[
"import {createProOnboarding} from './renderer/pro-onboarding.mjs'",
"const calls=[],assigned=[{id:'server-assigned',number:2,region:'Netherlands',country:'NL',status:'assigned',protocol:'http',providerHealth:{status:'verified',checkedAt:Date.now()}}]",
"const base={required:true,creation:true,name:'',desiredProvider:'codex',assigned,environment:{version:1,providers:[]},connection:{status:'unknown'}}",
"let mode='unknown',finished=null",
"const proof=()=>({ok:true,status:'verified',proofId:'p1',expiresAt:Date.now()+10000,observedCountry:'NL',expectedCountry:'NL'})",
"const failed={ok:false,status:'unavailable',reason:'proxy-auth-required',httpStatus:407,expectedCountry:'NL',observedCountry:null}",
"const api=async(op,args)=>{calls.push([op,args]);if(op==='routes')return base;if(op==='verify'){if(mode==='unknown')return {ok:false,status:'unavailable',reason:'region-unconfirmed',expectedCountry:'NL',observedCountry:null};if(mode==='407')return failed;if(mode==='mismatch')return {ok:false,status:'region-mismatch',expectedCountry:'NL',observedCountry:'DE'};return proof()}if(op==='complete')throw Error('fixture post-bind failure');if(op==='status')return {...base,connection:failed,proof:null};throw Error(op)}",
"window.fixture={calls,mode:x=>mode=x,finished:()=>finished};createProOnboarding(api).run(base).then(x=>finished=x)"
].join('\n')
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')}))
 const esbuild=require(process.env.CHATIK_FIXTURE_ESBUILD)
 const result=await esbuild.build({stdin:{resolveDir:root,contents:source},bundle:true,write:false,outfile:'fixture.js',plugins:[{name:'unrelated-appearance-fixture',setup(build){build.onResolve({filter:/profile-identity\.mjs$/},()=>({path:'appearance',namespace:'fixture'}));build.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export function mountProfileAppearance(){return {setActive(){},dispose(){},value(){return {version:1,mascot:"orbit",accent:"mint",theme:"dark"}}}}',loader:'js'}))}}]})
 for(const file of result.outputFiles)fs.writeFileSync(path.join(temp,path.basename(file.path)),file.contents)
 fs.writeFileSync(path.join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="fixture.css"><style>body{background:#121c20;color:#eee;font:14px system-ui;--ink:#eef;--line:#455;--card:#182427;--muted:#aab;--accent:#5cc}[hidden]{display:none!important}</style><script src="fixture.js" defer></script>')
 const w=new BrowserWindow({width:980,height:700,show:false,webPreferences:{offscreen:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
 await w.loadFile(path.join(temp,'index.html'));const q=s=>w.webContents.executeJavaScript(s,true),wait=ms=>new Promise(r=>setTimeout(r,ms))
 const until=async s=>{for(let i=0;i<80;i++){if(await q(s))return;await wait(30)}throw Error('Timeout '+s)}
 const click=async selector=>{let p;for(let i=0;i<20&&!p;i++){p=await q("(()=>{const n=document.querySelector("+JSON.stringify(selector)+");if(!n||n.disabled)return null;const r=n.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);return n.contains(document.elementFromPoint(x,y))?{x,y}:null})()");if(!p)await wait(30)}assert(p,selector+' visible');for(const type of ['mouseMove','mouseDown','mouseUp'])w.webContents.sendInputEvent({type,...p,button:'left',clickCount:1});await wait(60)}
 const eq=async(s,v)=>assert.equal(await q(s),v,s)
 await until("document.querySelector('.pro-welcome')?.open")
 await q("(()=>{const n=document.querySelector('#pw-name');n.value='Fixture profile';n.dispatchEvent(new Event('input',{bubbles:true}))})()")
 await click('#pw-next');await click('#pw-next');await until("document.querySelector('#pw-routes input')");await click('#pw-next')
 await eq("document.querySelectorAll('.pw-fact').length",3);await eq("document.querySelector('#pw-confirm').disabled",true)
 for(const mode of ['unknown','407','mismatch']){await q('fixture.mode('+JSON.stringify(mode)+')');await click('#pw-verify');await eq("document.querySelector('#pw-confirm').disabled",true);await eq("document.querySelector('#pw-next').disabled",true)}
 await q("fixture.mode('good')");await click('#pw-verify');await eq("document.querySelector('#pw-confirm').disabled",false);await click('#pw-confirm');await eq("document.querySelector('#pw-next').disabled",false)
 await click('#pw-next');await until("document.querySelector('#pw-confirm').disabled&&document.querySelector('#pw-next').disabled")
 await eq("fixture.calls.filter(x=>x[0]==='complete').length",1);await eq("fixture.calls.filter(x=>x[0]==='routes').length",1);await eq("document.querySelector('#pw-check-title').textContent.includes('407')",true)
 await click('#pw-cancel');await until("fixture.finished()===false")
 console.log(JSON.stringify({passed:true,temp}));w.destroy();app.exit(0)
}).catch(e=>{console.error(e.stack);app.exit(1)})
setTimeout(()=>app.exit(2),30000).unref()
