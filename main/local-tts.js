'use strict'
// Optional, profile-local CPU TTS. No third-party model/runtime in Chatik installer.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib'),{spawn}=require('node:child_process')
const MANIFEST=require('./local-tts-manifest.json')
const MAX_TEXT=1500,MAX_WAV=12*1024*1024,MAX_UNPACKED=450*1024*1024
const ALLOWED=new Set(['www.python.org','files.pythonhosted.org','huggingface.co','cas-bridge.xethub.hf.co','cdn-lfs.huggingface.co','cdn-lfs.hf.co','cdn-lfs-us-1.hf.co','cdn-lfs-eu-1.hf.co','us.aws.cdn.hf.co','eu.aws.cdn.hf.co'])
const eq=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const canonical=p=>fs.realpathSync.native(p)
const fail=()=>Error('Компонент локальной озвучки повреждён или недоступен.')
function safeDir(p){let s=fs.lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||!eq(canonical(p),p))throw fail();return p}
function regular(p){const s=fs.lstatSync(p);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||!eq(canonical(p),p))throw fail();return s}
function child(root,rel){
 if(typeof rel!=='string'||!rel||rel.length>512||rel.includes('\\')||rel.startsWith('/')||/[\0-\x1f<>:"|?*]/.test(rel))throw fail()
 for(const segment of rel.split('/'))if(!segment||segment==='.'||segment==='..'||/[\s.]$/.test(segment)||/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(segment))throw fail()
 const full=path.resolve(root,...rel.split('/'));if(!eq(path.relative(root,full).replaceAll('\\','/'),rel))throw fail();return full
}
function componentRoot(base,create=false){const root=path.join(canonical(base),'tts-local');if(create)try{fs.mkdirSync(root,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}return fs.existsSync(root)?safeDir(root):root}
function tree(root,skipReceipt=true){
 safeDir(root);const result=[];let total=0
 function walk(dir){
  safeDir(dir)
  for(const name of fs.readdirSync(dir)){const full=path.join(dir,name),rel=path.relative(root,full).replaceAll('\\','/');child(root,rel)
   const st=fs.lstatSync(full)
   if(st.isDirectory()&&!st.isSymbolicLink()){walk(full);continue}
   regular(full)
   if(skipReceipt&&rel==='receipt.enc')continue
   total+=st.size;if(total>MAX_UNPACKED||result.length>30000)throw fail()
   result.push({rel,size:st.size,hash:sha(fs.readFileSync(full))})
  }
 }
 walk(root);return result.sort((a,b)=>a.rel.localeCompare(b.rel,'en'))
}
function removeOwn(root,target,kind){
 if(path.dirname(target)!==root||!(kind==='stage'?/^install-[a-f0-9-]{36}$/.test(path.basename(target)):kind==='run'?/^run-[a-f0-9-]{36}$/.test(path.basename(target)):path.basename(target)===kind))throw fail()
 if(!fs.existsSync(target))return
 safeDir(root)
 // Check containment/link types without reading potentially corrupted or enormous files.
 function scan(dir){safeDir(dir);for(const n of fs.readdirSync(dir)){const full=path.join(dir,n),st=fs.lstatSync(full);if(st.isSymbolicLink())throw fail();if(st.isDirectory())scan(full);else regular(full)}}
 scan(target);fs.rmSync(target,{recursive:true,force:false})
}
function manifestCheck(m=MANIFEST){
 if(!m||typeof m.id!=='string'||!/^piper-[a-zA-Z0-9.-]+$/.test(m.id)||!Array.isArray(m.files)||m.files.length<4||m.files.length>20)throw fail()
 let bytes=0,names=new Set()
 for(const a of m.files){
  if(typeof a.filename!=='string'||a.filename.includes('/')||a.filename.includes('\\')||names.has(a.filename.toLowerCase())||!Number.isSafeInteger(a.bytes)||a.bytes<=0||a.bytes>100e6||!/^([a-f0-9]{64})$/.test(a.sha256)||!['python','wheel','model'].includes(a.kind))throw fail()
  const u=new URL(a.url);if(u.protocol!=='https:'||u.port||u.username||u.password||!ALLOWED.has(u.hostname))throw fail()
  names.add(a.filename.toLowerCase());bytes+=a.bytes
 }
 if(bytes!==m.bytes||bytes>250e6)throw fail()
 return sha(Buffer.from(JSON.stringify(m)))
}
function verifiedTree(dir,manifest,openReceipt){
 try{
  safeDir(dir);regular(path.join(dir,'receipt.enc'))
  const receipt=openReceipt(fs.readFileSync(path.join(dir,'receipt.enc')))
  if(!receipt||receipt.manifest!==manifestCheck(manifest)||receipt.test!==true||!Array.isArray(receipt.files))return false
  return JSON.stringify(tree(dir))===JSON.stringify(receipt.files)
 }catch{return false}
}
async function requestPublic(request,url,signal){
 let current=new URL(url)
 for(let redirects=0;redirects<=5;redirects++){
  signal.throwIfAborted()
  if(current.protocol!=='https:'||current.username||current.password||current.port||!ALLOWED.has(current.hostname))throw Error('Запрещён адрес компонента озвучки.')
  const r=await request(current.href,{method:'GET',signal,publicRedirect:true})
  if(r?.ok&&r.body)return r.body
  if(![301,302,303,307,308].includes(r?.status)||typeof r.location!=='string'||r.location.length>8192)throw Error('Не удалось скачать компонент через защищённый маршрут.')
  try{await r.body?.cancel?.()}catch{}
  current=new URL(r.location,current)
 }
 throw Error('Слишком много перенаправлений компонента.')
}
async function download(a,dest,{request,signal,authorized,onChunk}){
 const body=await requestPublic(request,a.url,signal),fd=await fs.promises.open(dest,'wx',0o600),hash=crypto.createHash('sha256');let n=0
 try{
  for await(const chunk of body){
   signal.throwIfAborted();if(!authorized())throw Error('Доступ завершён.')
   const b=Buffer.from(chunk);n+=b.length;if(n>a.bytes)throw Error('Неверный размер компонента.')
   hash.update(b);let at=0;while(at<b.length){const {bytesWritten}=await fd.write(b,at,b.length-at,null);if(!bytesWritten)throw fail();at+=bytesWritten}
   onChunk(n)
  }
 }finally{await fd.close()}
 if(n!==a.bytes||hash.digest('hex')!==a.sha256)throw Error('Проверка SHA-256 компонента не пройдена.')
}
// Bounded ZIP extraction (verified archives only). No extension execution or shell tool.
function unzip(file,destination,{wheel=false,max=MAX_UNPACKED,signal}={}){
 regular(file);safeDir(destination);const b=fs.readFileSync(file)
 let end=-1
 for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(b.readUInt32LE(i)===0x06054b50&&i+22+b.readUInt16LE(i+20)===b.length){end=i;break}
 if(end<0||b.readUInt16LE(end+4)||b.readUInt16LE(end+6))throw fail()
 const count=b.readUInt16LE(end+10),size=b.readUInt32LE(end+12),off=b.readUInt32LE(end+16)
 if(count!==b.readUInt16LE(end+8)||!count||count>30000||off+size!==end)throw fail()
 let cursor=off,total=0
 const names=new Set()
 for(let i=0;i<count;i++){
  signal?.throwIfAborted()
  if(cursor+46>end||b.readUInt32LE(cursor)!==0x02014b50)throw fail()
  const flags=b.readUInt16LE(cursor+8),method=b.readUInt16LE(cursor+10),compressed=b.readUInt32LE(cursor+20),plain=b.readUInt32LE(cursor+24),nl=b.readUInt16LE(cursor+28),xl=b.readUInt16LE(cursor+30),cl=b.readUInt16LE(cursor+32),attrs=b.readUInt32LE(cursor+38),local=b.readUInt32LE(cursor+42)
  if(cursor+46+nl+xl+cl>end||!nl||(flags&1)||![0,8].includes(method)||compressed>100e6||plain>MAX_UNPACKED||local+30>off)throw fail()
  const mode=(attrs>>>16)&0xf000;if(mode&&![0x8000,0x4000].includes(mode))throw fail()
  let rel=new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(cursor+46,cursor+46+nl)),dir=rel.endsWith('/')
  cursor+=46+nl+xl+cl
  if(dir){rel=rel.slice(0,-1);child(destination,rel);continue}
  if(wheel&&/^[^/]+\.data\//.test(rel)){
   const match=/^[^/]+\.data\/(purelib|platlib)\/(.+)$/.exec(rel)
   if(!match){child(destination,rel);continue}rel=match[2]
  }
  const dest=child(destination,rel),key=rel.toLowerCase()
  if(names.has(key)||fs.existsSync(dest))throw fail();names.add(key)
  if(b.readUInt32LE(local)!==0x04034b50||b.readUInt16LE(local+8)!==method||b.readUInt16LE(local+6)!==flags)throw fail()
  const ln=b.readUInt16LE(local+26),lx=b.readUInt16LE(local+28),start=local+30+ln+lx
  if(start>off||start+compressed>off)throw fail()
  total+=plain;if(total>max)throw fail()
  const bytes=method===0?b.subarray(start,start+compressed):zlib.inflateRawSync(b.subarray(start,start+compressed),{maxOutputLength:Math.max(plain,1)})
  if(bytes.length!==plain)throw fail()
  fs.mkdirSync(path.dirname(dest),{recursive:true});safeDir(path.dirname(dest));fs.writeFileSync(dest,bytes,{flag:'wx',mode:0o600})
 }
 if(cursor!==end)throw fail()
 return total
}
function wavCheck(b){
 if(!Buffer.isBuffer(b)||b.length<44||b.length>MAX_WAV||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WAVE'||b.readUInt32LE(4)+8!==b.length)throw Error('Некорректный WAV от локальной озвучки.')
 let fmt=false,pcm=0
 for(let i=12;i+8<=b.length;){const n=b.readUInt32LE(i+4),start=i+8;if(start+n>b.length)throw fail()
  const tag=b.toString('ascii',i,i+4)
  if(tag==='fmt '&&n>=16){const format=b.readUInt16LE(start),channels=b.readUInt16LE(start+2),rate=b.readUInt32LE(start+4),bits=b.readUInt16LE(start+14);fmt=format===1&&[1,2].includes(channels)&&rate>=8000&&rate<=96000&&bits===16}
  if(tag==='data')pcm=n
  i=start+n+(n%2)
 }
 if(!fmt||pcm<1000)throw Error('Локальная озвучка не вернула PCM.')
 return b
}
function childEnv(cwd,extra={}){
 const root=process.env.SystemRoot||'C:\\Windows'
 return {SystemRoot:root,WINDIR:root,PATH:path.join(root,'System32'),TEMP:cwd,TMP:cwd,...extra}
}
function runChild(exe,args,{cwd,signal,env={},timeout=90000,launch=spawn}={}){
 return new Promise((ok,no)=>{
  signal?.throwIfAborted();let child,done=false,stdout=[],n=0,timer,killTimer,stopping=null
  function finish(err){if(done)return;done=true;clearTimeout(timer);clearTimeout(killTimer);signal?.removeEventListener('abort',stop);err?no(err):ok(Buffer.concat(stdout))}
  function terminate(err){
   if(done||stopping)return;stopping=err
   try{child?.kill()}catch{}
   killTimer=setTimeout(()=>finish(stopping),3000);killTimer.unref?.()
  }
  const stop=()=>terminate(Error('Локальная озвучка остановлена.'))
  try{child=launch(exe,args,{cwd,env:childEnv(cwd,env),windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']})}catch{return finish(fail())}
  timer=setTimeout(()=>terminate(Error('Истекло время локальной озвучки.')),timeout);timer.unref?.()
  signal?.addEventListener('abort',stop,{once:true})
  child.stdout.on('data',x=>{n+=x.length;if(n>256000)return terminate(fail());stdout.push(Buffer.from(x))});child.stderr.resume()
  child.once('error',()=>finish(stopping||fail()));child.once('close',code=>finish(stopping||(code===0?null:Error('Локальный движок не завершил синтез.'))))
 })
}
const powershell=()=>path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
const PS_LIST="[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Speech; $s=[System.Speech.Synthesis.SpeechSynthesizer]::new(); try { @($s.GetInstalledVoices()|Where-Object {$_.Enabled -and $_.VoiceInfo.Culture.Name -like 'ru*'}|ForEach-Object {[pscustomobject]@{name=$_.VoiceInfo.Name;culture=$_.VoiceInfo.Culture.Name}})|ConvertTo-Json -Compress } finally {$s.Dispose()}"
const PS_SAPI="Add-Type -AssemblyName System.Speech; $s=[System.Speech.Synthesis.SpeechSynthesizer]::new(); try { $voice=$s.GetInstalledVoices()|Where-Object {$_.Enabled -and $_.VoiceInfo.Culture.Name -like 'ru*' -and $_.VoiceInfo.Name -ceq $env:CHATIK_TTS_VOICE}|Select-Object -First 1; if(-not $voice){throw 'Russian SAPI voice unavailable'}; $s.SelectVoice($voice.VoiceInfo.Name); $s.SetOutputToWaveFile($env:CHATIK_TTS_OUT); $text=[IO.File]::ReadAllText($env:CHATIK_TTS_TEXT,[Text.Encoding]::UTF8); $s.Speak($text); $s.SetOutputToNull() } finally {$s.Dispose()}"
async function sapiList(cwd,signal,run=runChild){
 if(process.platform!=='win32'&&run===runChild)return []
 const b=await run(powershell(),['-NoProfile','-NonInteractive','-Command',PS_LIST],{cwd,signal,timeout:15000})
 const parsed=b.toString('utf8').trim();if(!parsed)return []
 let x=JSON.parse(parsed);if(!Array.isArray(x))x=[x]
 return x.filter(v=>typeof v?.name==='string'&&v.name.length<=200&&/^ru(?:-|$)/i.test(v.culture)).map(v=>({name:v.name,culture:v.culture}))
}
const PS_ONECORE_LIST="[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); [Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]::AllVoices | Where-Object {$_.Language -like 'ru*'} | ForEach-Object {[pscustomobject]@{name=$_.DisplayName;culture=$_.Language}} | ConvertTo-Json -Compress"
const PS_ONECORE="Add-Type -AssemblyName System.Runtime.WindowsRuntime; $null=[Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]; $null=[Windows.Media.SpeechSynthesis.SpeechSynthesisStream,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]; $voice=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices|Where-Object {$_.Language -like 'ru*' -and $_.DisplayName -ceq $env:CHATIK_TTS_VOICE}|Select-Object -First 1; if(-not $voice){throw 'Russian Windows voice unavailable'}; $s=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::new(); try {$s.Voice=$voice; $text=[IO.File]::ReadAllText($env:CHATIK_TTS_TEXT,[Text.Encoding]::UTF8); $o=$s.SynthesizeTextToStreamAsync($text); $m=[System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object {$_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*'}|Select-Object -First 1; if(-not $m){throw 'Windows speech async bridge unavailable'}; $t=$m.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream]).Invoke($null,@($o)); $t.Wait(); $stream=$t.Result; try {$read=[System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream); $out=[IO.File]::Open($env:CHATIK_TTS_OUT,[IO.FileMode]::CreateNew); try {$read.CopyTo($out)}finally{$out.Dispose();$read.Dispose()}}finally{$stream.Dispose()}}finally{$s.Dispose()}"
async function onecoreList(cwd,signal,run=runChild){
 if(process.platform!=='win32'&&run===runChild)return []
 const b=await run(powershell(),['-NoProfile','-NonInteractive','-Command',PS_ONECORE_LIST],{cwd,signal,timeout:15000})
 const parsed=b.toString('utf8').trim();if(!parsed)return []
 let x=JSON.parse(parsed);if(!Array.isArray(x))x=[x]
 return x.filter(v=>typeof v?.name==='string'&&v.name.length<=200&&/^ru(?:-|$)/i.test(v.culture)).map(v=>({name:v.name,culture:v.culture}))
}
async function windowsList(cwd,signal,run=runChild){
 let sapi=[],core=[]
 try{sapi=await sapiList(cwd,signal,run)}catch{}
 signal?.throwIfAborted()
 try{core=await onecoreList(cwd,signal,run)}catch{}
 signal?.throwIfAborted()
 return [...sapi.map(x=>({...x,engine:'sapi'})),...core.map(x=>({...x,engine:'onecore'}))]
}
async function piperSpeak(component,textFile,wav,signal,run=runChild){
 const exe=child(component,'runtime/python.exe'),model=child(component,'model/ru_RU-denis-medium.onnx'),config=child(component,'model/ru_RU-denis-medium.onnx.json')
 for(const f of [exe,model,config])regular(f)
 // The official 1.9.3 CLI module is piper_tts. Input by file keeps text out of argv.
 await run(exe,['-I','-B','-X','utf8','-m','piper_tts','-m',model,'-f',wav,'--input-file',textFile],{cwd:path.dirname(wav),signal,timeout:90000,env:{PATH:path.dirname(exe)+';'+path.join(process.env.SystemRoot||'C:\\Windows','System32')}})
}
async function synthesize({root,engine,component,text,voice,signal,run=runChild}){
 if(typeof text!=='string'||!text.trim()||text.length>MAX_TEXT||text.includes('\0'))throw Error('Введите до '+MAX_TEXT+' символов для озвучки.')
 const dir=path.join(root,'run-'+crypto.randomUUID());fs.mkdirSync(dir,{mode:0o700})
 const textFile=path.join(dir,'input.txt'),wav=path.join(dir,'output.wav')
 try{
  fs.writeFileSync(textFile,text.trim(),'utf8')
  if(engine==='piper')await piperSpeak(component,textFile,wav,signal,run)
  else if(engine==='sapi'||engine==='onecore'){
   let voices
   try{voices=await (engine==='sapi'?sapiList:onecoreList)(dir,signal,run)}catch{voices=[]}
   signal?.throwIfAborted()
   // Only the unconfigured Windows default may choose the other installed local backend.
   if(!voices.length&&!voice&&engine==='sapi'){engine='onecore';try{voices=await onecoreList(dir,signal,run)}catch{voices=[]}}
   const chosen=voices.find(x=>x.name===voice)||(!voice?voices[0]:null)
   if(!chosen)throw Error('Установленный русский голос Windows не найден. Выберите другой голос или Piper в настройках.')
   await run(powershell(),['-NoProfile','-NonInteractive','-Command',engine==='sapi'?PS_SAPI:PS_ONECORE],{cwd:dir,signal,env:{CHATIK_TTS_VOICE:chosen.name,CHATIK_TTS_OUT:wav,CHATIK_TTS_TEXT:textFile}})
  }else throw Error('Неизвестный локальный движок.')
  signal?.throwIfAborted();if(regular(wav).size>MAX_WAV)throw fail()
  return wavCheck(fs.readFileSync(wav))
 }finally{try{removeOwn(root,dir,'run')}catch{}}
}
async function install({base,manifest=MANIFEST,request,authorized,signal,seal,openReceipt,progress=()=>{},run=runChild,allowPlatform=false}){
 manifestCheck(manifest)
 if(!allowPlatform&&(process.platform!=='win32'||process.arch!=='x64'))throw Error('Piper доступен пока только на Windows x64.')
 if(!authorized())throw Error('Доступ недоступен.')
 const root=componentRoot(base,true),target=path.join(root,manifest.id)
 if(verifiedTree(target,manifest,openReceipt))return true
 if(fs.existsSync(target))throw Error('Повреждённый компонент. Удалите его перед повторной установкой.')
 const stage=path.join(root,'install-'+crypto.randomUUID());fs.mkdirSync(stage,{mode:0o700})
 for(const folder of ['runtime','site','model'])fs.mkdirSync(path.join(stage,folder),{mode:0o700})
 let completed=0,expanded=0
 try{
  for(const a of manifest.files){
   signal.throwIfAborted();if(!authorized())throw Error('Доступ завершён.')
   const tmp=child(stage,a.filename)
   await download(a,tmp,{request,authorized,signal,onChunk:n=>progress({phase:'download',bytes:completed+n,total:manifest.bytes,percent:Math.min(95,Math.floor((completed+n)/manifest.bytes*95))})})
   completed+=a.bytes
   if(a.kind==='model'){fs.renameSync(tmp,child(path.join(stage,'model'),a.filename));expanded+=a.bytes}
   else{expanded+=unzip(tmp,path.join(stage,a.kind==='python'?'runtime':'site'),{wheel:a.kind==='wheel',max:MAX_UNPACKED-expanded,signal});fs.unlinkSync(tmp)}
   if(expanded>MAX_UNPACKED)throw fail()
  }
  const pth=child(stage,'runtime/python314._pth');regular(pth);fs.writeFileSync(pth,'python314.zip\n.\n../site\n','utf8')
  signal.throwIfAborted();progress({phase:'verify',bytes:manifest.bytes,total:manifest.bytes,percent:96})
  // Non-playing Russian sample in private temporary directory; fail closed if actual engine fails.
  await synthesize({root,component:stage,engine:'piper',text:'Привет! Это проверка локальной озвучки Чатика.',signal,run})
  signal.throwIfAborted();if(!authorized())throw Error('Доступ завершён.')
  const receipt={manifest:manifestCheck(manifest),test:true,files:tree(stage)}
  const data=seal(receipt);if(!Buffer.isBuffer(data)||data.length<8)throw Error('Защищённое хранилище недоступно.')
  fs.writeFileSync(path.join(stage,'receipt.enc'),data,{flag:'wx',mode:0o600})
  fs.renameSync(stage,target);progress({phase:'ready',bytes:manifest.bytes,total:manifest.bytes,percent:100});return true
 }catch(e){try{removeOwn(root,stage,'stage')}catch{};throw e}
}
function createLocalTTS({base,request,authorized,emit=()=>{},seal,openReceipt,manifest=MANIFEST,run=runChild,loadSettings=()=>({}),saveSettings=()=>{}}){
 let active=null
 const stop=()=>active?.abort()
 function prefs(){
  const p=loadSettings().localTts||{}
  return {engine:['sapi','onecore','piper'].includes(p.engine)?p.engine:'sapi',voice:typeof p.voice==='string'&&p.voice.length<=200?p.voice:'',autoRead:p.autoRead===true}
 }
 function status(){
  let installed=false,ready=false
  try{const dir=path.join(componentRoot(base),manifest.id);installed=fs.existsSync(dir);if(installed)ready=verifiedTree(dir,manifest,openReceipt)}catch{}
  return {installed,ready,busy:!!active,bytes:manifest.bytes,estimatedDiskMax:MAX_UNPACKED,manifestId:manifest.id,voice:manifest.voice,license:manifest.notice,preference:prefs(),platform:process.platform==='win32'&&process.arch==='x64'}
 }
 async function handle(op,v={}){
  if(op==='tts-local:cancel'){stop();return {ok:true}}
  if(!authorized())throw Error('Доступ недоступен.')
  if(op==='tts-local:status')return status()
  if(op==='tts-local:preference')return prefs()
  if(active)throw Error('Дождитесь окончания операции озвучки.')
  const ctrl=active=new AbortController(),signal=ctrl.signal
  try{
   if(op==='tts-local:list-sapi')return sapiList(componentRoot(base,true),signal,run)
   if(op==='tts-local:list-windows')return windowsList(componentRoot(base,true),signal,run)
   if(op==='tts-local:select'){
    if(!['sapi','onecore','piper'].includes(v.engine))throw Error('Выберите установленный голос.')
    const root=componentRoot(base,true)
    if(v.engine==='piper'&&!verifiedTree(path.join(root,manifest.id),manifest,openReceipt))throw Error('Сначала установите Piper.')
    if(v.engine!=='piper'){
     const list=await windowsList(root,signal,run)
     if(!list.some(x=>x.engine===v.engine&&x.name===v.voice))throw Error('Выберите доступный голос Windows.')
    }
    const next={engine:v.engine,voice:v.engine==='piper'?'':v.voice,autoRead:v.autoRead===true}
    const settings=loadSettings();saveSettings({...settings,localTts:next});return next
   }
   if(op==='tts-local:install'){
    if(v.consent!==true||v.id!==manifest.id)throw Error('Подтвердите установку выбранного компонента.')
    await install({base,manifest,request,authorized,signal,seal,openReceipt,run,progress:x=>emit({kind:'tts-local:progress',...x})})
    return {...status(),busy:false}
   }
   if(op==='tts-local:remove'){
    if(v.confirm!==true||v.id!==manifest.id)throw Error('Подтвердите удаление компонента.')
    const root=componentRoot(base);if(fs.existsSync(root))removeOwn(root,path.join(root,manifest.id),manifest.id)
    if(prefs().engine==='piper'){const settings=loadSettings();saveSettings({...settings,localTts:{engine:'sapi',voice:'',autoRead:false}})}
    return {...status(),busy:false}
   }
   if(op==='tts-local:speak'){
    const root=componentRoot(base,true),component=path.join(root,manifest.id),p=prefs(),engine=v.engine||p.engine,voice=v.voice??p.voice
    if(engine==='piper'&&!verifiedTree(component,manifest,openReceipt))throw Error('Сначала установите и проверьте Piper.')
    const wav=await synthesize({root,component,engine,text:v.text,voice,signal,run})
    if(!authorized())throw Error('Доступ завершён.')
    return {mime:'audio/wav',data:wav.toString('base64')}
   }
   throw Error('Неизвестная команда локальной озвучки.')
  }finally{active=null}
 }
 return {handle,stop,busy:()=>!!active,status}
}
module.exports={MANIFEST,manifestCheck,requestPublic,download,unzip,wavCheck,sapiList,onecoreList,windowsList,synthesize,install,createLocalTTS,verifiedTree,removeOwn}
