'use strict'
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),crypto=require('node:crypto')
const {spawn}=require('node:child_process'),{windowsOwner,tunnel}=require('./browser-proxy')
const {region,switches,configure}=require('./region')
const {validLogin,validCodex}=require('./dolphin')
const pages={bot:'https://t.me/nestdesk_bot',guide:'https://nd.start-don.ru/guide',chatgpt:'https://chatgpt.com/',claude:'https://claude.ai/',ip:'https://browserleaks.com/ip'}
function executable(){
 if(process.platform!=='win32')throw Error('Nest Browser доступен в Windows')
 for(const [name,rel] of [['Chrome','Google/Chrome/Application/chrome.exe'],['Edge','Microsoft/Edge/Application/msedge.exe']])
  for(const dir of [process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA]){
   if(dir&&fs.existsSync(path.join(dir,rel)))return {name,bin:path.join(dir,rel)}
  }
 throw Error('Установите Chrome или Microsoft Edge')
}
function profile(base,key,name){
 if(!key)throw Error('Нужна подписка')
 return path.join(base,'browser-profiles',crypto.createHash('sha256').update('nest-browser-v1:'+key).digest('hex').slice(0,32),name)
}
function args(dir,port,url){
 return ['--user-data-dir='+dir,'--proxy-server=http://127.0.0.1:'+port,'--proxy-bypass-list=<-loopback>;localhost;127.0.0.1;[::1]','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--no-first-run','--no-default-browser-check','--disable-background-mode','--disable-sync','--disable-quic','--force-webrtc-ip-handling-policy=disable_non_proxied_udp','--disable-extensions','--disable-background-networking','--disable-features=msEdgeFirstRunExperience,msEdgeStartupBoost',url]
}
function launch(bin,argv){
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/(proxy|^nest|^openai|^anthropic|^codex|^claude|token|password|secret|api_key)/i.test(k)))
 return spawn(bin,argv,{env,stdio:argv.includes('--remote-debugging-pipe')?['ignore','ignore','ignore','pipe','pipe']:'ignore',shell:false})
}
function browser({base,settings,proxy,authorized,profileInfo,protect=require('./guard').prepare,allowInternal=()=>false}){
 let active,epoch=0,lock=Promise.resolve()
 function stop(){epoch++;const prev=active;active=null;prev?.link.stop();prev?.control?.close()}
 function status(){
  let engine=''
  try{engine=executable().name}catch{}
  return {engine,running:!!active,region:active?.region,...active?.link.status()}
 }
 async function start(url,signal,stamp,internal=false,remembered){
  if(stamp!==epoch)throw Error('Сеанс прерван')
  signal?.throwIfAborted()
  const {name,bin}=executable(),key=settings().licenseKey,p=proxy()
  if(!authorized()||!key||!p)throw Error('Проверьте подписку')
  const dir=profile(fs.realpathSync.native(base),key,name),valid=()=>authorized()&&proxy()===p
  if(active&&!active.valid())stop()
  if(active?.link.status().paused)throw Error('Возобновите сеть в разделе «Браузер»')
  if(!active){
   fs.mkdirSync(dir,{recursive:true})
   if(fs.realpathSync.native(dir).toLowerCase()!==dir.toLowerCase())throw Error('Недопустимый каталог профиля')
   const session={valid,region:region(profileInfo()),internalTargets:new Set()}
   const secured=await protect(bin)
   signal?.throwIfAborted()
   if(stamp!==epoch||!valid())throw Error('Сеанс прерван')
   const link=session.link=await tunnel(p,windowsOwner(()=>session.child?.exitCode===null?session.child.pid:null),valid)
   if(stamp!==epoch||!valid()||signal?.aborted){link.stop();throw Error('Сеанс прерван')}
   active=session
   let child
   try{child=session.child=launch(secured,[...switches(session.region),...args(dir,link.port,'about:blank')])}
   catch{stop();throw Error('Не удалось запустить рабочий профиль')}
   const end=()=>{if(active===session)stop()}
   child.once('error',end);child.once('exit',end)
   try{
    session.control=configure(child,session.region,end)
    await session.control.ready()
   }catch{end();throw Error('Не удалось настроить регион. Закройте окна рабочего профиля и повторите запуск.')}
  }
  signal?.throwIfAborted()
  if(stamp!==epoch||!valid()||!active)throw Error('Сеанс изменился')
  let targetId
  if(internal&&remembered&&active.internalTargets.has(remembered))try{await active.control.rpc('Target.activateTarget',{targetId:remembered});targetId=remembered}catch{active.internalTargets.delete(remembered)}
  if(!targetId){targetId=(await active.control.open(url))?.targetId;if(internal&&targetId)active.internalTargets.add(targetId)}
  signal?.throwIfAborted()
  if(stamp!==epoch||!valid())throw Error('Сеанс изменился')
  return internal?{...status(),targetId}:status()
 }
 function open(url,signal,remembered){
  const internal=allowInternal(url)===true
  if(!internal&&!Object.values(pages).includes(url)&&!validLogin(url)&&!validCodex(url)&&!validCodex(url,true))throw Error('Неизвестный адрес входа')
  const stamp=epoch,result=lock.then(()=>{if(internal&&!allowInternal(url))throw Error('Внутренний режим закрыт');return start(url,signal,stamp,internal,internal?remembered:undefined)})
  lock=result.catch(()=>{})
  return result
 }
 function pause(value){
  if(!active||!active.valid())throw Error('Профиль закрыт')
  epoch++
  active.link.pause(value)
 }
 return {open,stop,status,pause,page:key=>{if(!Object.hasOwn(pages,key))throw Error('Неизвестная страница');return open(pages[key])}}
}
// The packaged Claude BROWSER helper sends only a validated login link to
// this short-lived pipe. Browser credentials never go through the renderer.
const pipe=id=>'\\\\.\\pipe\\nestdesk-login-'+id
async function receive(open){
 const id=crypto.randomUUID()
 const server=net.createServer(socket=>{
  let s=''
  socket.setTimeout(8000,()=>socket.destroy())
  socket.on('error',()=>socket.destroy())
  socket.on('data',data=>{
   s+=data
   if(s.length>16384)return socket.destroy()
   if(!s.includes('\n'))return
   socket.pause()
   const url=s.trim()
   if(!validLogin(url))return socket.destroy()
   close()
   Promise.resolve().then(()=>open(url)).then(()=>socket.end('ok'),()=>socket.destroy())
  })
 })
 await new Promise((ok,no)=>{server.once('error',no);server.listen(pipe(id),ok)})
 const timer=setTimeout(close,600000)
 function close(){clearTimeout(timer);if(server.listening)server.close()}
 return {target:'nest:'+id,close}
}
function forward(target,address){
 return new Promise((ok,no)=>{
  if(!/^nest:[a-f0-9-]{36}$/.test(target)||!validLogin(address))return no(Error('Недопустимая ссылка'))
  const s=net.connect(pipe(target.slice(5)),()=>s.write(address+'\n'))
  s.setTimeout(18000,()=>s.destroy())
  s.once('error',no);s.once('close',no);s.once('data',d=>{if(String(d)==='ok')ok();s.destroy()})
 })
}
module.exports={browser,receive,forward,profile,args,executable,launch}
