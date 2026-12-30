'use strict'
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path')
const {createProjectSession}=require('./project-session')
const dolphin=require('./dolphin')
const filename=/^[\p{L}\d_-][\p{L}\d_ .-]{0,99}\.(html|css|js|mjs|jsx|tsx|ts|py|md|txt|json|sh|svg)$/u
function rooms({db,save,inform,authorized,proxy,appData,prepareLogin,dialog,win,record,runtime=require('./runtime')}){
 let pending,connected,codeInput,configured=false,preparing
 const active=()=>db().room
 const data=()=>({current:active().current,projects:active().projects})
 const event=(message,code=false)=>{if(authorized())inform({kind:'room',message,code})}
 function check(signal){
  if(!authorized()||signal.aborted||!active().enabled)throw Error('Сеанс завершён')
 }
 async function assistant(id,kind,request){
  const {signal,login,prompt}=request
  const upstream=proxy()
  if(!/^https?:\/\//.test(upstream))throw Error('Для помощника нужен HTTP-прокси')
  const launch=(_,argv)=>{
   check(signal)
   if(kind==='codex')argv=[...argv,'-c','features.shell_tool=false']
   const proc=runtime.launch({id,kind,argv,proxy:upstream})
   const abort=()=>{proc.stdin.end();proc.kill()}
   if(login)signal.addEventListener('abort',abort,{once:true})
   proc.on('close',()=>signal.removeEventListener('abort',abort))
   return proc
  }
  if(login){
   event('Открываем профиль браузера…')
   const showLogin=await prepareLogin()
   check(signal)
   const open=address=>{
    check(signal)
    if(proxy()!==upstream)throw Error('Прокси изменился')
    return showLogin(address,kind,signal)
   }
   if(kind==='codex'){
    await require('./codex').login({bin:'codex',launch,signal,device:true,progress:v=>event('Код для входа в браузере · '+v),open})
   }else{
    await new Promise((resolve,reject)=>{
     const p=launch('claude',['auth','login'])
     let output='',opened=false
     function read(chunk){
      if(opened)return
      output=(output+chunk).slice(-6000)
      const address=output.match(/https:\/\/[^\s\x1b]+(?=[\s\x1b])/)?.[0]
      if(!address||!dolphin.validLogin(address))return
      opened=true
      Promise.resolve().then(()=>open(address)).then(()=>{
       if(signal.aborted||p.exitCode!==null)return
       codeInput=v=>p.stdin.write(v+'\n')
       event('Вставьте одноразовый код из браузера, если его запросил Claude.',true)
      }).catch(()=>{p.kill();reject(Error('Не удалось открыть вход в браузере'))})
     }
     p.stdout.on('data',read);p.stderr.on('data',read)
     p.once('error',()=>reject(Error('Не удалось запустить Claude')))
     p.once('close',status=>status===0?resolve():reject(Error('Claude не подтвердил вход. Проверьте браузер и прокси.')))
    })
   }
   return 'Вход подтверждён для этого проекта.'
  }
  const signed=await new Promise(resolve=>{
   const args=kind==='claude'?['auth','status','--json']:['login','status']
   const p=runtime.launch({id,kind,argv:args})
   let out=''
   const cancel=()=>p.kill()
   const timer=setTimeout(cancel,16000)
   signal.addEventListener('abort',cancel,{once:true})
   p.stdin.end();p.stderr.resume()
   p.stdout.on('data',d=>{if(out.length<16000)out+=d})
   p.once('error',()=>resolve(false))
   p.once('close',code=>{
    clearTimeout(timer);signal.removeEventListener('abort',cancel)
    try{resolve(code===0&&(kind==='codex'||JSON.parse(out).loggedIn===true))}catch{resolve(false)}
   })
  })
  check(signal)
  if(!signed)throw Error('Сначала нажмите «Войти в '+(kind==='claude'?'Claude Code':'Codex')+'» в этом проекте.')
  let text='',tokens
  const emit=e=>{
   if(signal.aborted||!authorized()||active()?.current!==id)return
   if(e.kind==='text'){
    const value=e.value.slice(0,120000-text.length)
    text+=value
    if(request.turn&&value)inform({kind:'roomDelta',id,turn:request.turn,value})
   }
   if(e.kind==='tool'&&request.turn)inform({kind:'roomTool',id,turn:request.turn,value:e.value,toolId:e.toolId})
   if(e.kind==='tokens')tokens=e
  }
  const opts={bin:kind,cwd:'/work',env:{},prompt,launch,emit,model:'auto',usageOnly:true,proposal:true,ephemeral:true}
  const job=kind==='claude'?require('./engine').start(opts):require('./agents').codex(opts)
  const halt=()=>job.stop()
  if(signal.aborted)halt();else signal.addEventListener('abort',halt,{once:true})
  const error=await job.done.finally(()=>signal.removeEventListener('abort',halt))
  check(signal)
  record(kind,tokens);save()
  if(error||!text)throw Error('Нет ответа. Проверьте вход в среде проекта, прокси и доступ к модели.')
  return text
 }
 const session=createProjectSession({async attach(id){
  const projectId=id
  return {projectId,ready:async()=>authorized()&&active().enabled&&await runtime.installed(),
   detach:()=>{},
   async perform(kind,req){
    check(req.signal)
    if(kind==='claude'||kind==='codex'){
     try{return {value:await assistant(id,kind,req)}}
     catch(error){if(req.signal.aborted)throw error;return {problem:error.message}}
    }
    return runtime.run({kind,id,request:req.request,text:req.text},req.signal)
   }}
 }})
 async function connect(signal){
  connected=null
  if(!configured){
   // Leaving during the first installation detaches this view. Never interrupt a WSL import.
   preparing??=runtime.configure(message=>{if(active()?.enabled&&pending)event(message+'…')},proxy).finally(()=>{preparing=null})
   let cancel
   const stopped=new Promise((_,reject)=>{cancel=()=>reject(Error('Остановлено'));signal.addEventListener('abort',cancel,{once:true})})
   try{await Promise.race([preparing,stopped]);configured=true}
   finally{signal.removeEventListener('abort',cancel)}
  }
  check(signal)
  const id=active().current
  if(!active().projects.some(x=>x.id===id))throw Error('Откройте проект')
  const ticket=await session.open(id)
  const result=await session.run(ticket,'terminal',{signal,text:'test "$(id -u)" = 1000 && test "$PWD" = /work && test ! -e /mnt/c && test ! -e /var/lib/nestdesk && test "$(grep -c : /proc/net/dev)" = 1 && grep -q lo: /proc/net/dev && echo ND_OK'})
  if(result.code!==0||result.text.trim()!=='ND_OK')throw Error('Среда не прошла проверку запуска')
  check(signal)
  connected=ticket
  return data()
 }
 function stop(){pending?.abort();codeInput=null;connected=null}
 async function handle(op,a){
  if(!authorized())throw Error('Войдите снова')
  if(op==='stop'){pending?.abort();return}
  if(op==='code'){
   if(!codeInput||typeof a.code!=='string'||!/^[\w.#~-]{5,2048}$/.test(a.code))throw Error('Проверьте код из браузера')
   codeInput(a.code);codeInput=null;return
  }
  if(pending)throw Error('Дождитесь завершения операции')
  const ctrl=pending=new AbortController()
  const {signal}=ctrl
  const timer=setTimeout(()=>ctrl.abort(),op==='init'?720000:600000)
  try{
   if(op==='enter'){
    if(!active()){
     const id=crypto.randomUUID()
     db().room={current:id,projects:[{id,name:'Мой проект'}]}
    }
    active().enabled=true
    save()
    return data()
   }
   if(!active()?.enabled)throw Error('Откройте среду проекта')
   if(op==='exit'){
    connected=null;await session.close()
    active().enabled=false
    try{save()}catch(error){active().enabled=true;throw Error('Не удалось сохранить режим. Подключите среду заново.')}
    return
   }
   if(op==='init'){configured=false;return await connect(signal)}
   if(a.id!==active().current||!connected||a.id!==connected.id)throw Error('Подключите среду заново')
   const ticket=connected
   if(op==='switch'||op==='new'){
    let id=a.next
    if(op==='new'){
     const name=typeof a.name==='string'?a.name.trim():''
     if(!name||name.length>48||active().projects.some(x=>x.name===name)||active().projects.length>=50)throw Error('Укажите новое имя проекта. Лимит — 50 проектов.')
     id=crypto.randomUUID()
     active().projects.push({id,name})
    }
    if(!active().projects.some(x=>x.id===id))throw Error('Проект недоступен')
    active().current=id;save()
    return await connect(signal)
   }
   const run=(target,req)=>session.run(ticket,target,{...req,signal})
   const edit=request=>run('editor',{request})
   if(op==='list')return await edit({action:'list'})
   if(op==='execute'||op==='syntax'){
    if(typeof a.file!=='string'||!filename.test(a.file)||!/[.](py|js|mjs)$/.test(a.file))throw Error('Выберите файл Python или JavaScript')
    const text=await edit({action:'read',file:a.file})
    if(text!==a.text)throw Error('Файл изменился. Откройте его заново.')
    if(op==='syntax'){
     if(!a.file.endsWith('.py'))throw Error('Для проверки нужен файл Python')
     const runner='python3 -I -B -c "import sys; p=sys.argv[1]; compile(open(p,\'rb\').read(),p,\'exec\')"'
     return await run('terminal',{text:runner+" './"+a.file+"'"})
    }
    const tool=a.file.endsWith('.py')?'python3 -I -B':'node'
    return await run('terminal',{text:tool+" './"+a.file+"'"})
   }
   if(op==='terminal'){
    if(typeof a.text!=='string'||!a.text.trim()||a.text.length>12000||a.text.includes('\0'))throw Error('Проверьте команду')
    return await run('terminal',{text:a.text})
   }
   if(op==='login'||op==='ask'||op==='site'||op==='script'){
    session.select(ticket,a.provider)
    if(op!=='login'&&(typeof a.prompt!=='string'||!a.prompt.trim()||Buffer.byteLength(a.prompt)>108000))throw Error('Введите запрос до 108 КБ')
    const prompt=op==='site'?[
     'Создай одну завершённую адаптивную страницу по заданию. Верни только полный HTML-документ с тегами html, head, body и встроенным CSS.',
     'Текст по умолчанию на русском. Сделай оригинальный дизайн для мобильного и большого экрана. Графика средствами CSS.',
     'Без скриптов, внешних ресурсов, импортов, изображений, ссылок на сайты и форм. Не добавляй инструкции по запуску. Лимит 48 КБ.',
     'Задание пользователя',a.prompt
    ].join('\n'):op==='script'?[
     'Создай одну самостоятельную программу Python 3 под Linux, используя только стандартную библиотеку.',
     'Входные данные задай как пример внутри файла. Используй print для результата. Нет сети, GUI и интерактивного ввода.',
     'Верни только код без пояснений, без Markdown. Не изменяй существующие файлы. Лимит 48 КБ.',
     'Задание пользователя',a.prompt
    ].join('\n'):a.prompt
    const result=await run(a.provider,{login:op==='login',prompt,turn:op==='ask'&&typeof a.turn==='string'?a.turn.slice(0,64):null})
    check(signal)
    if(result.problem)throw Error(result.problem)
    return result.value
   }
   if(op==='import'){
    const result=await dialog.showOpenDialog(win(),{title:'Открыть текст как черновик в среде',properties:['openFile']})
    check(signal)
    if(result.canceled)return
    const f=result.filePaths[0],file=path.basename(f),s=fs.lstatSync(f)
    if(!filename.test(file)||!s.isFile()||s.nlink!==1||s.size>96000)throw Error('Выберите текстовый файл до 96 КБ без ссылок')
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(f))
    if(text.includes('\0'))throw Error('Двоичный файл недоступен')
    return {file,text}
   }
   if(typeof a.file!=='string'||!filename.test(a.file))throw Error('Нужно короткое имя файла с расширением, без каталогов')
   if(op==='read')return await edit({action:'read',file:a.file})
   if(typeof a.text!=='string'||Buffer.byteLength(a.text)>96000||a.text.includes('\0'))throw Error('Нужен текст до 96 КБ')
   if(op==='export'){
    const out=await dialog.showSaveDialog(win(),{title:'Экспорт из среды на компьютер',defaultPath:a.file})
    check(signal)
    if(out.canceled)return false
    fs.writeFileSync(out.filePath,a.text,{flag:'wx'})
    return true
   }
   if(op==='write'){
    if((a.existing===true&&await edit({action:'read',file:a.file})!==a.before)||(a.existing!==true&&(await edit({action:'list'})).includes(a.file)))throw Error('Файл уже существует или изменён. Откройте его заново.')
    return await edit({action:'write',file:a.file,text:a.text,existing:a.existing===true})
   }
   throw Error('Нет такой операции')
  }catch(e){
   if(signal.aborted)throw Error('Остановлено. Подключите среду снова.')
   if(/заново|потеряна|не прошла проверку|не ответила/.test(e.message))configured=false
   throw e
  }finally{clearTimeout(timer);pending=null;codeInput=null}
 }
 return {handle,stop,busy:()=>!!pending}
}
module.exports={rooms,filename}
