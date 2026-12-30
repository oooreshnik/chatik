'use strict'
// Fail-closed local raster thumbnail for an already authenticated provider imageView event.
// The caller owns exact chat/turn binding; this module never exposes source paths or metadata.
const fs=require('node:fs'),path=require('node:path')
const {imageType,imageDimensions}=require('./attachments')
const MAX_SOURCE=2500000,MAX_DIM=4096,MAX_PIXELS=10000000,MAX_DATA_URL=256000,THUMB=480
const fail=()=>{throw Error('Live image preview unavailable')}
const samePath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
const stat=p=>fs.lstatSync(p,{bigint:true})
const real=p=>fs.realpathSync.native(p)
const equalId=(a,b)=>!!a&&!!b&&a.dev===b.dev&&a.ino===b.ino
const sameFile=(a,b)=>equalId(a,b)&&a.isFile()&&b.isFile()&&a.nlink===1n&&b.nlink===1n&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs
const sameDir=(a,b)=>equalId(a,b)&&a.isDirectory()&&b.isDirectory()&&!a.isSymbolicLink()&&!b.isSymbolicLink()
const secret=/(?:^|[\s._-])(?:secrets?|credentials?|tokens?|passwords?|cookies?|auth(?:entication)?|api[-_ ]?keys?|private[-_ ]?keys?|wallets?|vaults?|ssh|gnupg|keyring|profile[-_ ]?data|user[-_ ]?data)(?:$|[\s._-])/i
const device=/^(?:CON|PRN|AUX|NUL|COM[1-9\u00b9\u00b2\u00b3]|LPT[1-9\u00b9\u00b2\u00b3])(?:\..*)?$/i
function allowedPart(p){return !!p&&!p.startsWith('.')&&!/[<>:"|?*#\x00-\x1f\x7f]/.test(p)&&!/[. ]$/.test(p)&&!device.test(p)&&!secret.test(p)&&!/%[0-9a-f]{2}/i.test(p)}
function inside(root,full){const rel=path.relative(root,full);return rel&&!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)}
function lexical(root,sourcePath){
 if(typeof root!=='string'||!path.isAbsolute(root)||typeof sourcePath!=='string'||sourcePath.length>4096||!sourcePath||/[\x00-\x1f\x7f]/.test(sourcePath)||/^(?:[\\/]{2}|file:)/i.test(sourcePath))fail()
 const normalized=sourcePath.replace(/[\\/]/g,path.sep)
 if(process.platform!=='win32'&&/^[a-z]:/i.test(normalized))fail()
 const absolute=path.isAbsolute(normalized),parsed=absolute?path.parse(normalized):null
 const parts=(absolute?normalized.slice(parsed.root.length):normalized).split(path.sep)
 // An absolute path's external ancestors may be hidden (managed worktree); only
 // relative components inside the already approved canonical root are classified.
 if(parts.some(p=>!p||p==='.'||p==='..'||/[<>:"|?*#\x00-\x1f\x7f]/.test(p)||/[. ]$/.test(p)||device.test(p)||/%[0-9a-f]{2}/i.test(p)))fail()
 const full=absolute?path.resolve(normalized):path.resolve(root,normalized)
 if(!inside(root,full)||!path.relative(root,full).split(path.sep).every(allowedPart))fail()
 const ext=path.extname(full).toLowerCase()
 if(!['.png','.jpg','.jpeg','.webp'].includes(ext))fail()
 return {full,ext}
}
function ancestry(dir){
 const rows=[]
 for(let p=dir;;){const s=stat(p);if(!s.isDirectory()||s.isSymbolicLink()||!samePath(real(p),p))fail();rows.push({p,s});const parent=path.dirname(p);if(samePath(parent,p))break;p=parent}
 return rows
}
function verifyParents(rows){for(const {p,s} of rows)if(!sameDir(stat(p),s)||!samePath(real(p),p))fail()}
function verifiedBytes(root,sourcePath){
 const base=path.resolve(root)
 if(!samePath(base,root)||!samePath(real(base),base)||!stat(base).isDirectory())fail()
 const {full,ext}=lexical(base,sourcePath),parents=ancestry(path.dirname(full))
 const before=stat(full)
 if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1n||before.size<12n||before.size>BigInt(MAX_SOURCE)||!samePath(real(full),full))fail()
 let fd
 try{
  fd=fs.openSync(full,'r')
  const opened=fs.fstatSync(fd,{bigint:true})
  if(!sameFile(before,opened))fail()
  verifyParents(parents)
  const data=Buffer.alloc(Number(before.size));let read=0
  while(read<data.length){const n=fs.readSync(fd,data,read,data.length-read,read);if(!n)fail();read+=n}
  if(!sameFile(opened,fs.fstatSync(fd,{bigint:true}))||!sameFile(before,stat(full))||!samePath(real(full),full))fail()
  verifyParents(parents)
  return {data,ext}
 }finally{if(fd!==undefined)fs.closeSync(fd)}
}
function sizeOK(w,h){return Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>0&&h>0&&w<=MAX_DIM&&h<=MAX_DIM&&w*h<=MAX_PIXELS}
function staticPNG(b){
 // Reject animations and malformed chunk lengths before native decode.
 let at=8,first=true
 while(at+12<=b.length){const n=b.readUInt32BE(at),kind=b.toString('ascii',at+4,at+8)
  if(n>MAX_SOURCE||at+12+n>b.length||first&&(kind!=='IHDR'||n!==13)||['acTL','fcTL','fdAT'].includes(kind))return false
  first=false;at+=12+n
  if(kind==='IEND')return n===0&&at===b.length
 }return false
}
function staticWebP(b){
 if(b.length<20||b.readUInt32LE(4)!==b.length-8)return false
 let at=12,frame=0
 while(at+8<=b.length){const tag=b.toString('ascii',at,at+4),n=b.readUInt32LE(at+4),end=at+8+n+(n%2)
  if(n>MAX_SOURCE||end>b.length||['ANIM','ANMF'].includes(tag)||tag==='VP8X'&&(n<10||b[at+8]&2))return false
  if(tag==='VP8 '||tag==='VP8L')frame++
  at=end
 }return at===b.length&&frame===1
}
function safeThumbnail({root,sourcePath,nativeImage}={}){
 try{
  const {data,ext}=verifiedBytes(root,sourcePath),type=imageType(data),expected=ext==='.jpeg'?'.jpg':ext
  if(!['png','jpg','webp'].includes(type)||'.'+type!==expected)fail()
  if(type==='png'&&!staticPNG(data)||type==='webp'&&!staticWebP(data))fail()
  const [w,h]=imageDimensions(data,type);if(!sizeOK(w,h))fail()
  const decoded=nativeImage?.createFromBuffer(data);if(!decoded||decoded.isEmpty())fail()
  const d=decoded.getSize();if(!sizeOK(d.width,d.height)||d.width!==w||d.height!==h)fail()
  let scale=Math.min(1,THUMB/Math.max(w,h)),img=scale<1?decoded.resize({width:Math.max(1,Math.floor(w*scale)),height:Math.max(1,Math.floor(h*scale)),quality:'good'}):decoded
  let bytes=img.toPNG(),mime='image/png'
  const make=()=> 'data:'+mime+';base64,'+bytes.toString('base64')
  if(!Buffer.isBuffer(bytes)||imageType(bytes)!=='png')fail()
  if(make().length>MAX_DATA_URL){
   mime='image/jpeg';bytes=img.toJPEG(65)
   if(!Buffer.isBuffer(bytes)||imageType(bytes)!=='jpg')fail()
   if(make().length>MAX_DATA_URL){const s=img.getSize();img=img.resize({width:Math.max(1,Math.floor(s.width*.65)),height:Math.max(1,Math.floor(s.height*.65)),quality:'good'});bytes=img.toJPEG(50)}
  }
  const size=img.getSize(),dataUrl=make(),out=imageDimensions(bytes,mime==='image/png'?'png':'jpg')
  if(dataUrl.length>MAX_DATA_URL||!sizeOK(size.width,size.height)||Math.max(size.width,size.height)>THUMB||out[0]!==size.width||out[1]!==size.height)fail()
  return {dataUrl,mime,width:size.width,height:size.height}
 }catch{fail()}
}
module.exports={safeThumbnail,MAX_SOURCE,MAX_DIM,MAX_PIXELS,MAX_DATA_URL,THUMB}
