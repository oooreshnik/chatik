const fs=require('node:fs'),path=require('node:path')
module.exports=async({win,q,click,until,wait,ok,repo,packed})=>{
 const dir=path.join(repo,'qa',packed?'packed28':'source28')
 fs.mkdirSync(dir,{recursive:true})
 const key=async(keyCode,modifiers=[])=>{
  for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode,modifiers})
  await wait(140)
 }
 const shot=async(name,w,h)=>{
  if(w){
   win.setContentSize(w,h)
   await until('innerWidth==='+w,'viewport '+w)
  }
  await wait(500)
  fs.writeFileSync(path.join(dir,name+'.png'),(await win.webContents.capturePage()).toPNG())
  ok(await q("document.documentElement.scrollWidth<=innerWidth&&['composer','deck'].every(id=>{const el=document.getElementById(id);return el.scrollWidth<=el.clientWidth+1})"),name+' fits viewport')
 }
 await until("document.getElementById('ndWorkMode')?.options.length===29&&!document.getElementById('ndWorkMode').disabled",'catalog ready')
 win.setMinimumSize(360,580)
 await shot('desktop',1280,820)
 ok(await q("document.querySelector('#sessions').clientHeight>=150"),'chat history has room')
 ok(await q("document.querySelector('#access').clientWidth>=135"),'permission option has room')
 await key('P',['control','shift'])
 await until("document.querySelector('#actionPalette').open",'palette keyboard',2500)
 await shot('commands')
 await key('Down')
 ok(await q("document.querySelector('#actionResults [aria-selected=true]').id==='action-search'"),'ArrowDown')
 await key('Escape')
 await until("!document.querySelector('#actionPalette').open",'Escape')
 await shot('medium',980,760)
 await click('#theme')
 await shot('light',1280,820)
 await click('#theme')
 await shot('compact',360,760)
 ok(await q("document.querySelector('#routeLabel').clientWidth>0&&document.querySelector('#network').getBoundingClientRect().right<=innerWidth"),'visible route status at 360')
 await q("document.querySelector('#prompt').value='Сохранить черновик';document.querySelector('#prompt').dispatchEvent(new Event('input',{bubbles:true}))")
 await click('#quickActions')
 await until("document.querySelector('#actionPalette').open",'palette on narrow desktop',2000)
 await q("document.querySelector('.action-query input').value='верс';document.querySelector('.action-query input').dispatchEvent(new Event('input',{bubbles:true}))")
 await key('Enter')
 await until("!!document.querySelector('dialog[open]:not(#actionPalette)')",'run history',3000)
 await key('Escape')
 ok(await q("document.querySelector('#prompt').value==='Сохранить черновик'"),'palette preserves draft')
}