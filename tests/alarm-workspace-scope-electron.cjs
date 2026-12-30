'use strict';
// Actual workspace guard, Light account changes, safeStorage, IPC, and renderer alarm presentation.
const {app,BrowserWindow,ipcMain,safeStorage}=require('electron'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik20-workspace-alarm-'));app.setPath('userData',home);app.setPath('documents',home);app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');
const root=path.resolve(__dirname,'..'),preload=path.join(home,'preload.cjs'),html=path.join(home,'fixture.html'),legacy=path.join(home,'alarm-v1.bin');
fs.writeFileSync(preload,"const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('alarmTest',{call:(op,data)=>ipcRenderer.invoke('test-alarm',op,data),event:cb=>ipcRenderer.on('work:event',(_,v)=>{if(v?.kind==='alarm:change')cb(v.alarm)})})");
fs.writeFileSync(html,'<!doctype html><meta charset=utf-8><button id="alarmOpen"><span></span></button>');
const read=n=>fs.readFileSync(path.join(root,'renderer',n),'utf8').replace(/^\uFEFF/,'');
const source=read('alarm-tone.mjs').replaceAll('export ','')+'\n'+read('alarm-view.mjs').replace(/^import .*?\r?\n/m,'').replace('export {nextTime}','').replace('export function mountAlarm','function mountAlarm')+
'\nlet plays=0;const alarm=mountAlarm({button:document.querySelector("#alarmOpen"),call:alarmTest.call,allowed:()=>true,tone:()=>{plays++;return()=>{}},now:Date.now});alarmTest.event(s=>alarm.event(s));window.fixture={alarm,plays:()=>plays};void 0';
let finished=false,checks=[],win,actor,session={account:'a'.repeat(24),token:'synthetic-local-token'},authorized=true,handlers={};
function end(code,error){if(finished)return;finished=true;fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.stack},null,2));if(error)console.error(error);console.log(home);try{actor?.reset()}catch{}win?.destroy();app.exit(code)}
app.whenReady().then(async()=>{
 assert(safeStorage.isEncryptionAvailable());
 require('electron').Notification.isSupported=()=>false; // No OS alert in synthetic QA process.
 const legacyState={status:'missed',dueAt:Date.now()-600000,localDateTime:'2026-01-01T12:00',firedAt:null},legacyBytes=safeStorage.encryptString(JSON.stringify(legacyState));fs.writeFileSync(legacy,legacyBytes);
 let settings={licenseKey:'synthetic-fixture-key'};
 actor=require(path.join(root,'main','workspace.js')).workspace({guard:(op,fn)=>handlers[op]=fn,win:()=>win,backend:'https://example.invalid/',proxyUrl:()=> 'http://localhost:1',proxy:()=>({type:'http',host:'localhost',port:1}),prepareLogin:async()=>{},localTest:()=>false,isAuthorized:()=>authorized,lightSession:()=>authorized?session:null,loadSettings:()=>settings,saveSettings:s=>settings=s,encrypt:s=>s,decrypt:s=>s,activityShare:{base:home,authorized:()=>false,profiles:()=>[]},workProfile:{id:'primary',name:'Fixture',secondary:false}});
 ipcMain.handle('test-alarm',(e,op,a)=>{if(!['alarm:state','alarm:set','alarm:dismiss','notifications:list','state'].includes(op))throw Error('wrong op');return handlers['work:call'](e,op,a)});
 win=new BrowserWindow({show:false,width:500,height:400,webPreferences:{preload,sandbox:true,contextIsolation:true,nodeIntegration:false}});win.webContents.setAudioMuted(true);win.webContents.on('console-message',(_e,_l,m)=>console.log('RENDERER',m));await win.loadFile(html);await win.webContents.executeJavaScript(source);
 const q=s=>win.webContents.executeJavaScript(s),check=(v,l)=>{assert(v,l);checks.push(l);console.log('PASS '+l)};
 const state=()=>q('document.querySelector("#alarmOpen").dataset.alarmState');await q('fixture.alarm.sync()');
 check(await state()==='idle','actual Light workspace ignores legacy global missed');
 const tag=await q('alarmTest.call("alarm:state",{}).then(s=>s.scopeTag)');
 const fmt=t=>{const d=new Date(t),z=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate())+'T'+z(d.getHours())+':'+z(d.getMinutes())};
 await q('alarmTest.call("alarm:set",'+JSON.stringify({localDateTime:fmt(Date.now()+180000)})+')');await q('fixture.alarm.sync()');check(await state()==='armed','actual workspace persisted scoped alarm');
 // Synthetic closed-app expiry fixture: replace only the known test-owned v2 file after reset.
 actor.reset();const owned=path.join(home,'alarm-v2-'+tag+'.bin');assert(fs.existsSync(owned));const expired={status:'armed',dueAt:Date.now()-10000,localDateTime:fmt(Date.now()-10000),firedAt:null};fs.writeFileSync(owned,safeStorage.encryptString(JSON.stringify(expired)));
 await q('fixture.alarm.clear()');session={account:'b'.repeat(24),token:'synthetic-new-token'};await q('fixture.alarm.sync()');check(await state()==='idle','fresh new actual Lite account shows no missed badge');
 const list=await q('alarmTest.call("notifications:list",{scope:"local"})');check(list.healthy===true&&!list.events.some(x=>x.type==='alarm-missed'),'fresh account notification journal does not inherit missed');
 win.webContents.send('work:event',{kind:'alarm:change',alarm:{...expired,status:'missed',scopeTag:tag}});await new Promise(r=>setTimeout(r,80));check(await state()==='idle','late prior scope IPC event ignored');
 actor.reset();await q('fixture.alarm.clear()');session={account:'a'.repeat(24),token:'synthetic-original-token'};await q('fixture.alarm.sync()');check(await state()==='missed','legitimate original account missed preserved after return');
 check(await q('fixture.plays()===0'),'missed alarm silent');check(fs.readFileSync(legacy).equals(legacyBytes),'legacy encrypted file byte exact');
 actor.reset();authorized=false;session=null;await q('fixture.alarm.clear()');await q('fixture.alarm.sync()');check(await state()==='unknown','locked account cannot disclose prior alarm');
 end(0);
}).catch(e=>end(1,e));setTimeout(()=>end(2,Error('timeout')),35000).unref();

