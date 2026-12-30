// Explicit pilot run only. Independent user data and synthetic prompt, no project access.
const {app}=require('electron'),fs=require('fs'),path=require('path')
if(!process.env.CHATIK_PILOT_FILE)throw Error('Missing local test license')
const dir=fs.mkdtempSync(path.join(app.getPath('temp'),'chatik-pilot-'))
app.setPath('userData',dir)
app.setPath('documents',dir)
const root=path.resolve(__dirname,'..')
const wait=n=>new Promise(r=>setTimeout(r,n))
const report={}
const record=()=>fs.writeFileSync(path.join(root,'fixture-live.json'),JSON.stringify(report))
app.once('browser-window-created',(_,win)=>{
 win.hide()
 win.webContents.once('did-finish-load',async()=>{
  const js=s=>win.webContents.executeJavaScript(s)
  async function until(code,ms=20000){
   const t=Date.now()
   while(Date.now()-t<ms){if(await js(code))return;await wait(250)}
   throw Error('timeout')
  }
  try{
   await wait(1100)
   const k=fs.readFileSync(process.env.CHATIK_PILOT_FILE,'utf8').trim()
   if(!/^LITE-[A-F0-9]{32}$/.test(k))throw Error('wrong license')
   await js("document.querySelector('#activation').value="+JSON.stringify(k)+";document.querySelector('#activate').requestSubmit()")
   await until("document.body.classList.contains('managed')&&!document.querySelector('.layout').hidden",32000)
   report.login=true;record()
   const usage=await js("window.nest.call('light:usage',{}).then(d=>d.usage.today)")
   report.before=usage;record()
   await js("document.querySelector('#prompt').value='Сделай 3д модель яблока на веб странице';document.querySelector('#composer').requestSubmit()")
   await until("document.querySelector('#messages .assistant .lightSave')!==null",74500)
   report.answer=true
   await until("document.querySelector('#preview').srcdoc.length>200 && !document.querySelector('#previewBox').hidden",7000)
   report.preview=true
   const html=path.join(dir,'NestDesk Projects','index.html')
   if(fs.existsSync(html))fs.copyFileSync(html,path.resolve(root,'../../../outputs/Chatik/Apple.html'))
   report.after=await js("window.nest.call('light:usage',{}).then(d=>d.usage.today)")
   await wait(450)
   fs.writeFileSync(path.join(root,'fixture-live-light.png'),(await win.webContents.capturePage()).toPNG())
   report.pass=report.after===report.before+1
  }catch(e){
   report.error=String(e.message).replace(/(LITE-|sk-)[\w-]+/ig,'[hidden]').slice(0,180)
   report.notice=await js("document.querySelector('#notice').textContent.slice(0,120)")
  }finally{record();app.exit(report.pass?0:1)}
 })
})
require(path.join(root,process.env.CHECK_ASAR?'release-172-final/win-unpacked/resources/app.asar/main/main.js':'main/main.js'))
