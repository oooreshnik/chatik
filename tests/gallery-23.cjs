const {app,BrowserWindow,session}=require('electron')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'chatik-qa-gallery-')))
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-gpu')
app.commandLine.appendSwitch('force-device-scale-factor','1')
setTimeout(()=>{console.error('timeout');app.exit(2)},150000).unref()
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true}))
 const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,sandbox:true,contextIsolation:true,nodeIntegration:false}})
 w.webContents.on('console-message',(_,level,text)=>{if(level>=2)console.log(text.slice(0,120))})
 await w.loadFile(path.resolve(__dirname,'../index.html'))
 const q=s=>w.webContents.executeJavaScript(s)
 for(const width of [1280,360]){
  w.setContentSize(width,820)
  await new Promise(resolve=>setTimeout(resolve,300))
  assert.equal(await q('innerWidth'),width)
  const count=await q(`(async()=>{
   let count=0
   for(const btn of document.querySelectorAll('nav button')){
    btn.click()
    for(const action of document.getElementById('switch').hidden?[null]:document.querySelectorAll('#switch button')){
     action?.click()
     await document.getElementById('shot').decode()
     if(document.documentElement.scrollWidth>innerWidth)throw Error('overflow')
     document.querySelector('#zoom').click()
     if(!document.querySelector('dialog').open)throw Error('zoom')
     document.querySelector('dialog button').click()
     count++
    }
   }
   return count
  })()`)
  assert.equal(count,15)
  console.log('PASS',width,count)
 }
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
