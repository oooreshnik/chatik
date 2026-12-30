'use strict'
// NestDesk independent WSL distribution. Never use a default or user-selected distro.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn}=require('node:child_process'),crypto=require('node:crypto'),zlib=require('node:zlib')
const name='NestDesk-Core-v1'
const rootHash='b1382140c8e6c1b83d2aa7a1e2f1ea96d049110e9e75f79ea64af63ec0fa5a53'
const url='https://dl-cdn.alpinelinux.org/alpine/v3.25/releases/x86_64/alpine-minirootfs-3.25.1-x86_64.tar.gz'
function paths(){
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Для среды нужна Windows x64 и WSL 2')
 const wsl=path.join(process.env.SystemRoot,'System32','wsl.exe')
 if(!fs.existsSync(wsl))throw Error('Не найден WSL 2. Проверьте компоненты Windows.')
 return {wsl,home:path.join(process.env.LOCALAPPDATA,'NestDesk','Runtime1')}
}
function child(args){
 const {wsl}=paths()
 return spawn(wsl,args,{cwd:path.dirname(wsl),windowsHide:true,shell:false,env:{SystemRoot:process.env.SystemRoot,PATH:path.dirname(wsl),TEMP:os.tmpdir(),USERPROFILE:os.homedir(),LOCALAPPDATA:process.env.LOCALAPPDATA}})
}
function capture(args,input,timeout=30000,signal){
 return new Promise((resolve,reject)=>{
  const p=child(args),out=[],err=[]
  let total=0,reason
  function cancel(){reason=Error('Операция остановлена');p.kill()}
  const timer=setTimeout(()=>{reason=Error('Среда не ответила вовремя');p.kill()},timeout)
  function read(stream,arr){stream.on('data',b=>{if((total+=b.length)>2000000){cancel();return}arr.push(b)})}
  read(p.stdout,out);read(p.stderr,err)
  signal?.addEventListener('abort',cancel,{once:true})
  if(signal?.aborted)cancel()
  p.stdin.on('error',()=>{})
  p.stdin.end(input)
  p.once('error',()=>{reason=Error('Не удалось запустить WSL 2')})
  p.once('close',code=>{
   clearTimeout(timer);signal?.removeEventListener('abort',cancel)
   if(reason)return reject(reason)
   resolve({code,out:Buffer.concat(out),err:Buffer.concat(err)})
  })
 })
}
function args(...command){return ['--distribution',name,'--user','root','--cd','/','--exec',...command]}
function tarFile(file,body){
 const data=Buffer.from(body),head=Buffer.alloc(512)
 head.write(file);head.write('0000644\0',100);head.write('0000000\0',108);head.write('0000000\0',116)
 head.write(data.length.toString(8).padStart(11,'0')+'\0',124)
 head.write('00000000000\0',136);head.fill(32,148,156);head.write('0',156)
 head.write('ustar\0',257);head.write('00',263)
 head.write(head.reduce((a,b)=>a+b,0).toString(8).padStart(6,'0')+'\0 ',148)
 return Buffer.concat([head,data,Buffer.alloc((512-data.length%512)%512)])
}
async function registered(){
 const r=await capture(['--list','--quiet'])
 if(r.code)throw Error('WSL 2 недоступен. Проверьте виртуализацию и версию WSL.')
 return r.out.toString('utf16le').split(/\s+/).some(s=>s.toLowerCase()===name.toLowerCase())
}
async function owned(){
 const {home}=paths()
 const file=path.join(home,'identity')
 if(!fs.existsSync(file))return false
 const id=fs.readFileSync(file,'utf8')
 if(!/^[a-f0-9]{64}$/.test(id))return false
 const check=await capture(args('/bin/cat','/etc/nestdesk-id'))
 return check.code===0&&check.out.toString()===id
}
async function provision(progress=()=>{},route){
 const {home}=paths()
 if(!await registered()){
  progress('Загружаем основу среды')
  const response=await require('./route').via(route,url,{redirect:'error',signal:AbortSignal.timeout(60000)})
  if(!response.ok)throw Error('Не удалось скачать образ среды')
  const bytes=Buffer.from(await response.arrayBuffer())
  if(crypto.createHash('sha256').update(bytes).digest('hex')!==rootHash)throw Error('Образ среды не прошёл проверку')
  const id=crypto.randomBytes(32).toString('hex')
  const conf='[automount]\nenabled=false\nmountFsTab=false\n[interop]\nenabled=false\nappendWindowsPath=false\n[boot]\nsystemd=false\n'
  const tar=Buffer.concat([tarFile('etc/wsl.conf',conf),tarFile('etc/nestdesk-id',id),zlib.gunzipSync(bytes)])
  fs.mkdirSync(home,{recursive:true})
  const dir=path.join(home,'disk'),image=path.join(home,'alpine.tar')
  if(fs.existsSync(path.join(dir,'ext4.vhdx')))throw Error('Диск среды уже есть. Требуется восстановление регистрации.')
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(path.join(home,'identity'),id)
  fs.writeFileSync(image,tar,{flag:'wx'})
  progress('Создаём отдельную среду WSL 2')
  try{
   const r=await capture(['--import',name,dir,image,'--version','2'],null,120000)
   if(r.code!==0)throw Error('Не удалось создать среду. Проверьте WSL 2 и свободное место.')
  }finally{fs.unlinkSync(image)}
 }
 if(!await owned())throw Error('Не удалось подтвердить принадлежность среды NestDesk')
}
const {worker,installer}=require('./runtime-data')
async function installed(){
 const {home}=paths(),file=path.join(home,'identity')
 if(!fs.existsSync(file))return false
 const id=fs.readFileSync(file,'utf8')
 if(!/^[a-f0-9]{64}$/.test(id))return false
 const key=crypto.createHash('sha256').update(installer+worker).digest('hex')
 const r=await capture(args('/bin/sh','-c','test -x /opt/nd/claude && test -x /opt/nd/codex && test -f /opt/nd/ready-'+key+' && cat /etc/nestdesk-id && sha256sum /opt/nd/worker.py'))
 return !r.code&&r.out.toString().startsWith(id+crypto.createHash('sha256').update(worker).digest('hex')+' ')
}
async function configure(progress=()=>{},getProxy){
 if(await installed())return
 if(!getProxy)throw Error('Для установки среды нужен прокси')
 const address=new URL(getProxy())
 const p=require('./route').check({type:address.protocol.slice(0,-1),host:address.hostname.replace(/^\[|\]$/g,''),port:+address.port||(address.protocol==='https:'?443:80),login:decodeURIComponent(address.username),password:decodeURIComponent(address.password)})
 await provision(progress,p)
 const key=crypto.createHash('sha256').update(installer+worker).digest('hex')
 const marker='/opt/nd/ready-'+key
 const has=async file=>(await capture(args('/bin/test','-f',file))).code===0
 const check=await capture(args('/usr/bin/sha256sum','/opt/nd/worker.py'))
 if(!await has(marker)||!await has('/opt/nd/claude')||!await has('/opt/nd/codex')||check.code||check.out.toString().split(' ')[0]!==crypto.createHash('sha256').update(worker).digest('hex')){
  progress('Готовим Python, Git и Node.js')
  if(!(await has('/usr/bin/bwrap')&&await has('/usr/lib/libseccomp.so.2')&&await has('/usr/bin/node')&&await has('/usr/bin/python3'))){
   const packages=await capture(args('/bin/sh','-c','IFS= read -r relay || exit 1; test -n "$relay" || exit 1; export http_proxy="$relay" https_proxy="$relay" HTTP_PROXY="$relay" HTTPS_PROXY="$relay" no_proxy="" NO_PROXY=""; exec /sbin/apk "$@"','nd-setup','add','--no-cache','python3','bubblewrap','ca-certificates','git','nodejs','npm','libstdc++','libgcc','libseccomp','ripgrep'),getProxy()+'\n',180000)
   if(packages.code)throw Error('Не удалось установить инструменты Alpine. Проверьте подключение и повторите.')
  }
  progress('Подготавливаем Claude Code и Codex')
  const init="import os, urllib.request\nrelay="+JSON.stringify(getProxy())+"\nassert relay.startswith(('http://','https://'))\nos.environ.clear()\nos.environ['no_proxy']=''\nurllib.request.install_opener(urllib.request.build_opener(urllib.request.ProxyHandler({'https': relay,'http': relay})))\n"
  const result=await capture(args('/usr/bin/python3','-I','-'),init+installer,450000)
  if(result.code)throw Error('Не удалось установить или проверить CLI. Повторите подготовку.')
  const write=await capture(args('/usr/bin/python3','-I','-c',"import os,sys; p='/opt/nd/worker.py';open(p+'.tmp','wb').write(sys.stdin.buffer.read());os.chmod(p+'.tmp',0o644);os.replace(p+'.tmp',p)"),worker)
  if(write.code)throw Error('Не удалось подготовить запуск среды')
  if((await capture(args('/bin/touch',marker))).code)throw Error('Среда не готова')
 }
}
const runner=()=>args('/usr/bin/python3','-I','/opt/nd/worker.py')
const packet=req=>JSON.stringify(req)+'\n'
function launch(req){
 const proc=child(runner())
 proc.stdin.on('error',()=>{})
 proc.stdin.write(packet(req))
 return proc
}
async function run(req,signal){
 const r=await capture(runner(),packet(req),70000,signal)
 if(req.kind==='terminal'&&r.code&&r.err.toString().includes('Traceback (most recent call last)'))throw Error('Не удалось запустить среду')
 if(req.kind==='terminal')return {code:r.code,text:(r.out.toString()+r.err.toString()).slice(0,60000)}
 if(r.code)throw Error('Не удалось выполнить операцию в среде. Проверьте файл и подключение.')
 return JSON.parse(r.out)
}
module.exports={configure,registered,owned,installed,launch,run}
