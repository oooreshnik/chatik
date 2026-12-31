// Local-only capture lifecycle. No media or audio bytes leave this application.
const LIMIT=90000,MAX_BYTES=16_000_000
export function mountVoice({$,call,api,notify,decide,allowed,context,icon}){
 const button=$('voiceButton'),notice=$('voiceNotice'),status=$('voiceStatus'),progress=$('voiceProgress'),cancel=$('voiceCancel')
 let phase='idle',seq=0,stream=null,rec=null,chunks=[],size=0,timer=null,started=0,ctxKey='',hideTimer=null
 const key=()=>JSON.stringify(context())
 function stopTracks(){if(stream)for(const t of stream.getTracks())t.stop();stream=null}
 function stopTimer(){clearInterval(timer);timer=null}
 function render(message='',pct=null){
  button.hidden=!allowed()&&phase==='idle'
  button.title=phase==='recording'?'Остановить запись':'Голосовой ввод · локально';button.setAttribute('aria-label',button.title)
  button.replaceChildren(icon(phase==='recording'?'Square':'Mic'));button.classList.toggle('recording',phase==='recording')
  button.disabled=phase!=='idle'&&phase!=='recording'
  notice.hidden=phase==='idle'&&!message
  status.textContent=message
  progress.hidden=pct===null;if(pct!==null)progress.value=pct
  cancel.hidden=phase==='idle'
 }
 function idle(message=''){
  phase='idle';render(message);clearTimeout(hideTimer)
  if(message)hideTimer=setTimeout(()=>{if(phase==='idle')render()},6000)
 }
 async function cancelAll(message='Запись отменена'){
  if(phase==='idle')return
  seq++;stopTimer()
  const old=rec;rec=null;chunks=[];size=0
  try{if(old&&old.state!=='inactive')old.stop()}catch{}
  stopTracks()
  try{await call('voice:cancel')}catch{}
  try{await call('voice:revoke')}catch{}
  idle(message)
 }
 async function finish(){
  if(phase!=='recording'||!rec)return
  const id=seq,old=rec;phase='processing';stopTimer();render('Распознаю локально…')
  try{
   const end=new Promise((ok,no)=>{old.addEventListener('stop',ok,{once:true});old.addEventListener('error',()=>no(Error('Не удалось завершить запись')),{once:true})})
   old.stop();stopTracks();await call('voice:revoke').catch(()=>{});await end
   if(id!==seq||key()!==ctxKey||!allowed())return cancelAll('Черновик изменился')
   const blob=new Blob(chunks,{type:old.mimeType});rec=null;chunks=[];size=0
   if(!blob.size||blob.size>MAX_BYTES)throw Error('Запись пуста или слишком большая')
   const audio=new AudioContext()
   let decoded;try{decoded=await audio.decodeAudioData(await blob.arrayBuffer())}finally{await audio.close()}
   if(!decoded.duration||decoded.duration>91)throw Error('Запись должна быть не длиннее 90 секунд')
   const frames=Math.min(90*16000,Math.floor(decoded.duration*16000))
   if(frames<1600)throw Error('Запись слишком короткая')
   const off=new OfflineAudioContext(1,frames,16000),src=off.createBufferSource();src.buffer=decoded;src.connect(off.destination);src.start()
   const pcm=(await off.startRendering()).getChannelData(0).slice()
   if(id!==seq||key()!==ctxKey||!allowed())return cancelAll('Черновик изменился')
   const result=await call('voice:transcribe',{bytes:pcm.buffer,lang:'ru'})
   if(id!==seq||key()!==ctxKey||!allowed())return cancelAll('Черновик изменился')
   const text=typeof result?.text==='string'?result.text.trim():''
   if(!text){idle('Речь не распознана');return}
   const prompt=$('prompt'),sep=prompt.value.trim()?' ':''
   if(prompt.value.length+text.length+sep.length>prompt.maxLength)throw Error('Черновик слишком большой')
   prompt.value+=sep+text;prompt.dispatchEvent(new Event('input',{bubbles:true}));prompt.focus();prompt.setSelectionRange(prompt.value.length,prompt.value.length)
   idle('Текст добавлен в черновик')
  }catch(e){if(id===seq){stopTracks();rec=null;chunks=[];size=0;idle(String(e?.message||'Ошибка распознавания'));notify(String(e?.message||'Ошибка распознавания'))}}
 }
 async function start(){
  if(phase!=='idle'||!allowed())return
  const id=++seq;ctxKey=key();phase='checking';render('Проверяю TinyASR…')
  try{
   const info=await call('voice:status')
   if(id!==seq||!allowed()||key()!==ctxKey)return cancelAll('Черновик изменился')
   if(!info?.ready){
    phase='confirming';render('Требуется установка TinyASR')
    const mb=(Number(info?.total)||36235131)/1048576
    const accepted=await decide('Установить TinyASR?','Локальный русский распознаватель Telegram. Скачивание '+mb.toFixed(1)+' МБ через штатный прокси; аудио никогда не отправляется. Закреплённая версия TinyASR — Apache-2.0, Silero VAD — MIT. Системные программы не изменяются.','Скачать и установить','download')
    if(id!==seq)return
    if(!accepted||!allowed()||key()!==ctxKey){idle();return}
    phase='installing';render('Скачиваю TinyASR…',0)
    await call('voice:install')
    if(id!==seq||key()!==ctxKey)return
    idle('TinyASR готов. Нажмите микрофон для записи.')
    return
   }
   phase='requesting';render('Разрешение микрофона…')
   await call('voice:arm')
   if(id!==seq||!allowed()||key()!==ctxKey)return cancelAll('Запись отменена')
   const media=await navigator.mediaDevices.getUserMedia({video:false,audio:{channelCount:{ideal:1},echoCancellation:true,noiseSuppression:true}})
   if(id!==seq||!allowed()||key()!==ctxKey){for(const t of media.getTracks())t.stop();return cancelAll('Запись отменена')}
   stream=media;chunks=[];size=0
   const preferred='audio/webm;codecs=opus';rec=new MediaRecorder(stream,MediaRecorder.isTypeSupported(preferred)?{mimeType:preferred}:undefined)
   rec.ondataavailable=e=>{
    if(id!==seq||!e.data?.size)return
    size+=e.data.size;if(size>MAX_BYTES){cancelAll('Запись слишком большая');return}
    chunks.push(e.data)
   }
   rec.onerror=()=>cancelAll('Ошибка микрофона')
   for(const t of stream.getTracks())t.addEventListener('ended',()=>{if(id===seq&&phase==='recording')cancelAll('Микрофон отключён')},{once:true})
   started=Date.now();phase='recording';render('Запись · 0:00 / 1:30');rec.start(500)
   timer=setInterval(()=>{
    if(id!==seq||key()!==ctxKey||!allowed())return cancelAll('Черновик изменился')
    const sec=Math.floor((Date.now()-started)/1000)
    if(Date.now()-started>=LIMIT)return finish()
    const label=Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');status.textContent='Запись · '+label+' / 1:30'
   },250)
  }catch(e){if(id===seq){stopTracks();rec=null;chunks=[];size=0;await call('voice:revoke').catch(()=>{});idle(String(e?.message||'Не удалось начать запись'))}}
 }
 button.onclick=()=>phase==='recording'?finish():start()
 cancel.onclick=()=>cancelAll()
 api.event(e=>{if(e?.kind==='voice'&&phase==='installing'&&Number.isFinite(e.percent))render(e.percent===100?'Проверяю SHA-256…':'Скачиваю TinyASR · '+e.percent+'%',e.percent)})
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&phase==='recording')cancelAll('Запись отменена: окно скрыто')})
 window.addEventListener('pagehide',()=>{stopTracks();stopTimer();call('voice:cancel').catch(()=>{})})
 return {cancel:cancelAll,active:()=>phase!=='idle',sync(){if(phase!=='idle'&&(!allowed()||key()!==ctxKey))cancelAll('Черновик изменился');else if(phase==='idle')render(notice.hidden?'':status.textContent)}}
}
