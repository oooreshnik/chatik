'use strict'
// Private local optional install. No upstream code/model is distributed in the Chatik installer.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{Worker}=require('node:worker_threads')
const permit=require('./voice-permission')
const COMMIT='c2e03f26442ab2e4b9e14c3919a85eede2f86d84',URL='https://raw.githubusercontent.com/dkaraush/tinyasr/'+COMMIT+'/'
const ASSETS=[
 {key:'wasm',name:'tinyasr.wasm',remote:'web/tinyasr.wasm',size:885977,sha256:'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7'},
 {key:'model',name:'en-ru-uk.tzf.gz',remote:'models/en-ru-uk.tzf.gz',size:33400935,sha256:'5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53'},
 {key:'vad',name:'silero_vad.onnx.gz',remote:'models/silero_vad.onnx.gz',size:1936861,sha256:'4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13'},
 {key:'license',name:'LICENSE',remote:'LICENSE',size:11358,sha256:'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'}
]
const TOTAL=ASSETS.reduce((a,x)=>a+x.size,0),MAX_PCM=90*16000
const equal=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
const canonical=p=>fs.realpathSync.native(p)
const regular=(p,size)=>{const s=fs.lstatSync(p);return s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size===size&&equal(canonical(p),p)}
function safeDir(p){
 const stat=fs.lstatSync(p);if(!stat.isDirectory()||stat.isSymbolicLink()||!equal(canonical(p),p))throw Error('Папка компонентов TinyASR недоступна')
 return p
}
function componentRoot(base,create=false){
 const root=path.join(canonical(base),'tinyasr-local')
 if(create){try{fs.mkdirSync(root,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}}
 return fs.existsSync(root)?safeDir(root):root
}
function pathsOf(dir){return Object.fromEntries(ASSETS.map(a=>[a.key,path.join(dir,a.name)]))}
function verify(dir){
 try{
  safeDir(dir)
  for(const a of ASSETS){const p=path.join(dir,a.name);if(!regular(p,a.size)||crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')!==a.sha256)return false}
  return true
 }catch{return false}
}
function cleanStage(root,stage){
 if(path.dirname(stage)!==root||!path.basename(stage).startsWith('install-'))return
 try{safeDir(stage)}catch{return}
 for(const a of ASSETS)try{fs.unlinkSync(path.join(stage,a.name))}catch{}
 try{fs.rmdirSync(stage)}catch{}
}
async function install({base,request,authorized,signal,progress=()=>{}}){
 if(!authorized())throw Error('Включите локальный режим')
 const root=componentRoot(base,true),target=path.join(root,COMMIT)
 if(verify(target))return pathsOf(target)
 const stage=path.join(root,'install-'+crypto.randomUUID());fs.mkdirSync(stage,{mode:0o700})
 let completed=0,last=-1
 try{
  for(const a of ASSETS){
   signal.throwIfAborted();if(!authorized())throw Error('Сеанс изменился')
   const response=await request(URL+a.remote,{signal})
   if(!response?.ok||!response.body)throw Error('Не удалось скачать TinyASR через штатный прокси')
   const tmp=path.join(stage,a.name),fd=await fs.promises.open(tmp,'wx',0o600),hash=crypto.createHash('sha256');let n=0
   try{
    for await(const chunk of response.body){
     signal.throwIfAborted();if(!authorized())throw Error('Сеанс изменился')
     const b=Buffer.from(chunk);n+=b.length
     if(n>a.size)throw Error('Неверный размер компонента TinyASR')
     hash.update(b);let at=0;while(at<b.length){const {bytesWritten}=await fd.write(b,at,b.length-at,null);if(!bytesWritten)throw Error('Не удалось сохранить компонент');at+=bytesWritten}
     const pct=Math.min(100,Math.floor(100*(completed+n)/TOTAL));if(pct!==last){last=pct;progress(pct)}
    }
   }finally{await fd.close()}
   if(n!==a.size||hash.digest('hex')!==a.sha256)throw Error('Не совпала контрольная сумма TinyASR')
   completed+=n
  }
  signal.throwIfAborted();if(!authorized())throw Error('Сеанс изменился')
  if(!verify(stage))throw Error('Компоненты TinyASR не прошли итоговую проверку')
  if(fs.existsSync(target)){
   safeDir(target)
   if(verify(target)){cleanStage(root,stage);return pathsOf(target)}
   // Do not delete user files; quarantine only the explicitly reinstalled fixed component.
   fs.renameSync(target,path.join(root,'damaged-'+crypto.randomUUID()))
  }
  fs.renameSync(stage,target);progress(100);return pathsOf(target)
 }catch(e){cleanStage(root,stage);throw e}
}
function validatePCM(bytes){
 if(Object.prototype.toString.call(bytes)!=='[object ArrayBuffer]')throw Error('Неверный аудиобуфер')
 if(bytes.byteLength%4||bytes.byteLength<1600*4||bytes.byteLength>MAX_PCM*4)throw Error('Запись должна быть от 0,1 до 90 секунд')
 const pcm=new Float32Array(bytes)
 for(let i=0;i<pcm.length;i++)if(!Number.isFinite(pcm[i])||Math.abs(pcm[i])>1.01)throw Error('Неверный аудиосигнал')
 return bytes
}
function workerFile(){const f=path.join(__dirname,'voice-worker.js');return f.replace(/app\.asar([\\/])/,'app.asar.unpacked$1')}
function runWorker(paths,bytes,lang,signal,launch=(file,opts)=>new Worker(file,opts)){
 signal.throwIfAborted();validatePCM(bytes)
 if(!['ru','en','uk'].includes(lang))throw Error('Язык не поддерживается')
 const copy=bytes.slice(0)
 const w=launch(workerFile(),{workerData:{paths,pcm:copy,lang},transferList:[copy],resourceLimits:{maxOldGenerationSizeMb:256}})
 return new Promise((ok,no)=>{
  let done=false
  const stop=()=>finish(Error('Распознавание отменено'))
  const timer=setTimeout(()=>finish(Error('Время распознавания истекло')),120000);timer.unref?.()
  const finish=(e,text)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',stop);w.terminate().catch(()=>{});if(e)no(e);else ok(text)}
  signal.addEventListener('abort',stop,{once:true})
  w.once('message',m=>{if(m?.ok&&typeof m.text==='string'&&m.text.length<=50000)finish(null,m.text);else finish(Error('Не удалось распознать речь. '+String(m?.error||'').slice(0,250)))})
  w.once('error',()=>finish(Error('Не удалось запустить TinyASR')));w.once('exit',()=>finish(Error('TinyASR завершился до ответа')))
 })
}
function controller({base,request,authorized,inform,win}){
 let active=null
 const stop=()=>{permit.revoke();active?.abort()}
 function status(){let ready=false;try{ready=verify(path.join(componentRoot(base),COMMIT))}catch{};return {ready,busy:!!active,total:TOTAL,commit:COMMIT,license:'Apache-2.0'}}
 async function handle(op,a={}){
  if(op==='voice:cancel'){stop();return}
  if(op==='voice:revoke'){permit.revoke();return}
  if(!authorized())throw Error('Включите локальный режим')
  if(op==='voice:status')return status()
  if(active)throw Error('Дождитесь завершения голосовой операции')
  if(op==='voice:arm'){
   if(!status().ready)throw Error('Сначала установите TinyASR')
   permit.arm(win()?.webContents);return true
  }
  const ctrl=active=new AbortController(),signal=ctrl.signal
  const timer=setTimeout(stop,180000);timer.unref?.()
  try{
   if(op==='voice:install'){
    await install({base,request,authorized,signal,progress:percent=>inform({kind:'voice',percent})})
    return {...status(),busy:false}
   }
   if(op==='voice:transcribe'){
    permit.revoke()
    const dir=path.join(componentRoot(base),COMMIT)
    if(!verify(dir))throw Error('Сначала установите проверенные компоненты TinyASR')
    const text=await runWorker(pathsOf(dir),a.bytes,a.lang||'ru',signal)
    signal.throwIfAborted();if(!authorized())throw Error('Сеанс изменился')
    return {text}
   }
   throw Error('Неизвестная голосовая операция')
  }finally{clearTimeout(timer);active=null;permit.revoke()}
 }
 return {handle,stop,busy:()=>!!active,status}
}
module.exports={COMMIT,ASSETS,TOTAL,MAX_PCM,verify,install,validatePCM,runWorker,controller,componentRoot,pathsOf}
