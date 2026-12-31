'use strict'
// One capability URL, one already-open file descriptor, scoped to the current project.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const io=fs.promises,MAX_BYTES=2*1024*1024*1024
const SCHEME='chatik-media',HOST='preview'
const denied=()=>Error('Доступно только локальное MP4 или WebM внутри текущего проекта, до 2 ГБ.')
const equal=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
const inside=(root,file)=>{const r=path.relative(root,file);return !!r&&!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep)}
const skip=/^(?:\.git|\.svn|node_modules|\.venv|venv|__pycache__|\.cache|\.next|\.chatik-attachments)$/i
function localFile(root,rel){
 if(typeof rel!=='string'||rel.length>2048||path.isAbsolute(rel)||/[:\0\r\n]/.test(rel)||!(/\.(?:mp4|webm)$/i.test(rel)))throw denied()
 const parts=rel.split(/[\\/]/)
 if(parts.some(x=>!x||x==='.'||x==='..'||skip.test(x)))throw denied()
 const base=fs.realpathSync.native(root)
 let file=base
 for(const part of parts){file=path.join(file,part);const st=fs.lstatSync(file);if(st.isSymbolicLink()||!equal(fs.realpathSync.native(file),file))throw denied()}
 if(!inside(base,file))throw denied()
 const st=fs.lstatSync(file)
 if(!st.isFile()||st.nlink!==1||st.size<16||st.size>MAX_BYTES)throw denied()
 return {root:base,file,stat:st,rel:parts.join('/')}
}
function sameFile(a,b){return a.isFile()&&a.nlink===1&&a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs}
async function magic(handle,size,webm=false){
 const b=Buffer.alloc(32),{bytesRead}=await handle.read(b,0,Math.min(size,b.length),0)
 if(webm){if(bytesRead<16||b.readUInt32BE(0)!==0x1a45dfa3)throw denied();return}
 if(bytesRead<16||b.toString('ascii',4,8)!=='ftyp'||b.readUInt32BE(0)<16||b.readUInt32BE(0)>size||!(/^[\x20-\x7e]{4}$/.test(b.toString('ascii',8,12))))throw denied()
}
function range(header,size){
 if(!header)return {start:0,end:size-1,partial:false}
 const m=/^bytes=(\d*)-(\d*)$/.exec(header)
 if(!m||(!m[1]&&!m[2]))return null
 const n=s=>s===''?null:Number(s)
 let start=n(m[1]),end=n(m[2])
 if([start,end].some(x=>x!==null&&(!Number.isSafeInteger(x)||x<0)))return null
 if(start===null){if(!end)return null;start=Math.max(0,size-end);end=size-1}
 else{if(start>=size)return null;end=end===null?size-1:Math.min(end,size-1)}
 if(end<start)return null
 return {start,end,partial:true}
}
function validURL(url){
 try{const u=new URL(url);if(u.protocol!==SCHEME+':'||u.hostname!==HOST||u.port||u.username||u.password||u.search||u.hash||!/^\/[a-f0-9]{64}$/.test(u.pathname))return null;return u.pathname.slice(1)}catch{return null}
}
function createMediaPreview(){
 const site=require('./site-preview').createSitePreview()
 let current=null,epoch=0
 function revoke(token){
  if(!token)site.revoke()
  if(token&&current?.token!==token)return false
  epoch++;const old=current;current=null
  if(old){for(const stream of old.streams)stream.cancel();old.streams.clear();old.handle.close().catch(()=>{})}
  return true
 }
 async function open(root,rel,allowed,expectedHash=null){
  if(typeof allowed!=='function'||!allowed())throw denied()
  revoke();const stamp=epoch
  let handle
  try{
   const checked=localFile(root,rel);handle=await io.open(checked.file,'r')
   const actual=await handle.stat()
   if(!sameFile(actual,checked.stat)||!equal(fs.realpathSync.native(checked.file),checked.file))throw denied()
   const webm=/\.webm$/i.test(rel)
   await magic(handle,actual.size,webm)
   // Only a scoped verified result requests a digest; ordinary media remains streaming.
   if(expectedHash!==null){
    if(typeof expectedHash!=='string'||!(/^[a-f0-9]{64}$/.test(expectedHash))||actual.size>256*1024*1024)throw denied()
    const digest=crypto.createHash('sha256'),buf=Buffer.alloc(1024*1024)
    for(let offset=0;offset<actual.size;){
     if(stamp!==epoch||!allowed())throw denied()
     const n=Math.min(buf.length,actual.size-offset),r=await handle.read(buf,0,n,offset);if(r.bytesRead!==n)throw denied()
     digest.update(buf.subarray(0,n));offset+=n
    }
    if(digest.digest('hex')!==expectedHash||!sameFile(actual,await handle.stat())||!sameFile(actual,fs.lstatSync(checked.file)))throw denied()
   }
   if(stamp!==epoch||!allowed())throw denied()
   const token=crypto.randomBytes(32).toString('hex')
   current={token,handle,mime:webm?'video/webm':'video/mp4',size:actual.size,allowed,streams:new Set()}
   handle=null
   return {token,url:SCHEME+'://'+HOST+'/'+token,size:actual.size}
  }finally{if(handle)await handle.close().catch(()=>{})}
 }
 async function handle(request){
  const token=validURL(request.url),record=current
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}
  if(!token||!record||record.token!==token||!record.allowed()||!['GET','HEAD'].includes(request.method))return new Response(null,{status:404,headers})
  const r=range(request.headers.get('range'),record.size)
  if(!r)return new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes */'+record.size,'Accept-Ranges':'bytes'}})
  const out={...headers,'Content-Type':record.mime,'Accept-Ranges':'bytes','Content-Length':String(r.end-r.start+1)}
  if(r.partial)out['Content-Range']='bytes '+r.start+'-'+r.end+'/'+record.size
  if(request.method==='HEAD')return new Response(null,{status:r.partial?206:200,headers:out})
  if(current!==record||!record.allowed())return new Response(null,{status:404,headers})
  // A canceled WebMedia range must not close the capability's shared descriptor:
  // Chrome issues overlapping/canceled requests when the user seeks.
  let position=r.start,controller,cancelled=false
  const stop=()=>state.cancel()
  const drop=()=>{record.streams.delete(state);request.signal?.removeEventListener('abort',stop)}
  const state={cancel(){if(cancelled)return;cancelled=true;drop();try{controller?.error(Error('Media closed'))}catch{}}}
  const body=new ReadableStream({
   start(c){controller=c;record.streams.add(state);if(request.signal?.aborted)state.cancel();else request.signal?.addEventListener('abort',stop,{once:true})},
   async pull(c){
    if(cancelled)return
    if(current!==record||!record.allowed()){state.cancel();return}
    const length=Math.min(256*1024,r.end-position+1)
    if(length<=0){cancelled=true;drop();c.close();return}
    try{
     const chunk=Buffer.allocUnsafe(length),{bytesRead}=await record.handle.read(chunk,0,length,position)
     if(cancelled)return
     if(current!==record||!record.allowed()||bytesRead!==length){state.cancel();return}
     position+=bytesRead;c.enqueue(new Uint8Array(chunk.buffer,chunk.byteOffset,bytesRead))
     if(position>r.end){cancelled=true;drop();c.close()}
    }catch{state.cancel()}
   },
   cancel(){cancelled=true;drop()}
  })
  return new Response(body,{status:r.partial?206:200,headers:out})
 }
 return {open,handle,revoke,site}
}
// Metadata only; never hash, load, or checkpoint large binary media.
async function snapshot(root){
 const files=new Map(),base=fs.realpathSync.native(root),stack=[{dir:base,rel:'',depth:0}]
 let count=0,partial=false
 while(stack.length){const here=stack.pop()
  if(here.depth>12){partial=true;continue}
  let entries;try{entries=await io.readdir(here.dir,{withFileTypes:true})}catch{partial=true;continue}
  for(const entry of entries){
   if(++count>3500)return {files,partial:true}
   if(skip.test(entry.name)||entry.name.toLowerCase()==='.chatik-artifacts')continue
   const rel=here.rel+entry.name
   if(entry.isDirectory()&&!entry.isSymbolicLink()){
    const dir=path.join(here.dir,entry.name)
    try{if(equal(fs.realpathSync.native(dir),dir))stack.push({dir,rel:rel+'/',depth:here.depth+1})}catch{}
   }else if(entry.isFile()&&/\.(?:mp4|webm)$/i.test(entry.name))try{
    const x=localFile(base,rel);files.set(rel,{size:x.stat.size,mtime:x.stat.mtimeMs,ino:x.stat.ino,dev:x.stat.dev})
   }catch{}
  }
 }
 return {files,partial}
}
async function changedVideo(root,before){
 const after=await snapshot(root)
 if(before.partial||after.partial)return null
 const changed=[...after.files].filter(([rel,m])=>{const was=before.files.get(rel);return !was||was.size!==m.size||was.mtime!==m.mtime||was.ino!==m.ino||was.dev!==m.dev}).sort((a,b)=>b[1].mtime-a[1].mtime)
 for(const [rel] of changed.slice(0,12)){
  let handle;try{const x=localFile(root,rel);handle=await io.open(x.file,'r');const actual=await handle.stat();if(!sameFile(actual,x.stat))continue;await magic(handle,actual.size,/\.webm$/i.test(rel));return rel}catch{}finally{if(handle)await handle.close().catch(()=>{})}
 }
 return null
}
module.exports={SCHEME,MAX_BYTES,localFile,range,validURL,createMediaPreview,snapshot,changedVideo}
