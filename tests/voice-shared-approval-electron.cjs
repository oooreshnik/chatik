'use strict'
const {app,BrowserWindow,session}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const temp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-shared-voice-approval-')),root=path.resolve(__dirname,'..')
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-background-networking')
const source=`
import {mountDispatcher} from './renderer/command-dispatcher.mjs'
let allowed=true,records=[],settled=[],finish
const host=document.querySelector('#host')
const call=async(op,data)=>{records.push([op,data]);if(op==='command-center:control-confirm')return new Promise(r=>finish=r);if(op==='command-center:control-discard')return true;if(op==='command-center:control-targets')return[];if(op==='command-center:control-config')return{enabled:false,senders:[]};if(op==='command-center:control-status')return{commandId:data.commandId,state:'queued'};throw Error(op)}
const controller=mountDispatcher({host,call,notify:()=>{},allowed:()=>allowed,profileId:()=>'primary',profiles:async()=>[],onVoiceResolved:id=>settled.push(id)})
const proposal=id=>({proposalId:id,expiresAt:Date.now()+10000,targetProfileId:'p1',targetEpoch:'e1',projectId:'pr1',chatId:'ch1',kind:'start',access:'read',prompt:'read fixture',profileName:'Profile',projectName:'Project',chatTitle:'Chat'})
window.fixture={records,settled,proposal:id=>controller.voiceProposal(proposal(id)),accept:id=>controller.resolveVoice(id,true),deny:id=>controller.resolveVoice(id,false),start:id=>{window.pending=controller.resolveVoice(id,true);return true},result:()=>window.pending,complete:()=>finish({state:'queued',commandId:'command-1'}),clear:id=>controller.voiceClear([id]),locked:()=>{allowed=false}}
`
const build=require('esbuild').buildSync({stdin:{resolveDir:root,contents:source},bundle:true,write:false,outfile:'fixture.js'})
for(const f of build.outputFiles)fs.writeFileSync(path.join(temp,path.basename(f.path)),f.contents)
fs.writeFileSync(path.join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><div id="host"></div><script src="fixture.js"></script>')
app.whenReady().then(async()=>{
 session.defaultSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false));session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')&&!d.url.startsWith('data:')}))
 const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}})
 await w.loadFile(path.join(temp,'index.html'));const q=s=>w.webContents.executeJavaScript(s,true)
 assert.equal(await q("fixture.proposal('voice-1')"),true)
 assert.equal(await q("fixture.proposal('voice-1')"),false)
 await q("fixture.start('voice-1')")
 assert.equal(await q("fixture.deny('voice-1')"),false)
 assert.equal(await q("fixture.accept('voice-1')"),false)
 assert.equal(await q("fixture.records.filter(x=>x[0]==='command-center:control-confirm').length"),1)
 await q("fixture.complete()");assert.equal(await q("fixture.result()"),true)
 assert.equal(await q("document.querySelector('.ccd-queue-row').dataset.state"),'queued')
 assert.equal(await q("fixture.proposal('voice-2')"),true)
 assert.equal(await q("fixture.deny('voice-2')"),true)
 assert.deepEqual(await q("fixture.records.filter(x=>x[0]==='command-center:control-discard')"),[['command-center:control-discard',{proposalId:'voice-2'}]])
 assert.equal(await q("fixture.accept('voice-2')"),false)
 assert.equal(await q("fixture.proposal('voice-3')"),true)
 await q("fixture.clear('voice-3')")
 assert.equal(await q("fixture.accept('voice-3')"),false)
 assert.equal(await q("fixture.proposal('voice-4')"),true)
 await q("fixture.locked()")
 assert.equal(await q("fixture.accept('voice-4')"),false)
 assert.equal(await q("fixture.records.filter(x=>x[0]==='command-center:control-confirm').length"),1)
 assert.deepEqual(await q("fixture.settled"),['voice-1','voice-2','voice-3'])
 console.log('PASS shared voice approval: same ID registered once, concurrent confirm/deny only one main call, exact discard, stale-clear and lock deny, verified receipt');w.destroy();app.exit(0)
}).catch(e=>{console.error(e.stack);app.exit(1)})
setTimeout(()=>app.exit(2),20000).unref()
