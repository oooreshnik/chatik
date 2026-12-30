const {app,BrowserWindow}=require('electron'),fs=require('fs')
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1170,height:800,webPreferences:{backgroundThrottling:false}})
 try{
  await w.loadFile(require('path').resolve('../../../outputs/Chatik/Gift.html'))
  const status=await w.webContents.executeJavaScript(`(async()=>{
   const $=id=>document.getElementById(id)
   const check=state=>{
    if(getComputedStyle($('helloRobot')).opacity!=='1')throw Error('Dim mascot at '+state)
    if(['success','checking'].includes(state)&&!$('helloRobot').disabled)throw Error('Expected locked controls')
    if($('gate').dataset.gift!==state)throw Error('Missing '+state)}
   const wait=t=>new Promise(r=>setTimeout(r,t))
   await wait(800)
   if(!document.querySelector('#giftArt svg path'))throw Error('Missing art')
   check('idle');$('helloRobot').click();check('tap')
   $('activation').focus();$('activation').value='1234';$('activation').dispatchEvent(new Event('input'));check('hide')
   await wait(1200)
   $('showKey').click();check('open')
   $('botLink').click();check('checking')
   await wait(1400);check('error')
   $('activateKey').click();await wait(1400);check('success')
   return 'pass'
  })()`)
  fs.writeFileSync('fixture-gifttest.log',status)
 }catch(e){fs.writeFileSync('fixture-gifttest.log',String(e))}finally{app.quit()}
})
