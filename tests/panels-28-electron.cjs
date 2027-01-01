'use strict'
const fs=require('node:fs'),path=require('node:path')
module.exports=async({win,q,click,until,wait,ok,repo,packed,sendPrompt,finishTask})=>{
 const dir=path.join(repo,'qa','panels28',packed?'asar':'source')
 fs.mkdirSync(dir,{recursive:true})
 const key=keyCode=>{for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode})}
 const shot=async(name,selectors)=>{
  await wait(340)
  win.webContents.invalidate()
  fs.writeFileSync(path.join(dir,name+'.png'),(await win.webContents.capturePage()).toPNG())
  const overflow=await q(`[...document.querySelectorAll('${selectors}')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>n.className)`)
  ok(!overflow.length,name+' width '+overflow.join(','))
 }
 win.setMinimumSize(360,580)
 win.setContentSize(1280,820)
 await until("document.getElementById('ndWorkMode')?.options.length>=29&&!document.getElementById('ndWorkMode').disabled",'local Codex ready')
 await sendPrompt('Проверка панелей')
 await finishTask()
 await q("document.querySelector('#prompt').value='Мой черновик';document.querySelector('#prompt').dispatchEvent(new Event('input',{bubbles:true}))")
 for(const width of [1280,360]){
  if(width===360){
   await click('#compactWindow')
   await until("document.body.classList.contains('compact22')&&innerWidth<600",'compact')
   win.setContentSize(360,800)
   await wait(450)
  }
  for(const theme of ['dark','light']){
   const prefix=width+'-'+theme+'-'
   await click('#modeCatalogOpen')
   await until('!!document.querySelector(".mc-page[open] .mc-card")','cards',3000)
   await shot(prefix+'catalog','.mc-page,.mc-body,.mc-toolbar,.mc-categories,.mc-card')
   key('Down')
   await until("document.activeElement.matches('.mc-card-select')",'focus first result',2000)
   key('Escape')
   await until("!document.querySelector('.mc-page').open",'catalog back',1500)
   await click('#commandCenter')
   await until('!!document.querySelector(".command-center-dialog[open] .cc-cards section")','stats',3000)
   await shot(prefix+'center','.command-center-dialog,.ccd-host,.ccd,.cc-filters,.cc-cards,.nc-host')
   await click('.cc-jump button:last-child')
   await until("document.activeElement.matches('.ccd-legacy-heading')",'statistics shortcut',2000)
   await shot(prefix+'stats','.command-center-dialog,.cc-filters,.cc-cards,.cc-list')
   key('Escape')
   await until("!document.querySelector('.command-center-dialog').open",'center back',1500)
   await click('#windOpen')
   await until('!!document.querySelector(".wind[open] .wind-send:enabled")','windsurf ready',3000)
   await shot(prefix+'wind','.wind,.wind-top,.wind-foot,.wind-compose')
   await click('.wind-settings')
   key('Tab')
   await until("!!document.activeElement.closest('.wind-drawer')",'drawer focus',2000)
   await shot(prefix+'team','.wind-drawer,.wind-drawer section,.wind-drawer fieldset')
   key('Escape')
   await until("document.querySelector('.wind-drawer').hidden",'close team',1500)
   key('Escape')
   await until("!document.querySelector('.wind').open",'close Windsurf',1500)
   await until("!!document.querySelector('.goal-card')",'goal',2000)
   await click('.goal-card>summary')
   await shot(prefix+'goal','.recovery-cards,.goal-card,.goal-body')
   await click('.goal-card>summary')
   ok(await q("document.querySelector('#prompt').value==='Мой черновик'"),'Draft retained')
   await click('#theme');await wait(300)
  }
 }
}
