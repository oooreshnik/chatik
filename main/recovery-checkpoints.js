'use strict'
// Encrypted before-image of the existing bounded checkpoint scan. In-profile
// only; no file changes or rollback. Existing review subsystem computes diff.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {pathRef}=require('./task-recovery')
const MAX_ROWS=3500,MAX_BYTES=8*1024*1024,MAX_CIPHER=24*1024*1024,MAX_STORE=128*1024*1024
const KEY=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const eq=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
function hardDir(p){const x=fs.lstatSync(p);if(!x.isDirectory()||x.isSymbolicLink()||!eq(fs.realpathSync.native(p),p))throw Error('Небезопасный путь контрольной точки.');return p}
function createRecoveryCheckpoints(profileDir,safe){
 if(!safe?.isEncryptionAvailable?.())throw Error('Системное шифрование недоступно.')
 const profile=fs.realpathSync.native(profileDir)
 hardDir(profile)
 const dir=path.join(profile,'recovery-checkpoints-v1')
 fs.mkdirSync(dir,{recursive:true});hardDir(dir)
 const file=key=>{if(typeof key!=='string'||!KEY.test(key))throw Error('Неверный ID контрольной точки.');hardDir(dir);return path.join(dir,key+'.bin')}
 function assertFile(p){const x=fs.lstatSync(p);if(!x.isFile()||x.isSymbolicLink()||x.nlink!==1||x.size>MAX_CIPHER||!eq(fs.realpathSync.native(p),p))throw Error('Повреждённая контрольная точка.');return x}
 function saveBefore(root,scan){
  const canonical=fs.realpathSync.native(root);hardDir(canonical)
  if(!eq(root,canonical)||!(scan?.files instanceof Map)||!(scan.ignored instanceof Set))throw Error('Непроверенный проект или скан.')
  let bytes=0,partial=!!scan.partial,files=[],ignored=[]
  for(const [rel,v] of scan.files){
   if(files.length>=MAX_ROWS||!pathRef(rel)||typeof v?.text!=='string'||!Number.isInteger(v.mode)){partial=true;continue}
   const size=Buffer.byteLength(v.text)
   if(size>512000||bytes+size>MAX_BYTES){partial=true;continue}
   bytes+=size;files.push([rel,{text:v.text,mode:v.mode}])
  }
  for(const rel of scan.ignored){if(ignored.length>=MAX_ROWS||!pathRef(rel)){partial=true;continue}ignored.push(rel)}
  const data={version:1,root:canonical,files,ignored,partial,createdAt:Date.now()}
  const plain=JSON.stringify(data);if(Buffer.byteLength(plain)>MAX_CIPHER-2048)throw Error('Контрольная точка слишком большая.')
  const encrypted=safe.encryptString(plain)
  if(!Buffer.isBuffer(encrypted)||encrypted.length>MAX_CIPHER)throw Error('Не удалось зашифровать контрольную точку.')
  let size=0,count=0
  for(const n of fs.readdirSync(dir)){if(!n.endsWith('.bin'))continue;const key=n.slice(0,-4);if(!KEY.test(key))throw Error('Неверный файл хранилища.');size+=assertFile(file(key)).size;count++}
  if(count>=100||size+encrypted.length>MAX_STORE)throw Error('Лимит контрольных точек; удалите старые вручную.')
  const key=crypto.randomUUID(),dest=file(key),tmp=dest+'.'+crypto.randomUUID()+'.tmp'
  fs.writeFileSync(tmp,encrypted,{flag:'wx',mode:0o600});try{hardDir(dir);if(fs.existsSync(dest))throw Error('Контрольная точка уже существует.');fs.renameSync(tmp,dest)}finally{fs.rmSync(tmp,{force:true})}
  return {key,partial:partial||!!ignored.length,count:files.length,createdAt:data.createdAt}
 }
 function loadBefore(root,key){
  const dest=file(key);assertFile(dest)
  const canonical=fs.realpathSync.native(root),data=JSON.parse(safe.decryptString(fs.readFileSync(dest)))
  if(data?.version!==1||!eq(root,canonical)||!eq(data.root,canonical)||!Array.isArray(data.files)||!Array.isArray(data.ignored)||data.files.length>MAX_ROWS||data.ignored.length>MAX_ROWS)throw Error('Контрольная точка принадлежит другому проекту или повреждена.')
  let bytes=0;const files=new Map()
  for(const x of data.files){const rel=x?.[0],v=x?.[1];if(!pathRef(rel)||files.has(rel)||typeof v?.text!=='string'||!Number.isInteger(v.mode))throw Error('Повреждённый снимок.');bytes+=Buffer.byteLength(v.text);if(bytes>MAX_BYTES||Buffer.byteLength(v.text)>512000)throw Error('Превышен размер снимка.');files.set(rel,{text:v.text,mode:v.mode})}
  if(!data.ignored.every(pathRef))throw Error('Повреждённый список пропущенных файлов.')
  return {files,ignored:new Set(data.ignored),partial:!!data.partial}
 }
 function compare(root,key,current,changes){if(typeof changes!=='function')throw Error('Проверка изменений недоступна.');return changes(loadBefore(root,key),current)}
 function remove(root,key,consent){if(consent!==true)throw Error('Нужно отдельно подтвердить удаление контрольной точки.');loadBefore(root,key);fs.unlinkSync(file(key));return true}
 return {saveBefore,loadBefore,compare,remove}
}
module.exports={createRecoveryCheckpoints}
