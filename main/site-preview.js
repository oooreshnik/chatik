'use strict'
// A short-lived origin for one trusted local page. No file:// URL, HTTP server,
// default partition cookies, IPC bridge or outside network are exposed to the page.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {range,MAX_BYTES}=require('./media-preview')
const SCHEME='chatik-site'
const TYPES=new Map(Object.entries({
 '.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
 '.webm':'video/webm','.mp4':'video/mp4','.m4v':'video/mp4','.vtt':'text/vtt',
 '.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg','.m4a':'audio/mp4',
 '.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml',
 '.gif':'image/gif','.webp':'image/webp','.avif':'image/avif','.ico':'image/x-icon',
 '.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.otf':'font/otf'
}))
const equal=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
const unavailable=()=>Error('Файл сайта недоступен. Проверьте путь, формат и права доступа.')
function parts(rel){
 if(typeof rel!=='string'||rel.length>2048||/[\\:\x00-\x1f?#]/.test(rel))throw unavailable()
 const names=rel.split('/')
 if(names.some(v=>!v||v.startsWith('.')||/[. ]$/.test(v)||/^(?:node_modules|__pycache__|venv|con|aux|nul|prn|com\d|lpt\d)(?:\.|$)/i.test(v)))throw unavailable()
 return names
}
function checked(root,names){
 let file=root
 for(const part of names){
  file=path.join(file,part)
  if(fs.lstatSync(file).isSymbolicLink()||!equal(fs.realpathSync.native(file),file))throw unavailable()
 }
 const st=fs.lstatSync(file)
 if(!st.isFile()||st.nlink!==1||st.size>MAX_BYTES)throw unavailable()
 return {file,st}
}
// Runs inside the opaque iframe, before author scripts. Messages are diagnostics
// only. The parent never accepts navigation, file reads or commands by message.
function monitor(){
 parent.postMessage({kind:'chatik-site-ready'},'*')
 for(const key of ['RTCPeerConnection','webkitRTCPeerConnection']){
  try{Object.defineProperty(window,key,{value:undefined,writable:false,configurable:false})}catch{}
 }
 let count=0
 const log=(level,message)=>{
  if(++count<=50)parent.postMessage({kind:'chatik-preview-console',level,message:String(message).slice(0,200)},'*')
 }
 for(const level of ['log','info','warn','error']){
  const old=console[level].bind(console)
  console[level]=(...args)=>{old(...args);log(level,args.map(a=>typeof a==='object'?'[object]':String(a)).join(' '))}
 }
 addEventListener('securitypolicyviolation',e=>log('warn','Источник заблокирован ('+e.effectiveDirective+'). Внешний HTTPS-адрес можно открыть отдельно в браузере.'))
 addEventListener('error',e=>{
  if(e.target instanceof HTMLMediaElement||e.target instanceof HTMLSourceElement){
   log('error',({2:'Ошибка чтения потока',3:'Ошибка декодирования видео или звука'})[e.target.error?.code]||'Медиа недоступно. Проверьте путь, контейнер и кодек MP4 (H.264/AAC) или WebM (VP8/Opus).')
  }else if(e.target instanceof HTMLScriptElement)log('error','Скрипт не загружен. Укажите локальный JS или MJS в папке страницы.')
  else log('error',e.message||'Не удалось загрузить ресурс сайта')
 },true)
 addEventListener('unhandledrejection',e=>log('error',e.reason?.message||'Ошибка Promise'))
 addEventListener('click',e=>{
  const a=e.target.closest?.('a[href]')
  if(a&&a.href.split('#')[0]!==location.href.split('#')[0]){
   e.preventDefault()
   log('warn','Введите путь страницы или HTTPS-адрес в строку превью.')
  }
 },true)
}
function documentBody(html){
 const prefix=(/^\s*<!doctype\s+html\s*>/i.exec(html)||[''])[0]
 return Buffer.from(prefix+'<meta charset="utf-8"><meta http-equiv="x-dns-prefetch-control" content="off"><script>('+monitor.toString()+')()</script>'+html.slice(prefix.length))
}
function createSitePreview(){
 let current
 function revoke(token){
  if(!current||token&&token!==current.token)return false
  const old=current;current=null
  for(const stop of old.active)stop()
  return true
 }
 function valid(c){try{return !!c&&current===c&&c.allowed()===true}catch{return false}}
 function open(root,entry,html,allowed){
  if(typeof entry!=='string'||typeof html!=='string'||html.length>6000000||typeof allowed!=='function'||!allowed()||!/\.html?$/i.test(entry))throw unavailable()
  const names=parts(entry.replaceAll('\\','/')),base=fs.realpathSync.native(root)
  checked(base,names)
  const name=names.pop()
  const token=crypto.randomBytes(32).toString('hex'),origin=SCHEME+'://'+token
  revoke()
  current={token,origin,base,folder:names,name,html:documentBody(html),allowed,active:new Set(),pending:0}
  return {token,url:origin+'/'+encodeURIComponent(name)}
 }
 function matches(url,documentOnly=false){
  try{
   const u=new URL(url),c=current
   return valid(c)&&u.protocol===SCHEME+':'&&u.host===c.token&&!u.username&&!u.password&&
    (!documentOnly||decodeURIComponent(u.pathname)==='/'+c.name)
  }catch{return false}
 }
 async function handle(request){
  const c=current
  const deny=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store'}})
  if(!matches(request.url)||!['GET','HEAD'].includes(request.method)||c.active.size+c.pending>=48)return deny()
  let fd,stop
  try{
   const rel=decodeURIComponent(new URL(request.url).pathname.slice(1)),names=parts(rel)
   const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
    'Permissions-Policy':'camera=(), microphone=(), geolocation=(), display-capture=(), usb=()',
    'Content-Security-Policy':"default-src 'none'; base-uri 'none'; form-action 'none'"}
   if(rel===c.name){
    const src=c.origin
    headers['Content-Security-Policy']="default-src 'none'; script-src 'unsafe-inline' "+src+"; style-src 'unsafe-inline' "+src+"; img-src data: blob: "+src+"; media-src blob: data: "+src+"; font-src data: "+src+"; connect-src "+src+"; worker-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'"
    return new Response(request.method==='HEAD'?null:c.html,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}})
   }
   const mime=TYPES.get(path.extname(rel).toLowerCase())
   if(!mime)return deny()
   const {file,st}=checked(c.base,[...c.folder,...names])
   if(!/^(?:audio|video)\//.test(mime)&&st.size>16*1024*1024)return deny()
   c.pending++
   try{fd=await fs.promises.open(file,'r')}finally{c.pending--}
   const actual=await fd.stat()
   if(!valid(c)||!actual.isFile()||actual.nlink!==1||actual.dev!==st.dev||actual.ino!==st.ino||actual.size!==st.size||!equal(fs.realpathSync.native(file),file))return deny()
   // Sandboxed module requests have opaque origin. No cookies or credentials.
   headers['Access-Control-Allow-Origin']='*'
   headers['Content-Type']=mime
   headers['Accept-Ranges']='bytes'
   const r=range(request.headers.get('range'),st.size)
   if(!r)return new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes */'+st.size}})
   if(r.partial)headers['Content-Range']='bytes '+r.start+'-'+r.end+'/'+st.size
   headers['Content-Length']=String(r.end-r.start+1)
   const options={status:r.partial?206:200,headers}
   if(request.method==='HEAD'||!st.size)return new Response(null,options)
   const handle=fd
   let position=r.start,controller,done=false
   const release=()=>{
    if(done)return
    done=true;c.active.delete(stop);request.signal?.removeEventListener('abort',stop)
    handle.close().catch(()=>{})
   }
   stop=()=>{release();try{controller.error(Error('Просмотр закрыт'))}catch{}}
   const stream=new ReadableStream({
    start(ctrl){controller=ctrl;c.active.add(stop);if(request.signal?.aborted)stop();else request.signal?.addEventListener('abort',stop,{once:true})},
    async pull(ctrl){
     if(done||!valid(c))return stop()
     try{
      const n=Math.min(256*1024,r.end-position+1),buf=Buffer.alloc(n)
      const {bytesRead}=await handle.read(buf,0,n,position)
      if(done||!valid(c)||bytesRead!==n)return stop()
      position+=n;ctrl.enqueue(buf)
      if(position>r.end){release();ctrl.close()}
     }catch{stop()}
    },
    cancel:release
   })
   const response=new Response(stream,options)
   fd=null
   return response
  }catch{stop?.();return deny()}finally{if(fd)await fd.close().catch(()=>{})}
 }
 return {open,revoke,matches,handle}
}
module.exports={SCHEME,createSitePreview}
