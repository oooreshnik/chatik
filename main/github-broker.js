'use strict'
const path=require('node:path'),net=require('node:net'),crypto=require('node:crypto'),os=require('node:os'),fs=require('node:fs')
const {git,verify,source,bins,office}=require('./github')
function relative(name){
 if(typeof name!=='string'||name.length>240||/[\0-\x1f\\:*?[\]]/.test(name)||name.startsWith('/')||name.split('/').some(v=>['.','..','.git'].includes(v.toLowerCase()))||/(^|\/)(\.env|\.npmrc|\.netrc|id_rsa|credentials|auth\.json)|\.(key|pem|pfx)$/i.test(name)||/(?:^|[\/_. -])(?:secrets?|tokens?|passwords?|private[-_ ]?keys?|api[-_ ]?keys?)(?:$|[\/_. -])/i.test(name))throw Error('Недоступный путь')
 return name
}
async function request({root,id,env,signal,writable,confirm,active},name,args){
 const ensure=()=>{if(!active()||signal?.aborted)throw Error('Задача остановлена')}
 ensure();await verify(root,id,env,signal);ensure()
 const run=async(...argv)=>{ensure();const value=await git(root,argv,env,signal);ensure();return value}
 const current=()=>run('rev-parse','--verify','HEAD')
 if(name==='github_status'){
  const ready=id.toLowerCase()===office.toLowerCase()&&fs.existsSync(path.join(root,'studio/.venv/Scripts/python.exe'))&&fs.existsSync(path.join(root,'studio/node_modules/three/package.json'))
  return [id,await current(),(await run('status','--short','--branch')).slice(0,10000),ready?'Motion Studio · зависимости найдены':''].join('\n')
 }
 if(name==='github_files'){
  const prefix=relative(args.prefix??'')
  return (await run('ls-tree','-r','--name-only','HEAD')).split('\n').filter(f=>{try{return !!f&&f.startsWith(prefix)&&relative(f)===f}catch{return false}}).slice(0,600).join('\n').slice(0,32000)
 }
 if(name==='github_read'){
  const obj='HEAD:'+relative(args.path)
  if(await run('cat-file','-t',obj)!=='blob'||Number(await run('cat-file','-s',obj))>96000)throw Error('Выбери текстовый файл до 96 КБ')
  const s=await run('cat-file','blob',obj)
  if(s.includes('\0'))throw Error('Бинарный файл')
  return s
 }
 if(name==='github_fetch'||(name==='github_publish'&&writable)){
  const ref=await run('symbolic-ref','refs/remotes/origin/HEAD')
  if(!/^refs\/remotes\/origin\/[a-zA-Z0-9._/-]+$/.test(ref))throw Error('Не найдена ветка origin/HEAD')
  const branch=ref.slice('refs/remotes/origin/'.length)
  await run('fetch','--no-tags','--no-recurse-submodules',source(id),'refs/heads/'+branch+':'+ref)
  const head=await current(),base=await run('rev-parse',ref)
  if(name==='github_fetch')return branch+' '+base+'\nHEAD '+head+'\n'+(await run('diff','--stat',head,base)).slice(0,6000)
  if(head===base)throw Error('Нет новых коммитов')
  if(await run('status','--porcelain'))throw Error('Сначала проверь и зафиксируй изменения. В рабочей папке остались незакоммиченные файлы.')
  await run('merge-base','--is-ancestor',base,head)
  const changes=await run('log','--format=','--name-only','--no-renames','-z',base+'..'+head)
  for(const f of changes.split('\0').filter(Boolean))relative(f)
  const files=await run('diff','--name-status',base,head)
  const commits=await run('log','--format=%h %s',base+'..'+head)
  if(/[\u202A-\u202E\u2066-\u2069]/.test(files+commits))throw Error('Проверь имена файлов и коммиты')
  if(!files||files.length+commits.length>2200)throw Error('Проверь набор изменений вручную перед публикацией.')
  const target='chatik/review-'+head.slice(0,10)
  if(!active()||!await confirm({id,target,head,files,commits})||!active()||signal?.aborted)throw Error('Отправка отменена')
  await verify(root,id,env,signal);ensure()
  // After explicit confirmation, run only the exact approved push. A later
  // scope change must not turn a successfully completed push into a retry.
  await git(root,['push','--no-verify','--force-with-lease=refs/heads/'+target+':',source(id),head+':refs/heads/'+target],env,signal)
  return 'https://github.com/'+id+'/tree/'+target
 }
 throw Error('Операция недоступна')
}
async function broker(options){
 const node=bins().node
 if(!node)throw Error('Для GitHub MCP установи Node.js')
 const name='chatik-'+crypto.randomUUID()
 const pipe=process.platform==='win32'?'\\\\.\\pipe\\'+name:path.join(os.tmpdir(),name)
 const ctrl=new AbortController(),sockets=new Set()
 let queue=Promise.resolve()
 const server=net.createServer(socket=>{
  sockets.add(socket);socket.on('error',()=>socket.destroy());socket.on('close',()=>sockets.delete(socket))
  socket.setTimeout(180000,()=>socket.destroy())
  let input=''
  socket.setEncoding('utf8').on('data',async data=>{
   input+=data
   if(input.length>4096)return socket.destroy()
   if(!input.includes('\n'))return
   socket.pause()
   const previous=queue
   let release
   queue=new Promise(ok=>{release=ok})
   await previous
   try{
    const {name,args}=JSON.parse(input)
    const value=await request({...options,signal:ctrl.signal},name,args)
    socket.end(JSON.stringify({value}))
   }catch(e){socket.end(JSON.stringify({error:e.message.slice(0,240)}))}
   finally{release()}
  })
 })
 await new Promise((ok,no)=>{server.once('error',no);server.listen(pipe,ok)})
 if(process.platform!=='win32')try{fs.chmodSync(pipe,0o600)}catch(e){server.close();throw e}
 const config={command:node,args:[options.script,pipe,options.writable?'write':'read'],required:true,startup_timeout_sec:15,tool_timeout_sec:180}
 return {config,close(){ctrl.abort();server.close();for(const s of sockets)s.destroy()}}
}
module.exports={request,broker,relative}
