'use strict'
const fs=require('node:fs'),crypto=require('node:crypto')
const attachments=require('./attachments')
const MAX_SOURCE=2_500_000,MAX_CROP=5_000_000
// Runs synchronously within existing workspace lease. The caller supplies the
// existing scoped reference and target resolvers; no new path authority.
function attachVisualFeedback({root,rel,hash,bytes,allowed,resolve,nativeImage}){
 if(typeof allowed!=='function'||!allowed())throw Error('Область визуальной правки изменилась.')
 if(typeof rel!=='string'||rel.length>2048||!(/\.(png|jpe?g|webp)$/i.test(rel))||typeof hash!=='string'||!(/^[a-f0-9]{64}$/.test(hash)))throw Error('Неверная версия изображения.')
 const file=resolve(root,rel),info=attachments.sourceInfo(file)
 if(info.stat.size<12||info.stat.size>MAX_SOURCE)throw Error('Изображение недоступно или слишком большое.')
 const fd=fs.openSync(info.file,'r')
 try{
  const before=fs.fstatSync(fd)
  if(!before.isFile()||before.nlink!==1||before.size!==info.stat.size||before.dev!==info.stat.dev||before.ino!==info.stat.ino)throw Error('Исходное изображение изменилось.')
  const source=Buffer.alloc(before.size);let pos=0
  while(pos<source.length){const got=fs.readSync(fd,source,pos,source.length-pos,null);if(!got)break;pos+=got}
  const after=fs.fstatSync(fd)
  if(pos!==source.length||after.size!==before.size||after.mtimeMs!==before.mtimeMs||crypto.createHash('sha256').update(source).digest('hex')!==hash)throw Error('Исходное изображение изменилось. Обнови предпросмотр.')
  const sourceType=attachments.imageType(source)
  if(!['png','jpg','webp'].includes(sourceType))throw Error('Формат изображения недоступен.')
  attachments.validateDimensions(attachments.imageDimensions(source,sourceType))
  const crop=attachments.imageBytes(bytes)
  if(crop.length>MAX_CROP||attachments.imageType(crop)!=='png')throw Error('Фрагмент должен быть PNG до 5 МБ.')
  const dimensions=attachments.imageDimensions(crop,'png')
  if(!dimensions||dimensions[0]>1600||dimensions[1]>1200)throw Error('Размер фрагмента превышен.')
  attachments.validateDimensions(dimensions)
  if(!allowed())throw Error('Область визуальной правки изменилась.')
  return attachments.pasteImage(root,crop,'image/png',nativeImage)
 }finally{fs.closeSync(fd)}
}
module.exports={attachVisualFeedback}
