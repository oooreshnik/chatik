const fs=require('node:fs'),path=require('node:path')
module.exports=async({win,q,click,until,wait,ok,repo,packed})=>{
 const before=process.env.QA24==='wind-before'
 const dir=path.join(repo,'qa','windsurf24',packed?'asar':before?'before':'after')
 fs.mkdirSync(dir,{recursive:true})
 const key=keyCode=>{for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode})}
 const shot=async label=>{
  await wait(480)
  win.webContents.invalidate()
  fs.writeFileSync(path.join(dir,label+'.png'),(await win.webContents.capturePage()).toPNG())
  const clipped=await q(`[...document.querySelectorAll('#assistantLiveDialog,.al-head,.al-body,.al-scene,.al-foot,.al-panel,.al-fields,.al-subhead,.al-intro,.al-dispatch-consent,.assistant-live-controls')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>n.className)`)
  if(before)console.log(label,clipped)
  else ok(!clipped.length,label+' width '+clipped.join(','))
 }
 win.setMinimumSize(360,580)
 win.setContentSize(1280,820)
 await wait(400)
 await q("document.querySelector('#prompt').value='Черновик WindSurf';document.querySelector('#prompt').dispatchEvent(new Event('input',{bubbles:true}))")
 for(const size of ['wide','compact']){
  if(size==='compact'){
   await click('#compactWindow')
   await until("document.body.classList.contains('compact22')&&innerWidth<600",'compact')
   win.setContentSize(360,800)
   await wait(450)
  }
  for(const theme of ['dark','light']){
   await click('#assistantLiveButton')
   await until("!!document.querySelector('#assistantLiveDialog[open] .al-setup:not([hidden]):enabled')",'voice setup',4000)
   if(await q("document.querySelector('#assistantLiveDialog').hasAttribute('data-mini')"))await click('.al-mini')
   await shot(size+'-'+theme)
   if(!before)ok(await q("document.querySelector('#alTitle').textContent.includes('Голосовой Чатик')&&document.querySelector('#assistantLiveDialog').dataset.phase==='idle'&&document.querySelector('.al-foot').textContent.includes('Google')"),'Gemini Live opens without recording')
   key('Tab');await wait(150)
   ok(await q("!!document.activeElement.closest('#assistantLiveDialog')"),'Tab in voice')
   await click('.al-settings')
   await shot(size+'-'+theme+'-settings')
   key('Escape');await until("document.querySelector('#alConfig').hidden",'back to voice',2000)
   key('Escape');await until("!document.querySelector('#assistantLiveDialog').open",'close voice',2000)
   ok(await q("document.querySelector('#prompt').value==='Черновик WindSurf'"),'draft retained')
   await click('#theme');await wait(300)
  }
 }
}
