// Push-to-talk fallback. TinyASR converts locally; only the editable text goes to Gemini.
export function mountFallback({dialog,call,api,allowed,activate,deactivate}){
 const el=(tag,attrs={},text='')=>{let e=document.createElement(tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);e.textContent=text;return e}
 const panel=el('section',{class:'assistant-fallback',hidden:''}),heading=el('h3',{},'Экономный резервный режим')
 const description=el('small',{},'TinyASR локально → Gemini 3.5 Flash-Lite → локальная озвучка (по умолчанию) или Google Cloud TTS. Генерация текста всё ещё требует Gemini API. Не живой VAD: записывайте реплику и проверяйте текст. Без поиска, памяти и команд приложения.')
 const output=el('select',{'aria-label':'Озвучка ответа'});output.append(el('option',{value:'local'},'Локально — выбранный голос Windows / Piper'),el('option',{value:'cloud'},'Google Cloud TTS'))
 const token=el('input',{type:'password',placeholder:'Google Cloud OAuth access token',autocomplete:'off','aria-label':'OAuth access token'})
 const project=el('input',{placeholder:'Google Cloud project ID',autocomplete:'off','aria-label':'Google Cloud project ID'})
 const credentialHelp=el('small',{},'Отдельный OAuth-токен Google Cloud с Cloud TTS и billing, например из gcloud auth application-default print-access-token. Не сохраняется после разговора. Доступ аккаунта проверится при первой реплике; платная тарификация возможна.')
 const begin=el('button',{type:'button'},'Начать резервный разговор'),back=el('button',{type:'button'},'Назад')
 const status=el('p',{role:'status'}),log=el('div',{class:'assistant-transcript',role:'log'})
 const draft=el('textarea',{placeholder:'Распознанный текст или ввод вручную',maxlength:'2000',rows:'2',hidden:''})
 const record=el('button',{type:'button',hidden:''},'Записать реплику'),send=el('button',{type:'button',hidden:''},'Отправить текст'),end=el('button',{type:'button',hidden:''},'Завершить резервный разговор')
 const controls=el('div',{class:'assistant-live-controls'});controls.append(begin,back,record,send,end)
 panel.append(heading,description,output,token,project,credentialHelp,status,log,draft,controls);dialog.append(panel)
 let id='',seq=0,stream=null,rec=null,chunks=[],size=0,timer=null,doing=false,audio=null,url='',last=null
 function stopTracks(){for(const t of stream?.getTracks()||[])t.stop();stream=null}
 function stopAudio(){if(audio){audio.pause();audio.src='';audio=null}if(url){URL.revokeObjectURL(url);url=''}}
 function setSession(active){
  for(const x of [output,begin,back])x.hidden=active
  for(const x of [token,project,credentialHelp])x.hidden=active||output.value!=='cloud'
  for(const x of [record,send,end,draft])x.hidden=!active
 }
 function clearLocal(){seq++;clearTimeout(timer);const old=rec;rec=null;if(old&&old.state!=='inactive')try{old.stop()}catch{};stopTracks();chunks=[];size=0;stopAudio();if(doing)call('voice:cancel').catch(()=>{});doing=false;token.value='';id='';draft.value='';setSession(false)}
 async function close(){clearLocal();await call('assistant:fallback:stop').catch(()=>{});panel.hidden=true;deactivate()}
 function open(){activate();panel.hidden=false;setSession(false);status.textContent='';log.replaceChildren();project.value='';token.value=''}
 back.onclick=close;end.onclick=close
 output.onchange=()=>setSession(false)
 begin.onclick=async()=>{if(!allowed()||doing)return;doing=true;try{
  const result=await call('assistant:fallback:begin',{token:token.value,project:project.value,output:output.value})
  token.value='';id=result.id;status.textContent='Готов. Запишите реплику или введите текст.';setSession(true)
 }catch(e){token.value='';status.textContent=String(e?.message||'Режим недоступен.')}finally{doing=false}}
 async function transcribe(){
  if(!rec)return;const old=rec,turn=seq;rec=null;clearTimeout(timer);record.disabled=true;record.textContent='Распознаю…';status.textContent='Распознавание TinyASR локально.'
  try{
   const stopped=new Promise((ok,no)=>{old.addEventListener('stop',ok,{once:true});old.addEventListener('error',()=>no(Error('Запись прервана.')),{once:true})})
   old.stop();stopTracks();await call('voice:revoke');await stopped
   const blob=new Blob(chunks,{type:old.mimeType});chunks=[];size=0
   if(turn!==seq)return
   if(!blob.size)throw Error('Запись пуста.')
   const ctx=new AudioContext();let decoded;try{decoded=await ctx.decodeAudioData(await blob.arrayBuffer())}finally{await ctx.close()}
   const frames=Math.min(16000*60,Math.floor(decoded.duration*16000));if(frames<1600)throw Error('Запись слишком короткая.')
   const off=new OfflineAudioContext(1,frames,16000),src=off.createBufferSource();src.buffer=decoded;src.connect(off.destination);src.start()
   const pcm=(await off.startRendering()).getChannelData(0).slice()
   if(turn!==seq)return
   const result=await call('voice:transcribe',{bytes:pcm.buffer,lang:'ru'})
   if(turn!==seq)return
   draft.value=String(result?.text||'').slice(0,2000);status.textContent='Проверьте текст перед отправкой.';draft.focus()
  }catch(e){if(turn===seq)status.textContent=String(e?.message||'Не удалось распознать речь.')}
  finally{if(turn===seq){doing=false;record.disabled=false;send.disabled=false;record.textContent='Записать реплику'}}
 }
 record.onclick=async()=>{
  if(rec)return transcribe()
  if(!id||doing||!allowed())return
  doing=true;const turn=++seq;stopAudio();send.disabled=true
  try{
   const info=await call('voice:status')
   if(!info?.ready)throw Error('Установите TinyASR через обычную кнопку микрофона и вернитесь в резервный режим.')
   await call('voice:arm')
   const media=await navigator.mediaDevices.getUserMedia({video:false,audio:{channelCount:{ideal:1},echoCancellation:true,noiseSuppression:true}})
   if(turn!==seq){media.getTracks().forEach(t=>t.stop());return}
   stream=media;const mime='audio/webm;codecs=opus';rec=new MediaRecorder(stream,MediaRecorder.isTypeSupported(mime)?{mimeType:mime}:undefined)
   chunks=[];size=0;rec.ondataavailable=e=>{if(turn===seq&&e.data.size){chunks.push(e.data);size+=e.data.size;if(size>8*1024*1024&&rec)transcribe()}}
   rec.start(300);record.textContent='Стоп и распознать';status.textContent='Запись…';timer=setTimeout(()=>transcribe(),60000)
  }catch(e){if(turn===seq){stopTracks();await call('voice:revoke').catch(()=>{});doing=false;send.disabled=false;record.textContent='Записать реплику';status.textContent=String(e?.message||'Не удалось начать запись.')}}
 }
 send.onclick=async()=>{
  if(!id||doing||!draft.value.trim()||!allowed())return
  doing=true;record.disabled=true;send.disabled=true;stopAudio()
  const text=draft.value.trim(),turn=seq;draft.value='';log.append(el('p',{},'Вы: '+text));last=el('p',{},'Чатик: ');log.append(last);status.textContent='Gemini отвечает…'
  try{await call('assistant:fallback:ask',{id,text});if(turn===seq&&!audio)status.textContent='Ответ готов.'}catch(e){if(turn===seq)status.textContent=String(e?.message||'Ответ не получен.')}
  finally{if(turn===seq){doing=false;record.disabled=false;send.disabled=false;while(log.children.length>40)log.firstElementChild.remove()}}
 }
 api.event(e=>{
  if(e?.type!=='assistant-fallback'||e.id!==id)return
  if(e.kind==='ended'){clearLocal();status.textContent='Резервный разговор завершён.'}
  if(e.kind==='text'&&last){last.textContent+=String(e.text||'');log.scrollTop=log.scrollHeight}
  if(e.kind==='usage')status.textContent='Токены: '+(e.usageKnown?e.inputTokens+' / '+e.outputTokens:'нет точных данных')+' · TTS: '+e.ttsCharacters+' симв. · оценка $'+Number(e.estimateUSD||0).toFixed(4)
  if(e.kind==='audio'){try{
   stopAudio();const raw=atob(e.data),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0))
   url=URL.createObjectURL(new Blob([bytes],{type:e.mime==='audio/wav'?'audio/wav':'audio/mpeg'}));audio=new Audio(url);audio.onended=()=>stopAudio()
   audio.play().catch(()=>{status.textContent+=' · нажмите новую реплику, если воспроизведение заблокировано.'})
  }catch{status.textContent+=' · звук не воспроизведён.'}}
 })
 return {open,close,release(){clearLocal();panel.hidden=true}}
}
