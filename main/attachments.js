'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const FOLDER='.chatik-attachments',MAX_IMAGE=10_000_000,MAX_FILE=25_000_000,MAX_TOTAL=50_000_000
const imageExt=/\.(png|jpe?g|webp)$/i
function safeName(name){
 const raw=path.basename(String(name||'attachment')).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/^[. ]+|[. ]+$/g,'')||'attachment'
 const ext=path.extname(raw).slice(0,20), stem=raw.slice(0,raw.length-ext.length).slice(0,90)||'attachment'
 return (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(stem)?'_'+stem:stem)+ext
}
const canonical=p=>fs.realpathSync.native(p)
const equal=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
function sameRoot(root){
 const real=canonical(root)
 const s=fs.lstatSync(real)
 if(!s.isDirectory()||s.isSymbolicLink()||!equal(real,root))throw Error('Папка проекта изменилась')
 return real
}
function reserve(root,name){
 root=sameRoot(root)
 const dir=path.join(root,FOLDER)
 try{fs.mkdirSync(dir,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
 const st=fs.lstatSync(dir)
 if(!st.isDirectory()||st.isSymbolicLink()||!equal(canonical(dir),dir))throw Error('Папка вложений недоступна')
 const slot=path.join(dir,crypto.randomUUID())
 fs.mkdirSync(slot,{mode:0o700})
 const full=path.join(slot,safeName(name))
 let fd
 try{
  if(!equal(canonical(slot),slot))throw Error('Папка вложений изменилась')
  fd=fs.openSync(full,'wx',0o600)
  return {fd,full,slot,rel:path.relative(root,full).split(path.sep).join('/')}
 }catch(e){if(fd!==undefined)fs.closeSync(fd);try{fs.rmdirSync(slot)}catch{};throw e}
}
function cleanup(dest){try{fs.unlinkSync(dest.full)}catch{};try{fs.rmdirSync(dest.slot)}catch{}}
function sourceInfo(file){
 if(typeof file!=='string'||!path.isAbsolute(file)||file.includes('\0'))throw Error('Неверный путь файла')
 const resolved=path.resolve(file),stat=fs.lstatSync(resolved),real=canonical(resolved)
 // Windows 8.3 aliases resolve to long names. Reject actual link/reparse ancestry,
 // not harmless spelling changes from the OS-native picker.
 for(let part=resolved;;){
  if(fs.lstatSync(part).isSymbolicLink())throw Error('Ссылки на файлы и папки не поддерживаются')
  const parent=path.dirname(part);if(parent===part)break;part=parent
 }
 const check=fs.lstatSync(real)
 if(!stat.isFile()||stat.nlink!==1||!check.isFile()||check.dev!==stat.dev||check.ino!==stat.ino)throw Error('Можно прикреплять только обычные файлы без символических и жёстких ссылок')
 const limit=imageExt.test(file)?MAX_IMAGE:MAX_FILE
 if(stat.size>limit)throw Error('Файл слишком большой (изображения до 10 МБ, остальные до 25 МБ)')
 return {file:real,stat,limit}
}
function importSelected(root,files,remaining=8,reference=()=>{throw Error('external')}){
 if(!Array.isArray(files)||files.length>remaining||remaining<1||remaining>8)throw Error('Можно прикрепить до 8 файлов')
 const items=[],seen=new Set();let total=0
 for(const file of files){
  // Existing project files remain references; only the native picker-authorized external selection is copied.
  let rel
  try{rel=reference(root,file)}catch{}
  if(rel){if(!seen.has(rel)){seen.add(rel);items.push({rel})}continue}
  const item=sourceInfo(file),key=process.platform==='win32'?item.file.toLowerCase():item.file
  if(seen.has(key))continue
  seen.add(key);total+=item.stat.size
  if(total>MAX_TOTAL)throw Error('Вложения за один выбор должны занимать не более 50 МБ')
  items.push(item)
 }
 const out=[],made=[]
 try{
  for(const item of items){
   if(item.rel){out.push(item.rel);continue}
   const {file,stat,limit}=item
   const readFd=fs.openSync(file,'r'),buf=Buffer.allocUnsafe(64*1024);let dest
   try{
    const before=fs.fstatSync(readFd)
    if(!before.isFile()||before.nlink!==1||before.size!==stat.size||before.dev!==stat.dev||before.ino!==stat.ino)throw Error('Исходный файл изменился')
    dest=reserve(root,path.basename(file));made.push(dest)
    let size=0,n
    while((n=fs.readSync(readFd,buf,0,buf.length,null))!==0){
     size+=n;if(size>limit||size>stat.size)throw Error('Размер файла изменился')
     let pos=0;while(pos<n)pos+=fs.writeSync(dest.fd,buf,pos,n-pos,null)
    }
    const after=fs.fstatSync(readFd)
    if(size!==stat.size||after.size!==stat.size||after.mtimeMs!==stat.mtimeMs)throw Error('Исходный файл изменился')
    out.push(dest.rel)
   }finally{fs.closeSync(readFd);if(dest?.fd!==undefined){fs.closeSync(dest.fd);dest.fd=undefined}}
  }
  return out
 }catch(e){for(const dest of made)cleanup(dest);throw e}
}
const MAX_PIXELS=25_000_000,MAX_DIMENSION=8192
function imageType(b){
 const hex=b.subarray(0,12).toString('hex')
 if(hex.startsWith('89504e470d0a1a0a'))return 'png'
 if(hex.startsWith('ffd8ff'))return 'jpg'
 if(/^52494646.{8}57454250/.test(hex))return 'webp'
 if(hex.startsWith('424d'))return 'bmp'
 return ''
}
function imageDimensions(b,type=imageType(b)){
 try{
  if(type==='png'&&b.length>=24&&b.toString('ascii',12,16)==='IHDR')return [b.readUInt32BE(16),b.readUInt32BE(20)]
  if(type==='bmp'&&b.length>=26&&b.readUInt32LE(14)>=40)return [Math.abs(b.readInt32LE(18)),Math.abs(b.readInt32LE(22))]
  if(type==='webp'&&b.length>=30){
   const fmt=b.toString('ascii',12,16)
   if(fmt==='VP8X')return [1+b.readUIntLE(24,3),1+b.readUIntLE(27,3)]
   if(fmt==='VP8L'&&b[20]===0x2f){const packed=b.readUInt32LE(21);return [1+(packed&0x3fff),1+((packed>>>14)&0x3fff)]}
   if(fmt==='VP8 '&&b[23]===0x9d&&b[24]===1&&b[25]===0x2a)return [b.readUInt16LE(26)&0x3fff,b.readUInt16LE(28)&0x3fff]
  }
  if(type==='jpg'){
   let i=2
   while(i+9<b.length){
    if(b[i++]!==0xff)continue
    while(b[i]===0xff)i++
    const marker=b[i++]
    if(marker===0xd9||marker===0xda)break
    if(marker===0xd8||marker===0x01||marker>=0xd0&&marker<=0xd7)continue
    const n=b.readUInt16BE(i)
    if(n<2||i+n>b.length)break
    if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&n>=7)return [b.readUInt16BE(i+5),b.readUInt16BE(i+3)]
    i+=n
   }
  }
 }catch{}
 return []
}
function validateDimensions([w,h]){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>MAX_DIMENSION||h>MAX_DIMENSION||w*h>MAX_PIXELS)throw Error('Недопустимый размер изображения (до 8192 px и 25 Мп)')
}
function imageBytes(bytes){
 let b
 if(ArrayBuffer.isView(bytes)&&bytes.BYTES_PER_ELEMENT===1)b=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 else if(Object.prototype.toString.call(bytes)==='[object ArrayBuffer]')b=Buffer.from(bytes)
 else throw Error('Неверные данные изображения')
 if(b.length<12||b.length>MAX_IMAGE)throw Error('Снимок должен быть изображением до 10 МБ')
 return b
}
function decodeImage(bytes,nativeImage){
 const b=imageBytes(bytes),type=imageType(b)
 if(!type)throw Error('Неподдерживаемый формат снимка')
 validateDimensions(imageDimensions(b,type))
 const decoded=nativeImage?.createFromBuffer(b)
 if(!decoded||decoded.isEmpty())throw Error('Не удалось декодировать изображение')
 const size=decoded.getSize()
 validateDimensions([size.width,size.height])
 return decoded
}
function pasteImage(root,bytes,mime,nativeImage){
 if(!['image/png','image/jpeg','image/webp','image/bmp','image/x-ms-bmp','image/x-png'].includes(mime))throw Error('Неподдерживаемый формат снимка')
 const decoded=decodeImage(bytes,nativeImage),png=decoded.toPNG()
 if(imageType(png)!=='png'||png.length>MAX_IMAGE)throw Error('Нормализованный снимок превышает 10 МБ')
 validateDimensions(imageDimensions(png,'png'))
 const dest=reserve(root,'Screenshot-'+new Date().toISOString().replace(/[:.]/g,'-')+'.png')
 try{fs.writeFileSync(dest.fd,png);fs.closeSync(dest.fd);dest.fd=undefined;return dest.rel}
 catch(e){if(dest.fd!==undefined)fs.closeSync(dest.fd);cleanup(dest);throw e}
}
function previewImage(file,full,nativeImage){
 const st=fs.lstatSync(file)
 if(!st.isFile()||st.nlink!==1||st.size>MAX_IMAGE||!imageExt.test(file))throw Error('Изображение недоступно')
 const decoded=decodeImage(fs.readFileSync(file),nativeImage),{width,height}=decoded.getSize()
 const bound=full?1600:96,scale=Math.min(1,bound/Math.max(width,height))
 const img=scale<1?decoded.resize({width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(height*scale)),quality:'good'}):decoded
 const png=img.toPNG()
 if(png.length>MAX_IMAGE)throw Error('Предпросмотр изображения слишком большой')
 return {data:'data:image/png;base64,'+png.toString('base64'),width,height}
}
// Recheck the selection in main immediately before handing it to the active CLI.
function steerInput(root,files,text,reference,nativeImage){
 if(!Array.isArray(files)||!files.length||files.length>8)throw Error('Выберите от одного до восьми файлов')
 const names=new Set(),images=[]
 let total=0
 for(const name of files){
  if(typeof name!=='string'||/[\x00-\x1f]/.test(name)||path.isAbsolute(name)||reference(root,name)!==name||names.has(name))throw Error('Проверьте файлы текущего проекта')
  if(!/\.(png|jpe?g|webp|txt|md|csv|json|xml|ya?ml|html?|css|[cm]?js|jsx|tsx?|py|go|rs|java|cpp|h|pdf|docx|xlsx|pptx)$/i.test(name))throw Error('Формат файла не поддерживается для уточнения')
  const {file,stat}=sourceInfo(path.join(root,name))
  total+=stat.size
  if(total>MAX_TOTAL)throw Error('Вложения уточнения превышают 50 МБ')
  if(imageExt.test(name)){
   const bytes=fs.readFileSync(file)
   if(imageType(bytes)!==path.extname(name).slice(1).toLowerCase().replace('jpeg','jpg'))throw Error('Формат изображения не соответствует расширению')
   decodeImage(bytes,nativeImage)
   images.push(file)
  }
  names.add(name)
 }
 const message=text+'\n\nФайлы проекта:\n'+[...names].map(n=>'- '+n).join('\n')
 if(message.length>12000)throw Error('Сократите уточнение с учётом имён файлов до 12 000 знаков')
 return {message,images}
}
module.exports={FOLDER,MAX_IMAGE,MAX_FILE,MAX_TOTAL,MAX_PIXELS,MAX_DIMENSION,safeName,sourceInfo,importSelected,pasteImage,previewImage,imageType,imageDimensions,validateDimensions,imageBytes,steerInput}
