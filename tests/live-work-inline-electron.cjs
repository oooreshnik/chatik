'use strict'
const {app,BrowserWindow,session}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const temp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-inline-work-')),root=path.resolve(__dirname,'..')
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const source=String.raw`
import {renderTurn,disposeTurns,mergeTurnTimeline} from './dialogue/index.jsx'
import {mountLiveWork} from './renderer/live-work.mjs'
import {follow} from './dialogue/flow.mjs'
import {decorateProfileSpeaker} from './renderer/profile-presentation.mjs'
import './renderer/live-work.css'
const turn=document.querySelector('#turn'),host=document.querySelector('#side'),talk=document.querySelector('#talk'),content=document.querySelector('#content'),flow=follow(talk,content,document.querySelector('#bottom'))
const base={profileId:'primary',root:'C:/fixture',chatId:'chat-1'},token='a'.repeat(64),png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPtgAAAAASUVORK5CYII='
let scope={...base},text='',steers=[],events=[],calls=[],available=true,active=true
const live=mountLiveWork({host,context:()=>scope,call:async (kind,args)=>{calls.push({kind,args});return available&&args.token===token?{dataUrl:png,mime:'image/png',width:1,height:1}:null},ready:()=>true,allowed:()=>true,isTurnActive:()=>active,preserveScroll:(fn,anchor,opts)=>flow.preserve(fn,anchor,opts)})
const opts={notify:()=>{},link:()=>false,renderLiveWorkCard:live.inlineCard}
const paint=(phase='running')=>renderTurn(turn,text,phase,{...opts,steers,liveWorkRows:live.inlineRows('turn-1',1)})
const raw=(type,itemId,phase,offset,sequence,extra={})=>({...base,turnId:'turn-1',anchor:{messageIndex:1,textOffset:offset,sequence,firstAt:100+sequence},event:{type,itemId,phase,at:100+sequence+(phase==='completed'?100:0),...extra}})
window.fixture={
 begin(){scope={...base};text='Before. ';events=[];steers=[];active=true;live.select(scope,[]);paint()},
 addImage(){const r=raw('image-view','image-1','completed',8,1,{filename:'frame.png',preview:{token,mime:'image/png',width:1,height:1}});events.push(r);live.event(r,'primary');paint()},
 after(){text+='After image. ';paint()},
 search(){const r=raw('web','web-1','completed',text.length,3,{action:'search',status:'completed',queries:['Public search fixture','SECRET_QUERY'],sources:[{url:'https://developers.openai.com/codex/app-server/',title:'Codex docs'},{url:'https://example.com/?token=PRIVATE',title:'Hidden'}]});events.push(r);live.event(r,'primary');paint()},
 details(){return live.openDetails('turn-1')},summary:()=>live.summary('turn-1'),
 extra(){const r=raw('mcp','mcp-1','updated',0,4,{progressCount:2});events.push(r);live.event(r,'primary');paint()},
 command(){const r=raw('command','cmd-1','started',text.length,2,{durationMs:10});events.push(r);live.event(r,'primary');paint()},
 commandDone(){const r=raw('command','cmd-1','completed',0,2,{exitCode:0,durationMs:42});events.push(r);live.event(r,'primary');paint()},
 finish(){text+='Final. ';active=false;paint('done')},
 steer(){steers=[{v:1,id:'steer-1',text:'Clarify.',at:103,offset:8}];paint('done')},
 persisted(){return {text,steers,events}},
 rebuild(){disposeTurns(document.body);turn.replaceChildren();live.clear();live.select(scope,events);paint('done')},
 noPreview(){available=false;live.clear();live.select(scope,events);paint('done')},
 foreign(){scope={...base,chatId:'chat-2'};live.select(scope,events);paint('done')},
 calls:()=>calls,
 timeline:()=>mergeTurnTimeline(text,steers,live.inlineRows('turn-1',1)).map(x=>x.kind),
 scrollToSummary(){talk.scrollTop=host.offsetTop-35;return host.querySelector('summary').getBoundingClientRect().top},position:()=>host.querySelector('summary').getBoundingClientRect().top,
 speaker(){const x=document.createElement('div');x.innerHTML='<span class="pi-agent-mark"></span><span class="pi-profile-hero"></span>';decorateProfileSpeaker(x);return [x.querySelectorAll('.pi-agent-mark').length,x.querySelectorAll('.pi-profile-hero').length]}
}
`
const build=require('esbuild').buildSync({stdin:{resolveDir:root,contents:source},bundle:true,write:false,outfile:'fixture.js'})
for(const f of build.outputFiles)fs.writeFileSync(path.join(temp,path.basename(f.path)),f.contents)
fs.writeFileSync(path.join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="fixture.css"><style>#talk{height:320px;overflow:auto;position:relative}#content{position:relative}#spacer{height:600px}</style><div id="talk"><div id="content"><div style="height:220px"></div><div id="side"></div><div id="turn"></div><div id="spacer"></div></div></div><button id="bottom">Bottom</button><script src="fixture.js"></script>')
app.whenReady().then(async()=>{
 session.defaultSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false));session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')&&!d.url.startsWith('data:')}))
 const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}})
 await w.loadFile(path.join(temp,'index.html'));const q=s=>w.webContents.executeJavaScript(s,true)
 const wait=async s=>{for(let i=0;i<80;i++){if(await q(s))return;await new Promise(r=>setTimeout(r,25))}throw Error('fixture wait timeout: '+s)}
 await wait('!!window.fixture')
 await q('fixture.begin();fixture.addImage();fixture.after()')
 await wait("document.querySelectorAll('#turn .lw-inline-card').length===1 && !!document.querySelector('#turn .lw-thumb')")
 let t=await q("document.querySelector('#turn').textContent")
 assert(t.indexOf('Before.')<t.indexOf('frame.png')&&t.indexOf('frame.png')<t.indexOf('After image.'))
 await q("document.querySelector('#turn .lw-preview-button').click()")
 await wait("document.querySelector('.lw-image-dialog').open && !!document.querySelector('.lw-image').src")
 await q("document.querySelector('.lw-image-dialog').close();fixture.search();fixture.command()")
 assert.equal((await q('fixture.summary()')).active,1)
 await q('fixture.commandDone();fixture.finish();fixture.steer()')
 await wait("document.querySelectorAll('#turn .lw-inline-card').length===2 && document.querySelectorAll('#turn .clarify').length===1")
 t=await q("document.querySelector('#turn').textContent")
 assert(t.indexOf('Before.')<t.indexOf('frame.png')&&t.indexOf('frame.png')<t.indexOf('Clarify.')&&t.indexOf('Clarify.')<t.indexOf('After image.')&&t.indexOf('After image.')<t.indexOf('Final.'))
 assert.equal(await q("document.querySelectorAll('#turn [data-type=command]').length"),0)
 assert.equal(await q("document.querySelectorAll('#turn [data-type=web]').length"),1)
 assert.match(t,/Public search fixture/);assert.match(t,/Codex docs/);assert(!/SECRET_QUERY|PRIVATE|Hidden/.test(t))
 assert.equal(await q("document.querySelector('#side details').open"),false)
 const anchor=await q('fixture.scrollToSummary()');await q('fixture.details()');await new Promise(r=>setTimeout(r,150))
 assert.equal(await q("document.querySelectorAll('#side [data-type=command]').length"),1)
 assert.equal(await q("document.querySelector('#side [data-type=command]').dataset.phase"),'completed')
 assert(Math.abs((await q('fixture.position()'))-anchor)<=3,'summary viewport moved')
 await q('fixture.extra()');await new Promise(r=>setTimeout(r,150))
 assert.equal(await q("document.querySelectorAll('#turn [data-type=mcp]').length"),0)
 assert(Math.abs((await q('fixture.position()'))-anchor)<=3,'new event jumped viewport')
 assert.deepEqual(await q('fixture.speaker()'),[0,1])
 await q('fixture.rebuild()')
 await wait("document.querySelectorAll('#turn .lw-inline-card').length===2")
 t=await q("document.querySelector('#turn').textContent")
 assert(t.indexOf('frame.png')<t.indexOf('After image.')&&t.indexOf('After image.')<t.indexOf('Final.'))
 await q('fixture.noPreview()')
 await wait("document.querySelector('#turn').textContent.includes('Превью недоступно')")
 assert.equal(await q("document.querySelectorAll('#turn .lw-inline-card').length"),2)
 await q('fixture.foreign()')
 await wait("document.querySelectorAll('#turn .lw-inline-card').length===0")
 const calls=await q('fixture.calls()');assert(calls.every(c=>c.kind==='live-work:preview'&&c.args.chatId==='chat-1'&&c.args.turnId==='turn-1'&&c.args.token==='a'.repeat(64)))
 console.log('PASS inline live work: real DOM chronology, image thumbnail/modal, update dedup, steer interleave, rebuild, expired preview, exact scope');w.destroy();app.exit(0)
}).catch(e=>{console.error(e.stack);app.exit(1)})
setTimeout(()=>app.exit(2),30000).unref()
