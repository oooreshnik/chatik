const fs=require('node:fs'),path=require('node:path')
module.exports=async({win,q,click,until,wait,ok,repo,sendPrompt,finishTask})=>{
 const after=process.env.QA24==='after',dir=path.join(repo,'qa',after?'after24':'before24')
 fs.mkdirSync(dir,{recursive:true})
 const shot=async name=>{
  await wait(550)
  const image=await win.webContents.capturePage()
  fs.writeFileSync(path.join(dir,name+'.png'),image.toPNG())
  console.log(name,await q('[innerWidth,document.body.dataset.theme,document.documentElement.scrollWidth,document.querySelector("#composer").scrollWidth,document.querySelector(".ambienceGlow").dataset.state]'))
 }
 await until("document.getElementById('ndWorkMode')?.options.length===29&&!document.getElementById('ndWorkMode').disabled",'catalog ready')
 win.setMinimumSize(360,580)
 win.setContentSize(1280,820)
 await shot('desktop')
 await click('#collapse')
 await shot('rail')
 if(after)ok(await q("['brandVoiceOpen','collapse','openOffice','commandCenter','notificationOpen','cloudChat'].every(id=>{const el=document.getElementById(id),r=el.getBoundingClientRect();return r.width>0&&Math.abs(r.left+r.width/2-document.getElementById('rail').clientWidth/2)<2})"),'centered dock')
 await click('#collapse')
 await until("!document.querySelector('.layout').classList.contains('noleft')",'rail restored')
 await q("document.querySelector('#access').value='read'")
 if(after){
  await click('#openSettings')
  await until("document.getElementById('settings').open",'settings')
  await click('[data-settings-tab=appearance]')
  await q("document.getElementById('pixelMotion').focus()")
  const key=keyCode=>{for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode})}
  key('Tab')
  await wait(140)
  ok(await q("document.activeElement.id!=='pixelMotion'&&document.getElementById('settings').contains(document.activeElement)"),'Tab stays in settings')
  await q("document.getElementById('pixelMotion').value='winter';document.getElementById('pixelMotion').dispatchEvent(new Event('change',{bubbles:true}))")
  key('Escape')
  await until("!document.getElementById('settings').open",'Escape')
  await shot('winter')
  await q("document.getElementById('pixelMotion').value='live';document.getElementById('pixelMotion').dispatchEvent(new Event('change',{bubbles:true}))")
 }
 await sendPrompt('Проверь описание проекта и кратко расскажи о нём.')
 await until("!!document.querySelector('.nd-activity-strip:not([hidden])')",'activity strip')
 await shot('working')
 if(after){
  ok(await q("!document.querySelector('.rc-contract')"),'no speculative artifact')
  ok(await q("document.querySelector('#prompt').placeholder.includes('уточнение')"),'active task keeps steer hint after sidebar refresh')
  ok(await q("getComputedStyle(document.querySelector('.lw-summary')).borderLeftColor===getComputedStyle(document.querySelector('.nd-activity-strip #activity'),'::before').backgroundColor"),'same activity accent')
  const stats=await q("new Promise(resolve=>{let frames=0,draws=0;const ctx=document.querySelector('#code>.ambienceRaster').getContext('2d'),draw=ctx.drawImage,start=performance.now();ctx.drawImage=function(...args){draws++;return draw.apply(this,args)};function sample(t){frames++;if(t-start<2000)return requestAnimationFrame(sample);delete ctx.drawImage;resolve({fps:Math.round(1000*frames/(t-start)),raster:Math.round(1000*draws/(t-start))})}requestAnimationFrame(sample)})")
  const proc=require('electron').app.getAppMetrics().find(p=>p.pid===win.webContents.getOSProcessId())
  console.log('Windows renderer',stats,'working set MiB',Math.round(proc.memory.workingSetSize/1024),'cpu percent',proc.cpu.percentCPUUsage)
 }
 await click('#theme')
 await shot('light')
 await click('#compactWindow')
 await until("document.body.classList.contains('compact22')&&innerWidth<600",'compact')
 win.setContentSize(360,800)
 await shot('compact-light')
 await click('#theme')
 await shot('compact-dark')
 if(after){
  ok(await q("document.querySelector('#quickSkill').getBoundingClientRect().width>=28&&document.querySelector('#quickSkill').getAttribute('aria-label')&&document.querySelector('#quickSkill').textContent.trim()===''"),'accessible skills icon')
  const wc=win.webContents
  wc.debugger.attach('1.3')
  try{
   await wc.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
   await wait(300)
   ok(await q("new Promise(resolve=>{const ctx=document.querySelector('#code>.ambienceRaster').getContext('2d'),draw=ctx.drawImage;let n=0;ctx.drawImage=function(...a){n++;return draw.apply(this,a)};setTimeout(()=>{delete ctx.drawImage;resolve(n===0&&matchMedia('(prefers-reduced-motion: reduce)').matches)},400)})"),'reduced motion stops raster')
  }finally{wc.debugger.detach()}
 }
 ok(await q("innerWidth===360&&document.documentElement.scrollWidth<=360&&document.getElementById('composer').scrollWidth<=360"),'360 width')
 finishTask()
 await until("!!document.querySelector('.nd-activity-strip[hidden]')",'finished')
 await shot('done')
}
