const fs=require('fs'),path=require('path')
module.exports=async({win,js,click,change,until,wait,check})=>{
 const lite=!!process.env.ND_LIGHT,dir=path.join(__dirname,'..','qa',process.env.AUDIT,lite?'lite':'pro')
 fs.mkdirSync(dir,{recursive:true})
 const report=[]
 async function shot(id){
  await wait(340);await win.webContents.capturePage();await wait(140)
  const pic=await win.webContents.capturePage()
  fs.writeFileSync(path.join(dir,id+'.png'),pic.toPNG())
  fs.writeFileSync(path.join(dir,id+'-sm.jpg'),pic.resize({width:640}).toJPEG(90))
  report.push(await js(`({id:'${id}',size:[innerWidth,innerHeight],theme:document.body.dataset.theme,open:[...document.querySelectorAll('dialog[open]')].map(e=>e.id||e.className),clips:[...document.querySelectorAll('dialog[open],dialog[open] button,.layout button,dialog[open] section')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+4).slice(0,12).map(n=>n.id||n.className||n.innerText.slice(0,25))})`))
  fs.writeFileSync(path.join(dir,'audit.json'),JSON.stringify(report,null,2))
 }
 const close=()=>js("document.querySelectorAll('dialog[open]').forEach(n=>n.close())")
 await until(()=>js("!document.getElementById('ndWorkMode').disabled"),'modes ready')
 if(!lite){await click('#mainCodexAction');await wait(240);await js("document.querySelector('#decisionOK')?.click()");await wait(500)}
 if(await js("document.body.dataset.theme!=='dark'"))await click('#theme')
 await shot('home')
 win.setSize(1020,640);await shot('compact')
 if(process.env.AUDIT!=='before'){
  const key=k=>js("document.querySelector('#agent').dispatchEvent(new KeyboardEvent('keydown',{key:'"+k+"',bubbles:true,cancelable:true}))")
  await click('#agent');await shot('model')
  if(lite){
   check(await js("document.querySelectorAll('.ndChoiceName small').length===3"),'server model costs')
   await key('End');await key('Enter')
   check(await js("document.querySelector('#agent').value==='helium'&&document.querySelector('#accessHint').textContent.includes('4')"),'keyboard and cost sync')
   await change('#agent','flash')
  }else await key('Escape')
  await click('#meters');await shot('limits');await close()
  await until(()=>js("!document.querySelector('#resourcesToggle').hidden"),'metrics mounted',20000)
  await click('#resourcesToggle');await until(()=>js("document.querySelector('#resourceApp').textContent.includes('PID')"),'app metrics',10000)
  await until(()=>js("document.querySelector('#resourceAgents').textContent.includes('Нет активных')"),'agent metrics',18000);await shot('resources');await js("document.querySelector('#resources').hidePopover()")
  await click('#theme');await shot('light-theme');await click('#theme')
 }
 for(const id of ['openSettings','alarmOpen','notificationOpen','commandCenter','downloadCenterOpen']){
  if(!await js("!!document.getElementById('"+id+"')&&!document.getElementById('"+id+"').hidden"))continue
  await click('#'+id);await shot(id)
  if(process.env.AUDIT!=='before'){
   if(id==='commandCenter'&&lite)check(await js("document.querySelector('.ccd-host').offsetHeight===0"),'Pro dispatcher absent')
   if(id==='downloadCenterOpen'&&!lite)check(await js("[...document.querySelectorAll('.dc-card-title h3')].some(h=>h.offsetWidth>100&&h.offsetHeight<80)"),'readable download titles')
  }
  await close()
 }
 await click('[data-page=design]');await shot('editor');await click('[data-page=code]')
 if(!lite){
  await change('#ndWorkMode','game');await wait(250);await js("document.querySelector('#decisionOK')?.click()");await wait(500);await shot('game')
 }else{
  await change('#prompt','Покажи пример интерфейса');await js("document.querySelector('#composer').requestSubmit()")
  await shot('progress');await wait(2050);await until(()=>js("document.querySelector('#messages').textContent.includes('Готово к просмотру')"),'lite result',30000);await shot('chat')
  if(process.env.AUDIT!=='before'){
   await change('#prompt','Ошибка');await js("document.querySelector('#composer').requestSubmit()")
   await until(()=>js("document.querySelector('#messages').textContent.includes('Проверка ошибки')"),'lite error',20000);await shot('error')
  }
 }
 win.setSize(1380,860);await shot('large')
 check(report.length>5,'captured voice-free desktop audit')
}
