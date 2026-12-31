'use strict'
// Called only by the owning profile's single-instance main process. No
// renderer-supplied filename or project content goes into a storage path.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const MAX_BYTES=2_000_000
function officeScope(db,profileId,projectId,args){
 const {chatId,root}=args
 const chat=db.chats.find(c=>c.id===chatId&&c.projectId===projectId&&c.root===db.root&&!c.internalMode)
 if(!chat||db.room?.enabled||root!==db.root||args.profileId!==profileId||args.projectId!==projectId||
    ![profileId,projectId,chatId].every(v=>typeof v==='string'&&v.length&&v.length<=128))
  throw Error('Проект или чат изменился. Откройте таблицу заново.')
 return JSON.stringify([profileId,projectId,chatId])
}
function bookStore(userDir,safe,scope,validate){
 const file=path.join(userDir,'sheet-v1-'+crypto.createHash('sha256').update(scope).digest('hex')+'.bin')
 const check=()=>{
  if(!safe.isEncryptionAvailable()||safe.getSelectedStorageBackend?.()==='basic_text')throw Error('Защищённое хранилище недоступно.')
 }
 function read(){
  check()
  let stat
  try{stat=fs.lstatSync(file)}catch(e){
   if(e.code==='ENOENT')return {version:0,sheets:null}
   throw Error('Не удалось открыть сохранённую таблицу.')
  }
  try{
   if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>MAX_BYTES)throw Error()
   const data=JSON.parse(safe.decryptString(fs.readFileSync(file)))
   if(data.schema!==1||data.scope!==scope||!Number.isSafeInteger(data.version)||data.version<1)throw Error()
   const undo=data.undo??[],redo=data.redo??[]
   if(!Array.isArray(undo)||!Array.isArray(redo)||undo.length+redo.length>16)throw Error()
   return {version:data.version,sheets:validate(data.sheets),history:{undo:undo.map(v=>validate(v)),redo:redo.map(v=>validate(v))}}
  }catch{throw Error('Не удалось проверить сохранённую таблицу. Файл оставлен без изменений.')}
 }
 function write(expected,sheets,history={}){
  if(read().version!==expected||!Number.isSafeInteger(expected+1))throw Error('Книга уже изменена. Сохраните копию через экспорт и откройте актуальную версию.')
  const version=expected+1
  // The current book takes priority over history. Do not grow the encrypted
  // record beyond the 2.4 limit or write an independent unprotected undo log.
  const undo=history.undo??[],redo=history.redo??[]
  if(!Array.isArray(undo)||!Array.isArray(redo)||undo.length+redo.length>16)throw Error('Некорректная история книги.')
  const record={schema:1,scope,version,sheets:validate(sheets),undo:[],redo:[]}
  let bytesLeft=MAX_BYTES/2-Buffer.byteLength(JSON.stringify(record))
  for(const [stack,saved] of [[undo,record.undo],[redo,record.redo]]){
   for(let i=stack.length-1;i>=0;i--){
    const item=validate(stack[i]),cost=Buffer.byteLength(JSON.stringify(item))+1
    if(cost>bytesLeft)break
    bytesLeft-=cost;saved.unshift(item)
   }
  }
  const text=JSON.stringify(record)
  if(Buffer.byteLength(text)>MAX_BYTES/2)throw Error('Книга слишком велика для автосохранения.')
  const tmp=file+'.'+crypto.randomUUID()+'.tmp'
  try{
   const bytes=safe.encryptString(text)
   if(!bytes.length||bytes.length>MAX_BYTES)throw Error()
   fs.writeFileSync(tmp,bytes,{flag:'wx',mode:0o600,flush:true})
   fs.renameSync(tmp,file)
  }catch{
   try{fs.unlinkSync(tmp)}catch{}
   throw Error('Не удалось сохранить книгу. Проверьте свободное место и права на папку данных.')
  }
  return {version}
 }
 return {read,write}
}
module.exports={officeScope,bookStore}
