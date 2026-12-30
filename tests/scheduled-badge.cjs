const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),{pathToFileURL}=require('url')
const home=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-scheduled-badge-'))
app.setPath('userData',home);app.commandLine.appendSwitch('disable-gpu')
const src=pathToFileURL(path.resolve(__dirname,'../renderer/scheduled.mjs')).href,css=pathToFileURL(path.resolve(__dirname,'../renderer/scheduled.css')).href
const fixture=path.join(home,'fixture.html')
fs.writeFileSync(fixture,`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${css}"><header id="taskHead"><button id="taskTitle">Fixture</button><small id="taskState"></small></header><button id="voiceButton">Mic</button><script type=module>
import {mountScheduled} from '${src}'
window.ctx={profile:'primary',root:'C:/mock',projectId:'p1',chatId:'c1',model:'mock',effort:'high',agent:'codex',access:'read'}
const base={profile:'primary',root:'C:/mock',projectId:'p1',chatId:'c1',trigger:'timer',prompt:'Fixture',status:'planned',dueAt:Date.now()+120000,id:'a'}
window.rows=[base,{...base,id:'other',chatId:'c2'},{...base,id:'foreign',profile:'secondary'}];window.calls=0;window.allowed=true
window.panel=mountScheduled({call:async op=>{calls++;if(op==='scheduled:list')return rows},api:{event:fn=>window.event=fn},context:()=>ctx,available:()=>allowed,canCreate:()=>true,notify:()=>{},decide:async()=>false})
panel.sync();window.ready=true
</script>`)
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,nodeIntegration:false}})
 const js=s=>w.webContents.executeJavaScript(s),wait=ms=>new Promise(r=>setTimeout(r,ms))
 await w.loadFile(fixture);for(let n=0;n<40&&!await js('window.ready===true');n++)await wait(50)
 const badge=()=>js("({text:document.querySelector('#scheduledChatBadge').textContent,hidden:document.querySelector('#scheduledChatBadge').hidden,title:document.querySelector('#scheduledChatBadge').title})")
 await wait(100);let b=await badge();assert.equal(b.hidden,false);assert.match(b.text,/через/);assert.doesNotMatch(b.text,/◷ 2 ·/);assert.match(b.title,/\d{2}\.\d{2}\.\d{4}/)
 const before=await js('calls');await wait(1200);assert.notEqual((await badge()).text,b.text);assert.equal(await js('calls'),before)
 await js("ctx.chatId='missing';panel.sync()");assert.equal((await badge()).hidden,true)
 await js("ctx.chatId='c1';ctx.profile='secondary';panel.sync()");await wait(100);assert.equal((await badge()).hidden,false)
 await js("ctx.profile='primary';panel.sync();rows=rows.filter(r=>r.profile==='secondary');event({kind:'scheduled:change'})");await wait(100);assert.equal((await badge()).hidden,true)
 await js("rows=[{...rows[0],profile:'primary',status:'waiting-limit'}];event({kind:'scheduled:change'})");await wait(100);b=await badge();assert.match(b.text,/Ожидает лимита/);assert.doesNotMatch(b.text,/через/)
 await js("rows[0].status='paused';event({kind:'scheduled:change'})");await wait(100);assert.match((await badge()).text,/Приостановлено/)
 await js("rows[0].status='planned';rows[0].trigger='quota';rows[0].resetAt=Date.now()+120000;event({kind:'scheduled:change'})");await wait(100);assert.match((await badge()).text,/до проверки/);assert.doesNotMatch((await badge()).text,/через/)
 await js("document.querySelector('#scheduledChatBadge').click()");await wait(100);assert.equal(await js("document.querySelector('.scheduled-dialog').open"),true)
 await js("document.querySelector('.scheduled-dialog').close();allowed=false;panel.sync()");assert.equal((await badge()).hidden,true)
 console.log('scheduled badge: exact local date/countdown, no polling, chat/profile scoping, event, waiting/paused/quota labels, click to existing details PASS')
 w.destroy();app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
