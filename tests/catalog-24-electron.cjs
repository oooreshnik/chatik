const fs=require('node:fs'),path=require('node:path')
module.exports=async({win,q,click,until,wait,ok,repo,sendPrompt,finishTask})=>{
 const before=process.env.QA24==='catalog-before'
 const dir=path.join(repo,'qa','catalog24',before?'before':'after')
 fs.mkdirSync(dir,{recursive:true})
 const key=keyCode=>{for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode})}
 const pointer=async selector=>{
  const point=await q(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`)
  for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...point,button:'left',clickCount:1})
  await wait(180)
 }
 const shot=async name=>{
  await wait(400)
  win.webContents.invalidate()
  fs.writeFileSync(path.join(dir,name+'.png'),(await win.webContents.capturePage()).toPNG())
  if(!before)ok(await q(`innerWidth===${name.startsWith('compact')?360:1280}&&['.mc-page','.mc-body','.mc-categories','.mc-toolbar'].every(s=>{const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1})`),name+' width')
 }
 await until("document.getElementById('ndWorkMode')?.options.length===29&&!document.getElementById('ndWorkMode').disabled",'catalog ready')
 win.setMinimumSize(360,580)
 win.setContentSize(1280,820)
 await wait(350)
 await q("document.querySelector('#prompt').value='Черновик для проверки';document.querySelector('#prompt').dispatchEvent(new Event('input',{bubbles:true}))")
 for(const size of ['compact','wide']){
  if(size==='compact'){
   await click('#compactWindow')
   await until("document.body.classList.contains('compact22')&&innerWidth<600",'compact')
   win.setContentSize(360,800)
   await wait(350)
  }else{
   await click('#compactWindow')
   await until("!document.body.classList.contains('compact22')",'restore')
   win.setContentSize(1280,820)
   await wait(350)
  }
  for(const theme of ['dark','light']){
   await click('#modeCatalogOpen')
   await until('document.querySelector(".mc-page[open] .mc-card")!==null','cards')
   await shot(size+'-'+theme)
   await pointer('.mc-filter:last-child')
   await shot(size+'-'+theme+'-favorites')
   if(before)await click('.mc-head .mc-back')
   else{
    ok(await q("document.activeElement.matches('.mc-filter:last-child')&&document.querySelector('.mc-count').textContent==='Показано 0 из 29'&&document.querySelector('.mc-empty').textContent.includes('избранном')"),'empty favorites and focus')
    await pointer('.mc-reset')
    ok(await q("document.activeElement.matches('.mc-search input')&&document.querySelectorAll('.mc-card').length===29"),'reset returns to search')
    if(theme==='dark'){
     key('Tab');await wait(150)
     ok(await q("document.activeElement.matches('.mc-filter:first-child')"),'Tab to first filter')
     if(size==='compact'){
      await pointer('.mc-category-select')
      await shot('compact-categories')
      key('Down');key('Enter');await wait(200)
     }else await pointer('.mc-category:nth-of-type(2)')
     ok(await q("document.querySelectorAll('.mc-card').length===3&&document.activeElement.matches('.mc-category-select,.mc-category')"),'category filter keeps focus')
     await pointer('.mc-favorite')
     await pointer('.mc-filter:last-child')
     ok(await q("document.querySelectorAll('.mc-card').length===1"),'one favorite')
     await pointer('.mc-favorite')
     ok(await q("document.activeElement.matches('.mc-reset')"),'last star removed')
     await pointer('.mc-reset')
     await q("(()=>{const query=document.querySelector('.mc-search input');query.value='Очень длинное русское название отсутствующей мастерской'.repeat(3);query.dispatchEvent(new Event('input'))})()")
     await shot(size+'-no-match')
     await pointer('.mc-reset')
    }
    key('Escape')
    await until("!document.querySelector('.mc-page').open",'Escape')
    ok(await q("document.querySelector('#prompt').value==='Черновик для проверки'"),'draft retained')
   }
   await wait(150)
   await click('#theme')
   await wait(250)
  }
 }
 if(before)return
 await q("document.querySelector('#access').value='read'")
 await sendPrompt('Покажи локальный пример')
 finishTask()
 await until("!!document.querySelector('#messages a[role=button]')",'preview link',4000)
 await click('#messages a[role=button]')
 const preview="!document.querySelector('#previewBox').hidden&&document.querySelector('#previewAddress').value.includes('gallery.html')"
 await until(preview,'local preview',4000)
 await q("document.querySelector('#prompt').value='Проверить пример';window.selectedChat=document.querySelector('#sessions .session.selected')?.textContent")
 await click('#modeCatalogOpen')
 await shot('wide-with-preview')
 key('Escape')
 await until("!document.querySelector('.mc-page').open",'back to preview')
 ok(await q(preview+"&&window.selectedChat&&document.querySelector('#sessions .session.selected')?.textContent===window.selectedChat&&document.querySelector('#prompt').value==='Проверить пример'"),'preview, chat and draft retained')
 // Mount the same component with a delayed loader, outside the app's synchronous manifest.
 const bundle=require('esbuild').buildSync({entryPoints:[path.join(repo,'renderer/mode-catalog-ui.mjs')],bundle:true,write:false,loader:{'.css':'empty'},format:'iife',globalName:'CatalogFixture',minify:true})
 const catalog=require('../main/mode-catalog.js').publicCatalog()
 await q(bundle.outputFiles[0].text+`
  document.querySelector('.mc-page').remove()
  let resolveCatalog
  const fixtureCatalog=CatalogFixture.mountModeCatalog({button:document.createElement('button'),getCatalog:()=>new Promise(resolve=>{resolveCatalog=resolve})})
  fixtureCatalog.open()
 `)
 await shot('wide-loading')
 ok(await q("document.querySelectorAll('.mc-placeholder').length===3&&!document.querySelector('.mc-card')&&getComputedStyle(document.querySelector('.mc-placeholder'),'::before').display==='block'"),'loading placeholders separate from cards')
 await q("resolveCatalog(null)")
 await until("!!document.querySelector('.mc-reset')",'failure')
 await shot('wide-failure')
 await pointer('.mc-reset')
 ok(await q("document.querySelector('.mc-body').getAttribute('aria-busy')==='true'"),'retry pending')
 await q('resolveCatalog('+JSON.stringify(catalog)+')')
 await until("!!document.querySelector('.mc-card-select')",'retry restored')
 ok(await q("!document.querySelector('.mc-body').hasAttribute('aria-busy')&&document.activeElement.matches('.mc-search input')"),'retry succeeds')
 await q('fixtureCatalog.clear()')
}
