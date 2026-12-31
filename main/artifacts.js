'use strict'
// Explicit, file-scoped artifact resolution/import for ordinary project results.
// This module is independent of Electron and must be called only by trusted main.
// No external pathname is inspected until a matching native-picker choice.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {parseArtifactAddress}=require('./artifact-address.js')
const io=fs.promises,FOLDER='.chatik-artifacts',CHUNK=1024*1024
const LIMITS=Object.freeze({text:1_500_000,html:1_500_000,markdown:1_500_000,image:2_500_000,video:2*1024*1024*1024})
const MESSAGES=Object.freeze({
 NEEDS_SELECTION:'Файл находится вне рабочего проекта. Выберите именно этот файл в системном окне, чтобы добавить его в проект.',
 DENIED:'Файл недоступен в текущем рабочем проекте.',
 NOT_FOUND:'Файл не найден или уже удалён.',
 TOO_LARGE:'Файл превышает лимит своего формата: текст/HTML/Markdown — 1,5 МБ, изображения — 2,5 МБ, MP4 — 2 ГБ.',
 FORMAT_INVALID:'Содержимое файла не соответствует поддерживаемому формату.',
 CONTEXT_CHANGED:'Рабочий проект, чат или доступ изменились. Операция отменена.',
 CANCELLED:'Файл не был выбран.',
 SELECTION_MISMATCH:'Выбран другой файл. Операция отменена.',
 SOURCE_CHANGED:'Исходный файл изменился во время проверки или копирования.',
 NO_SPACE:'Недостаточно места для безопасного копирования файла.',
 IO:'Не удалось безопасно подготовить файл. Повторите выбор.'
})
class ArtifactError extends Error{constructor(code){super(code);this.code=code}}
const fail=code=>({ok:false,code,message:MESSAGES[code]||MESSAGES.IO})
const error=code=>{throw new ArtifactError(code)}
const equal=(a,b)=>process.platform==='win32'?String(a).toLowerCase()===String(b).toLowerCase():a===b
const canonical=p=>fs.realpathSync.native(p)
const stat=p=>fs.lstatSync(p,{bigint:true})
const sameId=(a,b)=>!!a&&!!b&&a.dev===b.dev&&a.ino===b.ino
const sameFile=(a,b)=>sameId(a,b)&&a.isFile()&&b.isFile()&&a.nlink===1n&&b.nlink===1n&&a.size===b.size&&a.mtimeNs===b.mtimeNs
const sameDir=(a,b)=>sameId(a,b)&&a.isDirectory()&&b.isDirectory()&&!a.isSymbolicLink()&&!b.isSymbolicLink()
const within=(root,file)=>{const rel=path.relative(root,file);return !!rel&&!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)}
const standardRel=rel=>rel.split(path.sep).join('/')
function guard(allowed){let yes=false;try{yes=typeof allowed==='function'&&allowed()===true}catch{}if(!yes)error('CONTEXT_CHANGED')}
function failure(e){
 if(e instanceof ArtifactError)return fail(e.code)
 if(['ENOENT','ENOTDIR'].includes(e?.code))return fail('NOT_FOUND')
 if(['EACCES','EPERM','ELOOP'].includes(e?.code))return fail('DENIED')
 if(e?.code==='ENOSPC')return fail('NO_SPACE')
 return fail('IO')
}
function checkDir(dir,before){
 const s=stat(dir)
 if(!s.isDirectory()||s.isSymbolicLink()||!equal(canonical(dir),dir)||before&&!sameDir(s,before))error('DENIED')
 return s
}
function scopeOf(root,target){
 if(typeof root!=='string'||!path.isAbsolute(root)||typeof target!=='function')error('DENIED')
 const base=path.resolve(root)
 if(!equal(canonical(base),base))error('DENIED')
 return {root:base,identity:checkDir(base),target}
}
function verifyScope(scope){try{checkDir(scope.root,scope.identity)}catch{error('CONTEXT_CHANGED')}}
function checkSource(file){
 const expected=path.resolve(file)
 if(!equal(canonical(expected),expected))error('DENIED')
 // Never follow a symlink or junction in the file's ancestry. The OS-native
 // selection and active root are canonical paths, not arbitrary alias paths.
 for(let here=expected;;){if(stat(here).isSymbolicLink())error('DENIED');const up=path.dirname(here);if(up===here)break;here=up}
 const s=stat(expected)
 if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1n)error('DENIED')
 return {file:expected,stat:s}
}
function capFile(s,type){
 if(!Object.hasOwn(LIMITS,type))error('FORMAT_INVALID')
 if(s.size>BigInt(LIMITS[type]))error('TOO_LARGE')
}
function localTarget(scope,rel){
 verifyScope(scope)
 const expected=path.resolve(scope.root,rel)
 if(!within(scope.root,expected))error('DENIED')
 let checked
 try{checked=scope.target(scope.root,rel)}
 catch(e){if(['ENOENT','ENOTDIR'].includes(e?.code))error('NOT_FOUND');error('DENIED')}
 if(typeof checked!=='string'||!equal(path.resolve(checked),expected))error('DENIED')
 const source=checkSource(expected)
 if(!within(scope.root,source.file))error('DENIED')
 return source
}
async function readBytes(handle,size,position=0){
 const out=Buffer.alloc(size)
 let filled=0
 while(filled<size){
  const n=await handle.read(out,filled,size-filled,position+filled)
  if(!n.bytesRead)error('SOURCE_CHANGED')
  filled+=n.bytesRead
 }
 return out
}
function imageInfo(b){
 try{
  if(b.length>=24&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&b.toString('ascii',12,16)==='IHDR')
   return ['png',b.readUInt32BE(16),b.readUInt32BE(20)]
  if(b.length>=10&&['GIF87a','GIF89a'].includes(b.toString('ascii',0,6)))
   return ['gif',b.readUInt16LE(6),b.readUInt16LE(8)]
  if(b.length>=30&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'){
   const f=b.toString('ascii',12,16)
   if(f==='VP8X')return ['webp',1+b.readUIntLE(24,3),1+b.readUIntLE(27,3)]
   if(f==='VP8L'&&b[20]===0x2f){const packed=b.readUInt32LE(21);return ['webp',1+(packed&0x3fff),1+((packed>>>14)&0x3fff)]}
   if(f==='VP8 '&&b[23]===0x9d&&b[24]===1&&b[25]===0x2a)return ['webp',b.readUInt16LE(26)&0x3fff,b.readUInt16LE(28)&0x3fff]
  }
  if(b.length>=12&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff){
   let i=2
   while(i+9<b.length){
    if(b[i++]!==0xff)continue
    while(b[i]===0xff)i++
    const marker=b[i++]
    if(marker===0xd9||marker===0xda)break
    if(marker===0xd8||marker===0x01||marker>=0xd0&&marker<=0xd7)continue
    const n=b.readUInt16BE(i)
    if(n<2||i+n>b.length)break
    if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&n>=7)
     return ['jpeg',b.readUInt16BE(i+5),b.readUInt16BE(i+3)]
    i+=n
   }
  }
 }catch{}
 return []
}
async function validateFormat(handle,size,type,name){
 if(type==='video'){
  if(size<16)error('FORMAT_INVALID')
  const b=await readBytes(handle,Math.min(size,32))
  if(/\.webm$/i.test(name)){if(b.readUInt32BE(0)!==0x1a45dfa3)error('FORMAT_INVALID')}
  else if(b.toString('ascii',4,8)!=='ftyp'||b.readUInt32BE(0)<16||b.readUInt32BE(0)>size||!(/^[\x20-\x7e]{4}$/.test(b.toString('ascii',8,12))))error('FORMAT_INVALID')
 }else if(type==='image'){
  const b=await readBytes(handle,size),[fmt,w,h]=imageInfo(b),ext=path.extname(name).toLowerCase().slice(1)
  if(!fmt||!(ext===fmt||ext==='jpg'&&fmt==='jpeg')||!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>8192||h>8192||w*h>25_000_000)error('FORMAT_INVALID')
 }else{
  const b=await readBytes(handle,size)
  if(b.includes(0))error('FORMAT_INVALID')
  try{new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b)}catch{error('FORMAT_INVALID')}
 }
}
async function stillSource(handle,source){
 const now=await handle.stat({bigint:true})
 let live
 try{live=checkSource(source.file)}catch{error('SOURCE_CHANGED')}
 if(!sameFile(now,source.stat)||!sameFile(live.stat,source.stat))error('SOURCE_CHANGED')
}
async function openSource(source,type,allowed){
 guard(allowed)
 capFile(source.stat,type)
 const handle=await io.open(source.file,'r')
 try{
  await stillSource(handle,source)
  guard(allowed)
  await validateFormat(handle,Number(source.stat.size),type,source.file)
  await stillSource(handle,source)
  guard(allowed)
  return handle
 }catch(e){try{await handle.close()}catch{};throw e}
}
function safeName(name){
 const raw=path.basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/^[. ]+|[. ]+$/g,'')||'artifact'
 const ext=path.extname(raw),stem=raw.slice(0,raw.length-ext.length).slice(0,100)||'artifact'
 return (/^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])$/i.test(stem)?'_'+stem:stem)+ext.slice(0,20)
}
async function requireSpace(root,size){
 if(!io.statfs){if(size>100*1024*1024)error('NO_SPACE');return}
 let s
 try{s=await io.statfs(root,{bigint:true})}catch(e){if(['ENOSYS','ENOTSUP','EOPNOTSUPP'].includes(e?.code)&&size<=100*1024*1024)return;throw e}
 if(s.bavail*s.bsize<BigInt(size)+16n*1024n*1024n)error('NO_SPACE')
}
function verifyDest(scope,dest){
 verifyScope(scope)
 checkDir(dest.base,dest.baseId);checkDir(dest.slot,dest.slotId)
 if(dest.fileId){
  const actual=stat(dest.file)
  if(!equal(canonical(dest.file),dest.file)||!actual.isFile()||actual.isSymbolicLink()||actual.nlink!==1n||!sameId(actual,dest.fileId))error('DENIED')
 }
}
async function reserve(scope,name,dest,allowed){
 guard(allowed);verifyScope(scope)
 dest.base=path.join(scope.root,FOLDER)
 try{await io.mkdir(dest.base,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
 verifyScope(scope);dest.baseId=checkDir(dest.base)
 guard(allowed)
 dest.slot=path.join(dest.base,crypto.randomUUID())
 await io.mkdir(dest.slot,{mode:0o700})
 dest.slotId=checkDir(dest.slot)
 verifyDest(scope,dest)
 guard(allowed)
 dest.file=path.join(dest.slot,safeName(name))
 if(!within(scope.root,dest.file))error('DENIED')
 dest.handle=await io.open(dest.file,'wx',0o600)
 dest.fileId=await dest.handle.stat({bigint:true})
 verifyDest(scope,dest)
 guard(allowed)
}
async function cleanup(scope,dest){
 // Do not unlink by a stale path if root/base/slot/file identity changed.
 // Never recurse, never remove base or any path we did not create.
 try{
  if(dest.slotId){
   verifyDest(scope,dest)
   if(dest.fileId){await io.unlink(dest.file);dest.fileId=null}
   verifyDest(scope,dest);await io.rmdir(dest.slot)
  }
 }catch{}
}
const filters={
 text:['py','js','mjs','cjs','jsx','mjsx','cjsx','ts','mts','cts','tsx','mtsx','ctsx','css','json','rs','go','sh','ps1','yaml','yml','txt','sql','vue','java','cpp','cs','xml','toml'],
 html:['html','htm'],markdown:['md','markdown'],image:['png','jpg','jpeg','gif','webp'],video:['mp4','webm']
}
function success(parsed,rel,size,imported=false){return {ok:true,kind:'project',rel,type:parsed.type,line:parsed.line,size,...(imported?{imported:true}:{})}}
async function resolveArtifact({raw,root,target,allowed}={}){
 let handle
 try{
  guard(allowed)
  const parsed=parseArtifactAddress(raw,root)
  if(!parsed.ok)return parsed
  // Return early without inspecting candidate path, even if it is missing or secret.
  if(parsed.kind==='external')return fail('NEEDS_SELECTION')
  const scope=scopeOf(root,target),source=localTarget(scope,parsed.rel)
  handle=await openSource(source,parsed.type,allowed)
  verifyScope(scope);guard(allowed)
  return success(parsed,parsed.rel,Number(source.stat.size))
 }catch(e){return failure(e)}
 finally{if(handle)try{await handle.close()}catch{}}
}
async function importArtifact({raw,root,target,allowed,selectFile}={}){
 let scope,sourceHandle,succeeded=false
 const dest={}
 try{
  guard(allowed)
  const parsed=parseArtifactAddress(raw,root)
  if(!parsed.ok)return parsed
  if(parsed.kind!=='external')return resolveArtifact({raw,root,target,allowed})
  if(typeof selectFile!=='function')error('DENIED')
  scope=scopeOf(root,target)
  // The dialog callback must belong to trusted main, never renderer IPC payload.
  // Match exact chosen path lexically BEFORE any source stat/realpath.
  const choice=await selectFile({title:'Выберите именно этот файл для добавления в проект',defaultPath:path.resolve(parsed.candidate),properties:['openFile'],filters:[{name:'Файл результата',extensions:filters[parsed.type]}]})
  guard(allowed);verifyScope(scope)
  if(choice?.canceled)error('CANCELLED')
  if(!choice||!Array.isArray(choice.filePaths)||choice.filePaths.length!==1||typeof choice.filePaths[0]!=='string'||!path.isAbsolute(choice.filePaths[0])||!equal(path.resolve(choice.filePaths[0]),path.resolve(parsed.candidate)))error('SELECTION_MISMATCH')
  const source=checkSource(path.resolve(choice.filePaths[0]))
  // Only external copy requested by the user; no symlink aliases.
  if(within(scope.root,source.file))error('DENIED')
  sourceHandle=await openSource(source,parsed.type,allowed)
  const size=Number(source.stat.size)
  await requireSpace(scope.root,size)
  guard(allowed);verifyScope(scope)
  await reserve(scope,source.file,dest,allowed)
  const buf=Buffer.alloc(Math.min(CHUNK,Math.max(1,size)));let offset=0
  while(offset<size){
   guard(allowed);verifyDest(scope,dest)
   const want=Math.min(buf.length,size-offset),r=await sourceHandle.read(buf,0,want,offset)
   if(r.bytesRead!==want)error('SOURCE_CHANGED')
   guard(allowed);verifyDest(scope,dest)
   let written=0
   while(written<want){
    const w=await dest.handle.write(buf,written,want-written,offset+written)
    if(!w.bytesWritten)error('IO')
    written+=w.bytesWritten
   }
   offset+=want
  }
  await stillSource(sourceHandle,source)
  guard(allowed);verifyDest(scope,dest)
  const actual=await dest.handle.stat({bigint:true})
  if(actual.size!==source.stat.size||!sameId(actual,dest.fileId)||actual.nlink!==1n)error('IO')
  const rel=standardRel(path.relative(scope.root,dest.file))
  const checked=localTarget(scope,rel)
  if(!sameId(checked.stat,actual))error('DENIED')
  await dest.handle.close();dest.handle=null
  guard(allowed);verifyDest(scope,dest)
  succeeded=true
  return success(parsed,rel,size,true)
 }catch(e){return failure(e)}
 finally{
  if(sourceHandle)try{await sourceHandle.close()}catch{}
  if(dest.handle)try{await dest.handle.close()}catch{}
  if(!succeeded&&scope)await cleanup(scope,dest)
 }
}
module.exports={resolveArtifact,importArtifact,LIMITS,FOLDER,MESSAGES}
