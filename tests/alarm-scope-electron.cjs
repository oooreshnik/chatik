'use strict';
const {app,BrowserWindow,ipcMain,safeStorage}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const home=fs.mkdtempSync(path.join(app.getPath('temp'),'chatik20-alarm-scope-qa-'));app.setPath('userData',home);app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');
const {createScopedAlarm}=require('../main/alarm');
const preload=path.join(home,'preload.cjs'),html=path.join(home,'fixture.html'),legacy=path.join(home,'alarm-v1.bin');
fs.writeFileSync(preload,"const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('alarmTest',{call:(op,data)=>ipcRenderer.invoke('test-alarm',op,data),event:cb=>ipcRenderer.on('test-alarm-event',(_,v)=>cb(v))})");
fs.writeFileSync(html,'<!doctype html><meta charset=utf-8><button id="alarmOpen"><span></span></button>');
const root=path.resolve(__dirname,'../renderer'),read=n=>fs.readFileSync(path.join(root,n),'utf8').replace(/^\uFEFF/,'');
const source=read('alarm-tone.mjs').replaceAll('export ','')+'\n'+read('alarm-view.mjs').replace(/^import .*?\r?\n/m,'').replace('export {nextTime}','').replace('export function mountAlarm','function mountAlarm')+
'\nlet plays=0;let allowed=true;const alarm=mountAlarm({button:document.querySelector("#alarmOpen"),call:alarmTest.call,allowed:()=>allowed,tone:()=>{plays++;return()=>{}},now:Date.now});alarmTest.event(s=>alarm.event(s));window.fixture={alarm,plays:()=>plays};void 0';
let finished=false,checks=[],win,scope={profile:'primary',kind:'light',account:'synthetic-old'},clock=Date.now(),alerts=0;
function end(code,error){if(finished)return;finished=true;fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.stack},null,2));if(error)console.error(error);console.log(home);win?.destroy();app.exit(code)}
app.whenReady().then(async()=>{
 assert(safeStorage.isEncryptionAvailable(),'actual encrypted storage available');
 const legacyState={status:'missed',dueAt:clock-600000,localDateTime:'2026-01-01T12:00',firedAt:null},legacyBytes=safeStorage.encryptString(JSON.stringify(legacyState));fs.writeFileSync(legacy,legacyBytes);
 const alarm=createScopedAlarm({base:home,safe:safeStorage,scope:()=>scope,now:()=>clock,emit:e=>win?.webContents.send('test-alarm-event',e.alarm),notify:()=>alerts++});
 ipcMain.handle('test-alarm',(e,op,a)=>{if(e.sender!==win.webContents)throw Error('wrong renderer');return alarm.handle(op,a)});
 win=new BrowserWindow({show:false,width:500,height:400,webPreferences:{preload,sandbox:true,contextIsolation:true,nodeIntegration:false}});win.webContents.setAudioMuted(true);win.webContents.on('console-message',(_e,_l,m)=>console.log('RENDERER',m));await win.loadFile(html);await win.webContents.executeJavaScript(source);
 const q=s=>win.webContents.executeJavaScript(s),check=(v,l)=>{assert(v,l);checks.push(l);console.log('PASS '+l)};
 const state=()=>q('document.querySelector("#alarmOpen").dataset.alarmState');await q('fixture.alarm.sync()');
 check(await state()==='idle','old unbound legacy not shown');
 const fmt=t=>{const d=new Date(t),z=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate())+'T'+z(d.getHours())+':'+z(d.getMinutes())};
 const old=alarm.handle('alarm:set',{localDateTime:fmt(clock+120000)});await q('fixture.alarm.sync()');check(await state()==='armed','real scoped IPC alarm shows armed');
 await q('fixture.alarm.clear()');scope={profile:'primary',kind:'light',account:'synthetic-new'};clock+=240000;await q('fixture.alarm.sync()');check(await state()==='idle'&&alerts===0,'new Lite Telegram account no missed/alert');
 win.webContents.send('test-alarm-event',{...old,status:'missed'});await new Promise(r=>setTimeout(r,80));check(await state()==='idle','late previous account IPC event discarded');
 await q('fixture.alarm.clear()');scope={profile:'primary',kind:'light',account:'synthetic-old'};await q('fixture.alarm.sync()');
 check(await state()==='missed'&&alerts===1,'original owner legitimate missed alarm after return');check(await q('fixture.plays()===0'),'missed alarm silent');
 check(fs.readFileSync(legacy).equals(legacyBytes),'legacy encrypted file byte exact');
 await q('fixture.alarm.clear()');scope=null;await q('fixture.alarm.sync()');check(await state()==='unknown','locked account no old alarm state');
 end(0);
}).catch(e=>end(1,e));setTimeout(()=>end(2,Error('timeout')),25000).unref();

