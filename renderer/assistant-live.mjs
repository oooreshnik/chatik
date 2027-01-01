import {assistantView} from './assistant-view.mjs'
import {mountFallback} from './assistant-fallback.mjs'
// Separate voice dialogue: TinyASR remains the editable draft microphone.
import {pcm16} from './assistant-pcm.mjs'
export {pcm16}
export function mountAssistant({call,api,notify,allowed,context,profileId=()=>'',prepareScope=async()=>true,lite=()=>false,beforeStart=()=>{},openMemory,openSource}){
 const make=(tag,attrs={},text='')=>{const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);el.textContent=text;return el}
 const title='Живой голосовой разговор'
 const button=make('button',{type:'button',id:'assistantLiveButton',title,'aria-label':title},'◉')
 const mic=document.getElementById('voiceButton');if(!mic)return {sync(){}}
 ;(document.getElementById('attach')||mic).after(button)
 const view=assistantView(button)
 let wasLite=lite();view.setLite(wasLite)
 const {dialog,start,mute,stop,close,key,voice,duration,search,completion,memory,dispatcher,save,remove,fallbackButton,info,refs,line}=view
 const inputChoice=make('select',{'aria-label':'Источник микрофона'},'')
 const pcOption=make('option',{value:'pc'},'Микрофон компьютера'),m5Option=make('option',{value:'m5'},'M5 ЧАТИК (кнопка A)')
 inputChoice.append(pcOption,m5Option);inputChoice.value='pc';m5Option.disabled=true
 const inputLabel=make('label',{class:'al-input-source'},'Источник звука: ');inputLabel.append(inputChoice);inputLabel.hidden=true
 dialog.querySelector('.assistant-live-controls')?.before(inputLabel)
 let activeInput='pc',inputPreference='pc',m5Available=false,hasInputSources=false
 let fallbackPanel,thinking=false
 let id='',seq=0,phase='idle',stream=null,ctx=null,processor=null,source=null,muted=false,loading=false,next=0,players=new Set(),pending=false,starting=false,stopping=false,scopeEpoch=0,wasAllowed=allowed()
 let autoState={enabled:false,eligible:false},autoBusy=false,autoEpoch=0,autoScope='',scopePending=false,pendingReady=null,pendingSnapshot=null,contextSeq=0,memoryReviewKey='',memorySaving=false
 const autoKey=()=>JSON.stringify([profileId(),context?.()?.root||'',context?.()?.chat||'',id])
 const autoEligible=()=>!lite()&&!!id&&phase==='ready'&&allowed()&&!scopePending&&!!context?.()?.chat
 function showAuto(raw={}){
  raw=raw&&typeof raw==='object'?raw:{}
  const current=context?.()||{},p=profileId()
  const scopeOK=autoEligible()&&(!raw.profileId||raw.profileId===p)&&(!raw.chatId||raw.chatId===current.chat)
  autoState={enabled:scopeOK&&raw.enabled===true,eligible:scopeOK&&raw.eligible===true,remaining:raw.remaining,expiresAt:raw.expiresAt,reason:raw.reason||(!current.chat?'selected-chat-required':phase!=='ready'?'live-session-required':'selection-not-verified')}
  view.setAutoState(autoState,autoBusy)
 }
 function resetAuto(){++autoEpoch;autoScope='';autoBusy=false;showAuto()}
 function scopeKey(){const c=context?.()||{};return JSON.stringify([lite(),profileId(),c.root||'',c.chat||''])}
 async function bindScope(expected,token){
  const key=scopeKey();scopePending=true;resetAuto()
  try{const ok=await prepareScope(expected);if(token!==contextSeq||key!==scopeKey()||!allowed()||ok!==true)return false;return true}
  catch{return false}
  finally{if(token===contextSeq)scopePending=false}
 }
 function connectionBeep(){
  if(!ctx||ctx.state!=='running')return
  try{const now=ctx.currentTime,g=ctx.createGain(),o=ctx.createOscillator();o.type='sine';o.frequency.setValueAtTime(540,now);o.frequency.exponentialRampToValueAtTime(720,now+.085);g.gain.setValueAtTime(0,now);g.gain.linearRampToValueAtTime(.035,now+.018);g.gain.exponentialRampToValueAtTime(.0001,now+.13);o.connect(g);g.connect(ctx.destination);o.start(now);o.stop(now+.14);o.onended=()=>{o.disconnect();g.disconnect()}}catch{}
 }
 function connectedReady(){
  if(phase==='ready'||!id)return
  setPhase('ready');memoryReviewKey=scopeKey();showTurn();connectionBeep();autoScope=autoKey();void refreshAuto()
 }
 async function refreshAuto(){
  const stamp=++autoEpoch,scope=autoKey()
  if(!autoEligible()){showAuto();return}
  try{const state=await call('assistant:auto-confirm-state',{});if(stamp===autoEpoch&&scope===autoKey())showAuto(state)}catch{if(stamp===autoEpoch&&scope===autoKey())showAuto()}
 }
 view.autoToggle.onclick=async()=>{
  if(autoBusy||!autoEligible()||!autoState.eligible&&!autoState.enabled)return
  const stamp=++autoEpoch,scope=autoKey(),enabled=!autoState.enabled;autoBusy=true;view.setAutoState(autoState,true)
  try{const result=await call('assistant:auto-confirm-enable',{enabled});if(stamp===autoEpoch&&scope===autoKey())showAuto(result)}
  catch(e){if(stamp===autoEpoch&&scope===autoKey())notify(String(e?.message||'Автоподтверждение недоступно.'))}
  finally{if(stamp===autoEpoch&&scope===autoKey()){autoBusy=false;view.setAutoState(autoState,false);void refreshAuto()}else autoBusy=false}
 }
 function syncInput(){
  inputLabel.hidden=!hasInputSources&&inputPreference!=='m5'
  inputChoice.value=inputPreference
  m5Option.disabled=!m5Available||lite()
  inputChoice.disabled=phase!=='idle'||loading||stopping||starting
  if(phase==='idle'&&inputPreference==='m5'&&m5Option.disabled)start.disabled=true
 }
 function inputStatus(status){
  hasInputSources=!!status?.inputSources
  m5Available=status?.inputSources?.m5===true&&!lite()
  syncInput()
 }
 const busyState=()=>{view.setBusy(loading||stopping||starting&&phase==='idle');syncInput()}
 inputChoice.onchange=()=>{const v=inputChoice.value;if(v==='pc'||v==='m5'&&!m5Option.disabled)inputPreference=v;busyState()}
 function setPhase(v){phase=v;view.setPhase(v,muted);busyState()}
 // The provider may finish sending long before the queued audio finishes playing.
 let receivingAudio=false,skipAudio=false
 function showTurn(){
  if(phase!=='ready')return
  view.interrupt.disabled=!players.size
  if(activeInput==='m5'&&!players.size&&!thinking&&!muted&&!skipAudio){view.setState('listen','','M5: удерживай кнопку A, отпусти для отправки.');return}
  view.setState(players.size?'speak':thinking?'think':muted?'off':'listen','',skipAudio?'Озвучка этой реплики отключена':'')
 }
 view.interrupt.onclick=()=>{
  if(!id||phase!=='ready'||!players.size)return
  skipAudio=receivingAudio
  clearOutput()
  mute.focus({preventScroll:true})
  showTurn()
 }
 function clearOutput(){for(const src of players){try{src.stop()}catch{}}players.clear();next=0}
 function release(){
  receivingAudio=skipAudio=false
  fallbackPanel?.release();clearOutput();if(processor){processor.onaudioprocess=null;try{processor.disconnect()}catch{}}
  try{source?.disconnect()}catch{};processor=null;source=null
  for(const t of stream?.getTracks()||[])t.stop();stream=null
  const old=ctx;ctx=null;try{old?.close()}catch{};pending=false;muted=false;activeInput='pc'
 }
 async function finish(message='Разговор завершён.',server=false,failed=false){
  seq++;id='';pendingReady=null;pendingSnapshot=null;contextSeq++;scopePending=false;resetAuto();view.setTaskSnapshot(null);release();view.timer();view.split();thinking=false;stopping=!server
  setPhase('idle');view.resetDispatcher();view.memoryReviewAvailable(!failed&&!!memoryReviewKey&&memoryReviewKey===scopeKey())
  view.setState(failed?'error':'ended',failed?'Не получилось':'Разговор завершён',message==='Разговор завершён.'?'':message)
  try{if(!server)await call('assistant:stop').catch(()=>{})}finally{stopping=false;busyState()}
 }
 function fail(message){return finish(message,false,true)}
 function stats(u){
  if(!u)return
  const tokens=u.providerUsage?.totalTokenCount
  info.textContent='Аудио: ≈ $'+Number(u.audioEstimateUSD||0).toFixed(4)+' · '+Math.round(u.inputSeconds||0)+' с вход / '+Math.round(u.outputSeconds||0)+' с выход'+(Number.isFinite(tokens)?' · '+tokens+' токенов по API':'')+' (без текста, контекста и поиска)'
 }
 function play(data){
  if(!ctx||phase!=='ready')return
  const raw=atob(data),n=Math.floor(raw.length/2),b=ctx.createBuffer(1,n,24000),out=b.getChannelData(0)
  for(let i=0;i<n;i++){let x=raw.charCodeAt(2*i)|(raw.charCodeAt(2*i+1)<<8);if(x>32767)x-=65536;out[i]=x/32768}
  const s=ctx.createBufferSource();s.buffer=b;s.connect(ctx.destination)
  if(next>ctx.currentTime+10){clearOutput();return fail('Очередь воспроизведения переполнена.')}
  next=Math.max(next,ctx.currentTime+.035);s.start(next);next+=b.duration;players.add(s);s.onended=()=>{if(players.delete(s)&&!players.size)showTurn()}
  thinking=false;showTurn()
 }
 async function refresh(){
  if(loading||!allowed())return
  const epoch=scopeEpoch;loading=true;busyState()
  try{const x=await call('assistant:status');if(epoch===scopeEpoch&&allowed()&&dialog.open){view.configure(x);inputStatus(x)}}
  catch(e){if(epoch===scopeEpoch&&dialog.open)view.setState('error','Нет доступа',String(e?.message||'Ассистент недоступен.'))}finally{loading=false;busyState();if(epoch!==scopeEpoch&&dialog.open&&allowed())refresh()}
 }
 async function configure(deleting){
  if(phase!=='idle'||loading||!allowed())return
  if(!deleting&&(!duration.value||!duration.reportValidity())){duration.focus();return}
  const data=deleting?{removeKey:true}:{voice:voice.value,search:search.checked,completion:completion.checked,memory:memory.checked,seconds:Number(duration.value)}
  if(!deleting&&key.value.trim())data.key=key.value.trim()
  const focus=document.activeElement
  if(stopping||starting)return
  const epoch=scopeEpoch;loading=true;busyState()
  try{
   await call('assistant:configure',data)
   const status=await call('assistant:status')
   if(epoch===scopeEpoch&&dialog.open&&allowed()){
    view.configure(status);inputStatus(status)
    view.feedbackText(deleting?'Ключ удалён.':'Настройки сохранены.')
   }
  }catch(e){if(epoch===scopeEpoch&&dialog.open)view.feedbackText(String(e.message||'Не удалось сохранить настройки.'),true)}
  finally{
   key.value='';loading=false;busyState();if(epoch!==scopeEpoch&&dialog.open&&allowed())refresh()
   if(dialog.open&&document.activeElement===document.body)(deleting?key:focus)?.focus({preventScroll:true})
  }
 }
 save.onclick=()=>configure(false)
 remove.onclick=()=>configure(true)
 start.onclick=async()=>{
  if(phase!=='idle'||starting||stopping||!allowed()||!view.ready())return
  const chosenInput=inputPreference
  if(chosenInput==='m5'&&(!m5Available||lite())){syncInput();return}
  activeInput=chosenInput
  memoryReviewKey='';view.memoryReviewAvailable(false)
  const token=++seq,allowDispatcher=!lite()&&dispatcher.checked===true,bound={...(context?.()||{})},boundKey=scopeKey(),binding=++contextSeq;starting=true
  view.newSession();setPhase('connecting');view.setState('connecting','','Запрашиваю доступ к микрофону…')
  stop.focus({preventScroll:true})
  try{
   await beforeStart();if(token!==seq)return
   if(!await bindScope(bound,binding)||token!==seq||boundKey!==scopeKey())throw Error('Выбранный чат не подтверждён.')
   await call('assistant:arm',chosenInput==='m5'?{...bound,dispatcher:allowDispatcher,inputSource:'m5'}:{dispatcher:allowDispatcher});if(token!==seq)return
   const media=chosenInput==='pc'?await navigator.mediaDevices.getUserMedia({video:false,audio:{channelCount:{ideal:1},echoCancellation:true,noiseSuppression:true,autoGainControl:true}}):null
   if(token!==seq||!allowed()||boundKey!==scopeKey()){media?.getTracks().forEach(t=>t.stop());if(token===seq)throw Error('Выбранный чат изменился.');return}
   stream=media;ctx=new AudioContext({sampleRate:48000});await ctx.resume()
   if(token!==seq)return
   const response=await call('assistant:start',chosenInput==='m5'?{...bound,dispatcher:allowDispatcher,inputSource:'m5'}:{...bound,dispatcher:allowDispatcher})
   if(token!==seq){await call('assistant:stop');return}
   if(chosenInput==='m5'&&response.inputSource!=='m5'){await call('assistant:stop');throw Error('M5 input was not confirmed')}
   id=response.id;view.timer(true,response.seconds);view.setState('connecting','','Соединяюсь с Google…');if(pendingReady===id){pendingReady=null;connectedReady()}if(pendingSnapshot?.id===id){view.setTaskSnapshot(pendingSnapshot.snapshot);pendingSnapshot=null}
   if(chosenInput==='pc'){
   source=ctx.createMediaStreamSource(stream);processor=ctx.createScriptProcessor(4096,1,1)
   const silent=ctx.createGain();silent.gain.value=0;source.connect(processor);processor.connect(silent);silent.connect(ctx.destination)
   processor.onaudioprocess=e=>{
    if(phase!=='ready'||muted||pending||scopePending||!id)return
    const bytes=pcm16(e.inputBuffer.getChannelData(0),ctx.sampleRate).buffer
    pending=true;call('assistant:audio',{id,bytes}).catch(()=>{if(token===seq)fail('Передача звука прервана.')}).finally(()=>{if(token===seq)pending=false})
   }
   for(const t of stream.getAudioTracks())t.addEventListener('ended',()=>{if(token===seq)fail('Микрофон отключён.')},{once:true})
   }
  }catch(e){if(token===seq)fail(String(e?.message||'Не удалось начать разговор.'))}finally{starting=false;busyState()}
 }
 mute.onclick=async()=>{
  if(activeInput!=='m5'&&!stream||!id||phase!=='ready')return
  const token=seq;muted=!muted
  for(const t of stream?.getAudioTracks()||[])t.enabled=!muted
  view.setPhase(phase,muted);showTurn()
  try{await call('assistant:mute',{id,muted})}catch{if(token===seq)fail('Не удалось изменить микрофон.')}
 }
 stop.onclick=()=>{finish();start.focus({preventScroll:true})}
 close.onclick=()=>{if(phase!=='idle')finish();view.dismiss()}
 fallbackPanel=mountFallback({dialog:view.panel,call,api,allowed,activate:()=>{
  view.resetDispatcher();view.settings(false,false);setPhase('fallback');view.setState('fallback')
 },deactivate:()=>{setPhase('idle');view.setState('idle');view.settings(true);refresh()}})
 fallbackButton.onclick=()=>{key.value='';fallbackPanel.open()}
 button.onclick=async()=>{if(!allowed())return;view.setLite(lite());const wasOpen=dialog.open;view.open();if(!wasOpen)await refresh()}
 if(view.memoryOpen)view.memoryOpen.onclick=()=>{if(allowed())openMemory?.()}
 view.memoryReviewSave.onclick=async()=>{
  if(memorySaving||phase!=='idle'||!allowed()||!memoryReviewKey||memoryReviewKey!==scopeKey())return
  const text=view.memoryField.value.trim(),scope=view.memoryScope.value,ctx=context?.()||{}
  if(!text||text.length>1600||!['account','project','chat'].includes(scope)||scope==='chat'&&!ctx.chat)return notify('Введите короткую мысль и выберите область.')
  const stamp=scopeKey();memorySaving=true;view.memoryReviewSave.disabled=true
  try{await call('memory:add',{scope,chatId:ctx.chat||undefined,text,source:'manual'});if(stamp===scopeKey()){view.memoryReviewDone();notify('Запись сохранена локально. Разрешение на использование памяти отдельно.')}}catch(e){if(stamp===scopeKey())notify(String(e?.message||'Не удалось сохранить память.'))}
  finally{memorySaving=false;view.memoryReviewSave.disabled=false}
 }

 const brandVoice=document.getElementById('brandVoiceOpen');if(brandVoice){brandVoice.disabled=!allowed();brandVoice.onclick=()=>{if(allowed())button.click()}}
 api.event(event=>{
  if(event?.kind==='devices:status'){if(dialog.open&&phase==='idle'&&allowed())void refresh();return}
  if(event?.kind==='assistant:auto-confirm'){
   if(!autoEligible()){showAuto();return}
   // The main process is authoritative; never enable from a stale chat.
   if(event.state?.profileId===profileId()&&event.state?.chatId===context?.()?.chat||event.state?.enabled===false)showAuto(event.state)
   return
  }
  if(event?.type!=='assistant-live')return
  if(!id&&phase==='connecting'&&event.kind==='ready'){pendingReady=event.id;return}
  if(!id&&phase==='connecting'&&event.kind==='context'){pendingSnapshot=event;return}
  if(!id||event.id!==id)return
  if(event.kind==='ready')connectedReady()
  if(event.kind==='m5-input-sent'&&activeInput==='m5'){thinking=true;showTurn()}
  if(event.kind==='context'){const snap=event.snapshot,current=context?.()||{};if(!snap?.bound||snap.profileId===profileId()&&snap.chatId===current.chat)view.setTaskSnapshot(snap)}
  if(event.kind==='greeting'){/* actual provider speech follows; no duplicated transcript */}
  if(event.kind==='ended'){stats(event.usage);finish(event.reason,true);return}
  if(event.kind==='audio'&&phase==='ready'){
   if(skipAudio)return
   receivingAudio=true
   try{play(event.data)}catch{fail('Не удалось воспроизвести ответ.')}
  }
  if(event.kind==='interrupted'){receivingAudio=skipAudio=false;clearOutput();view.split();thinking=false;showTurn()}
  if(event.kind==='transcript'){
   line(event.role,event.text,event.finished)
   if(event.role==='user'){thinking=!!event.finished;showTurn()}
  }
  if(event.kind==='usage'||event.kind==='turn-complete'){
   stats(event.usage)
   if(event.kind==='turn-complete'){receivingAudio=skipAudio=false;view.split();thinking=false;showTurn()}
  }
  if(event.kind==='completion'){line('assistant',event.success?'Задача завершена.':'Задача остановлена или не выполнена.',true)}
  if(event.kind==='sources')for(const s of event.sources){const b=make('button',{type:'button',title:s.url},s.title);b.onclick=()=>{if(openSource)openSource(s.url);else navigator.clipboard.writeText(s.url).then(()=>notify('Ссылка скопирована')).catch(()=>notify('Не удалось скопировать ссылку'))};refs.append(b);while(refs.children.length>30)refs.firstElementChild.remove();view.stick()}
 })
 window.addEventListener('beforeunload',()=>{release();call('assistant:stop').catch(()=>{})})
 return {
  sync(){
   const permit=allowed(),isLite=lite();if(wasLite!==isLite){wasLite=isLite;scopeEpoch++;contextSeq++;memoryReviewKey='';if(phase!=='idle')finish();view.clear();if(dialog.open)view.dismiss()}view.setLite(isLite);if(memoryReviewKey&&memoryReviewKey!==scopeKey()){memoryReviewKey='';view.memoryReviewAvailable(false)}button.hidden=!permit;if(brandVoice)brandVoice.disabled=!permit
   if(id&&permit){
    const scope=autoKey(),changed=scope!==autoScope
    if(changed&&!scopePending&&activeInput==='m5'){finish('Контекст M5 изменился. Начни новый разговор.');return}
    if(changed&&!scopePending){
     const binding=++contextSeq,bound={...(context?.()||{})},session=id
     view.setTaskSnapshot(null)
     void (async()=>{
      if(!await bindScope(bound,binding)||id!==session||binding!==contextSeq){if(id===session&&binding===contextSeq)finish('Связь с выбранным чатом не подтверждена.');return}
      scopePending=true
      try{await call('assistant:scope',{id:session,...bound});if(id===session&&binding===contextSeq){scopePending=false;memoryReviewKey='';autoScope=autoKey();void refreshAuto()}}
      catch{if(id===session&&binding===contextSeq)finish('Связь с выбранным чатом не подтверждена.')}
      finally{if(binding===contextSeq)scopePending=false}
     })()
    }
   }
   if(!permit&&(wasAllowed||dialog.open)){
    scopeEpoch++;contextSeq++;scopePending=false;memoryReviewKey='';resetAuto();view.setTaskSnapshot(null)
    if(phase!=='idle')finish('Голосовой доступ завершён.')
    view.clear();if(dialog.open)view.dismiss()
   }
   wasAllowed=permit;syncInput()
  },minimize:()=>view.collapse(true),stop:()=>finish(),active:()=>phase!=='idle'
 }
}
