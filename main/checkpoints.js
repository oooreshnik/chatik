const fs=require('fs'),path=require('path'),crypto=require('crypto')
const {promisify}=require('util'),exec=promisify(require('child_process').execFile)
const io=fs.promises
const id=()=>crypto.randomUUID()
const skip=/^(?:\.git|\.svn|node_modules|\.venv|venv|__pycache__|\.next|target|build|dist|coverage|\.cache|\.env.*|.*\.(?:key|pem|pfx|db|sqlite|exe|dll|zip|pdf|png|jpe?g|woff2?|mp4))$/i
function checked(root,rel){
 if(!rel||rel.split(/[\\/]/).some(s=>!s||s==='..'||s==='.'||s.includes(':')||skip.test(s)))throw Error('Недопустимый путь')
 let p=root
 for(const part of rel.split('/')){
  p=path.join(p,part)
  const st=fs.lstatSync(p,{throwIfNoEntry:false})
  if(st&&(st.isSymbolicLink()||fs.realpathSync.native(p)!==p))throw Error('Обнаружена ссылка или сменился путь')
 }
 return p
}
async function scan(root){
 const files=new Map(),ignored=new Set(),omitted=new Map()
 let bytes=0,count=0,partial=false
 async function walk(dir,base=''){
  for(const entry of await io.readdir(dir,{withFileTypes:true})){
   const rel=base+entry.name
   if(skip.test(entry.name))continue
   if(++count>3500||bytes>8*1024*1024){partial=true;return}
   try{
    const p=checked(root,rel)
    if(entry.isDirectory()){await walk(p,rel+'/');if(partial)return;continue}
    const s=await io.lstat(p)
    if(!s.isFile()||s.nlink!==1||s.size>512000)throw Error()
    const b=await io.readFile(p)
    if(b.includes(0))throw Error()
    bytes+=b.length
    files.set(rel,{text:new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(b),mode:s.mode})
   }catch{ignored.add(rel);if(entry.isDirectory())partial=true
    // Metadata only; do not open excluded binary or inaccessible content.
    try{const s=await io.lstat(path.join(root,rel));omitted.set(rel,[s.dev,s.ino,s.size,s.mtimeMs,s.mode].join(':'))}catch{omitted.set(rel,null)}
   }
  }
 }
 await walk(root)
 return {files,ignored,omitted,partial}
}
function changes(before,after){
 const list=[]
 for(const rel of new Set([...before.files.keys(),...after.files.keys()])){
  const a=before.files.get(rel),b=after.files.get(rel)
  if(before.ignored.has(rel)||after.ignored.has(rel)||(!a&&before.partial)||(!b&&after.partial))continue
  if(a?.text!==b?.text)list.push({rel,a,b})
 }
 const changedOmitted=[...new Set([...before.ignored,...after.ignored])].some(rel=>{
  const a=before.omitted?.get(rel),b=after.omitted?.get(rel)
  return !before.ignored.has(rel)||!after.ignored.has(rel)||a==null||b==null||a!==b
 })
 return {list,partial:before.partial||after.partial||changedOmitted}
}
function store(home,safe){
 const folder=path.join(home,'reviews-v1')
 function file(key){
  if(!/^[a-f0-9-]{36}$/.test(key))throw Error('Неверная точка')
  return path.join(folder,key+'.bin')
 }
 function save(data,key=id()){
  fs.mkdirSync(folder,{recursive:true})
  const dest=file(key),tmp=dest+'.tmp'
  fs.writeFileSync(tmp,safe.encryptString(JSON.stringify(data)),{mode:0o600})
  fs.renameSync(tmp,dest)
  const old=fs.readdirSync(folder).filter(n=>/^[a-f0-9-]{36}\.bin$/.test(n)).map(n=>path.join(folder,n)).sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs)
  for(const f of old.slice(12))if(f!==dest)fs.unlinkSync(f)
  return key
 }
 function handle(root,{key,rel,action}){
  if(!fs.existsSync(file(key)))throw Error('Эта точка уже удалена. Хранятся последние 12.')
  const data=JSON.parse(safe.decryptString(fs.readFileSync(file(key))))
  if(data.root!==root)throw Error('Другой проект')
  if(action==='list')return data.list.map(({rel,a,b,state})=>({rel,type:!a?'Создан':!b?'Удалён':'Изменён',state}))
  const items=data.list.filter(x=>x.rel===rel||action==='restoreAll'&&!x.state)
  if(!items.length)throw Error('Нет изменений для этой операции')
  if(action==='diff')return items[0]
  if(items.some(x=>x.state))throw Error('Правки уже обработаны')
  function verify({rel,b}){
   const f=checked(root,rel),s=fs.lstatSync(f,{throwIfNoEntry:false})
   if(b?(!s?.isFile()||s.nlink!==1||s.size>512000||!fs.readFileSync(f).equals(Buffer.from(b.text))):!!s)throw Error('После задачи файл изменился. Отмена заблокирована для '+rel)
   return f
  }
  if(!['accept','restore','restoreAll'].includes(action))throw Error('Неверное действие')
  if(action!=='accept')items.forEach(verify)
  for(const x of items){
   if(action!=='accept'){
    const f=verify(x)
    if(!x.a)fs.unlinkSync(f)
    else{
     fs.mkdirSync(path.dirname(f),{recursive:true})
     const tmp=f+'.'+id()+'.tmp'
     fs.writeFileSync(tmp,x.a.text,{flag:'wx',mode:x.a.mode})
     try{verify(x);fs.renameSync(tmp,f)}finally{fs.rmSync(tmp,{force:true})}
    }
   }
   x.state=action==='accept'?'Принято':'Отменено'
  }
  save(data,key)
 }
 return {save,handle,remove:key=>fs.rmSync(file(key),{force:true})}
}
async function branch(root,home){
 const git=args=>exec('git',['-c','core.hooksPath=NUL','-C',root,...args],{windowsHide:true,timeout:60000})
 if(fs.realpathSync.native((await git(['rev-parse','--show-toplevel'])).stdout.trim())!==root)throw Error('Откройте корень Git-проекта с коммитом')
 const name='nd-'+id().slice(0,10),dest=path.join(home,'worktrees',name)
 fs.mkdirSync(path.dirname(dest),{recursive:true})
 await git(['worktree','add','-b',name,dest,'HEAD'])
 return fs.realpathSync.native(dest)
}
module.exports={scan,changes,store,branch}
