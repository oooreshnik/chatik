const fs=require('node:fs'),path=require('node:path')
module.exports=async({win,q,click,until,wait,ok,repo,packed,showLogin})=>{
 const dir=path.join(repo,'qa',packed?'packed281':'source281')
 fs.mkdirSync(dir,{recursive:true})
 win.setMinimumSize(360,580)
 const shot=async(name,width=1280)=>{
  win.setContentSize(width,800)
  await until('innerWidth==='+width,'viewport '+width)
  await wait(490)
  fs.writeFileSync(path.join(dir,name+'.png'),(await win.webContents.capturePage()).toPNG())
  ok(await q("document.documentElement.scrollWidth<=innerWidth"),name+' fits '+width)
 }
 await until("!document.querySelector('#startup').hidden&&!!document.querySelector('#startupRobot svg')",'splash')
 await shot('startup')
 ok(await q("document.querySelector('#startup h1').textContent==='Привет, я ЧатикGPT!'"),'joined greeting')
 const phrase="document.querySelector('#startupPhrase').textContent"
 const first=await q(phrase)
 await click('#helloRobot')
 const second=await q(phrase)
 ok(first&&second&&first!==second,'mascot changes the loading line')
 await until(phrase+'!=='+JSON.stringify(second),'automatic phrase change',4500)
 ok(await q("document.querySelector('#startupStatus').textContent.length>0"),'actual status retained')
 const dev=win.webContents.debugger
 dev.attach('1.3')
 try{
  await dev.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
  await until("matchMedia('(prefers-reduced-motion: reduce)').matches",'reduced motion')
  const paused=await q(phrase)
  await wait(2900)
  ok(paused===await q(phrase),'reduced motion pauses phrase changes')
  ok(await q("document.querySelector('#startup').dataset.phase==='slow'"),'slow validation stays visible')
 }finally{dev.detach()}
 await shot('startup-small',360)
 showLogin()
 await until("document.querySelector('#startup').hidden&&!document.querySelector('#gate').hidden",'login')
 await wait(720)
 await shot('login-small',360)
 ok(await q("!!document.querySelector('#notice').textContent"),'validation error remains visible')
 await q("document.querySelector('#activation').focus();document.querySelector('#activation').blur()")
 await shot('login')
 ok(await q("document.querySelector('#giftTitle').textContent.includes('ЧатикGPT')"),'login greeting')
}
