const fs=require('node:fs'),path=require('node:path')
module.exports=async({win,q,click,until,wait,ok,repo,packed})=>{
 const out=path.join(repo,'qa','dialogs28')
 fs.mkdirSync(out,{recursive:true})
 const capture=async name=>{
   await q("Promise.all(document.getAnimations().filter(a=>a.animationName==='sheet-in').map(a=>a.finished.catch(()=>{})))")
   await wait(340)
   const image=await win.webContents.capturePage()
   fs.writeFileSync(path.join(out,name+(packed?'-asar':'')+'.png'),image.toPNG())
 }
 const key=async keyCode=>{
  for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode})
  await wait(125)
 }
 const focused=id=>q('document.activeElement.id==='+JSON.stringify(id))
 const open=async(id,trigger)=>{
  await click('#'+trigger)
  await until('document.querySelector("#'+id+'").open',id,2800)
  await wait(150)
 }
 const fit=async id=>{
  const data=await q(`(()=>{const d=document.getElementById('${id}'),box=d.getBoundingClientRect(),scroll=d.querySelector('.settings-content')||d
   return {w:innerWidth,l:box.left,r:box.right,t:box.top,b:box.bottom,h:innerHeight,x:scroll.scrollWidth-scroll.clientWidth}})()`)
  ok(data.l>=0&&data.r<=data.w+1&&data.t>=0&&data.b<=data.h+1&&data.x<=1,id+' fit '+JSON.stringify(data))
 }
 const resize=async(width,height)=>{
  if(win.isMaximized())win.unmaximize()
  win.setMinimumSize(320,400)
  win.setContentSize(width,height)
  await until('innerWidth==='+width,'actual viewport '+width,5000)
  await wait(250)
 }
 await resize(1280,840)
 await q('document.getElementById("prompt").focus()')
 await open('settings','openSettings')
 await capture('account')
 await fit('settings')
 ok(await focused('prefs-account'),'focus selected tab')
 await key('Home')
 ok(await focused('prefs-appearance'),'Home moves to appearance')
 await capture('appearance')
 await key('Down')
 ok(await focused('prefs-models'),'keyboard tab activation')
 await key('Tab')
 ok(await q("!!document.activeElement.closest('.settings-content')"),'Tab into selected page')
 await key('Escape')
 ok(await focused('prompt'),'Escape restores focus')
 await open('limits','meters')
 await capture('limits')
 await fit('limits')
 ok(await q("!!document.querySelector('#bars [data-countdown]') && !!document.querySelector('#bars .unknown')"),'reset countdown and unknown quota')
 await key('Escape')
 await open('githubPanel','githubOpen')
 await capture('github')
 await fit('githubPanel')
 ok(await focused('githubUrl'),'repository URL gets focus')
 await key('Escape')
 await open('finder','search')
 await capture('finder')
 await fit('finder')
 ok(await focused('query'),'search gets focus')
 if(await q('!!document.querySelector("#results button")')){
  await key('Down')
  ok(await q('!!document.activeElement.closest("#results")'),'keyboard search results')
 }
 await key('Escape')
 const ask=async(name,input,id)=>{
   win.webContents.send('work:event',{kind:'ask',name,input,id,root:'C:/Projects/Notes'})
   await until('document.getElementById("permission").open','request',3000)
   await wait(120)
 }
 await ask('Codex · Выполнение команды',{cwd:'C:/Projects/Notes',command:'npm run test',reason:'Проверить изменения локально'},'sample-command')
 await capture('permission')
 await fit('permission')
 ok(await focused('deny'),'deny has initial focus')
 await key('Escape')
 ok(await q('!document.getElementById("permission").open'),'Escape declines')
 for(const [name,input,id] of [
  ['Codex · Разрешение на запись',{changes:[{path:'note.txt',kind:{type:'delete'}}]},'delete'],
  ['Read',{file_path:'<b>notes</b>.md'},'sensitive'],
  ['Unknown',{},'unclassified']
 ]){
  await ask(name,input,id)
  ok(await q('!document.querySelector("#permissionFacts b")'),'request fields rendered as text')
  if(id!=='sensitive')ok(await q('document.getElementById("permissionDetails").open'),'details expanded '+id)
  await click('#deny')
 }
 for(const width of [980,360]){
   await resize(width,720)
   await open('settings','openSettings')
   for(const tab of ['appearance','models','voice','files','about','account']){
    await click('[data-settings-tab='+tab+']')
    await wait(150)
    await fit('settings')
    if(tab==='account'||tab==='appearance')await capture(tab+'-'+width)
   }
   await click('#closeSettings')
   for(const [name,trigger] of [['limits','meters'],['githubPanel','githubOpen'],['finder','search']]){
    await open(name,trigger)
    await fit(name)
    if(width===360)await capture(name+'-'+width)
    await key('Escape')
   }
 }
 await ask('Bash',{command:'rm example.txt'},'destructive')
 await capture('permission-360')
 await fit('permission')
 await click('#deny')
 console.log('DIALOGS28 PASS')
}
