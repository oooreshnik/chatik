import {panel} from './voice31-panel.mjs'
import {timing,capture} from './voice31-transport.mjs'
import {assistantView} from './assistant-view.mjs'
import {mountFallback} from './assistant-fallback.mjs'
// Separate voice dialogue: TinyASR remains the editable draft microphone.
import {pcm16} from './assistant-pcm.mjs'
export {pcm16}
export function mountAssistant({call,api,notify,allowed,context,profileId=()=>'',prepareScope=async()=>true,lite=()=>false,beforeStart=()=>{},openMemory,openSource,navigate}){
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
 let id='',seq=0,phase='idle',stream=null,ctx=null,processor=null,source=null,muted=false,loading=false,next=0,players=new Set(),starting=false,stopping=false,scopeEpoch=0,wasAllowed=allowed()
 let autoState={enabled:false,eligible:false},autoBusy=false,autoEpoch=0,autoScope='',scopePending=false,pendingReady=null,pendingSnapshot=null,contextSeq=0,memoryReviewKey='',memorySaving=false
 let telemetry=timing(),backend='',voiceEnd=0,textSeen=false,soundSeen=false,sendStats
 const desk=panel({view,call,notify,navigate,active:()=>phase!=='idle',allowed:()=>allowed()&&!lite(),metrics:()=>{
  const {captured,sent,lost,lossPercent,underruns,reconnects,...samples}=telemetry.summary()
  const labels={captureIPC:'Захват → IPC',captureAck:'Захват → ответ IPC',socketWrite:'Запись в сокет',utterance:'Длина речи',firstText:'Первый текст',firstAudio:'Первый звук',play:'Старт буфера',silence:'Прерывание → отключение узлов'}
  return [backend,(sendStats?.source==='m5'?'M5 · пакеты '+sendStats.packets+' · отказов '+sendStats.refused:'Блоки '+sent+' / '+captured+' · потери '+lost+' ('+lossPercent.toFixed(1)+'%)'),'Разрывы буфера '+underruns+' · автопереподключения '+reconnects,'p50 / p95, мс',...Object.entries(samples).filter(([,n])=>n?.p50!=null).map(([k,n])=>labels[k]+' · '+n.p50+' / '+n.p95)].filter(Boolean).join('\n')
 }})
 function markEnd(){voiceEnd=performance.now();textSeen=soundSeen=false}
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
 function setPhase(v){phase=v;view.setPhase(v,muted);busyState();desk.sync()}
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
 function clearOutput(){
  const start=performance.now(),playing=players.size
  for(const src of players){src.onended=null;try{src.disconnect();src.stop()}catch{}}
  players.clear();next=0
  if(playing)telemetry.add('silence',performance.now()-start)
 }
 function release(){
  receivingAudio=skipAudio=false
  fallbackPanel?.release();clearOutput();if(processor){processor.onaudioprocess=null;try{processor.disconnect()}catch{}}
  try{source?.disconnect()}catch{};processor=null;source=null
  for(const t of stream?.getTracks()||[])t.stop();stream=null
  const old=ctx;ctx=null;try{old?.close()}catch{};muted=false;activeInput='pc'
 }
 async function finish(message='Разговор завершён.',server=false,failed=false){
  desk.cancel();seq++;id='';pendingReady=null;pendingSnapshot=null;contextSeq++;scopePending=false;resetAuto();view.setTaskSnapshot(null);release();view.timer();view.split();thinking=false;stopping=!server
  setPhase('idle');view.resetDispatcher();view.memoryReviewAvailable(!failed&&!!memoryReviewKey&&memoryReviewKey===scopeKey())
  view.setState(failed?'error':'ended',failed?'Не получилось':'Разговор завершён',message==='Разговор завершён.'?'':message)
  try{if(!server)await call('assistant:stop').catch(()=>{})}finally{stopping=false;busyState()}
 }
 function fail(message){return finish(message,false,true)}
 function stats(u){
  if(!u)return
  if(u.transport)sendStats=u.transport
  const tokens=u.providerUsage?.totalTokenCount
  info.textContent='Аудио: ≈ $'+Number(u.audioEstimateUSD||0).toFixed(4)+' · '+Math.round(u.inputSeconds||0)+' с вход / '+Math.round(u.outputSeconds||0)+' с выход'+(Number.isFinite(tokens)?' · '+tokens+' токенов по API':'')+' (без текста, контекста и поиска)'
 }
 function play(data){
  if(!ctx||phase!=='ready')return
  const raw=atob(data),n=Math.floor(raw.length/2),b=ctx.createBuffer(1,n,24000),out=b.getChannelData(0)
  for(let i=0;i<n;i++){let x=raw.charCodeAt(2*i)|(raw.charCodeAt(2*i+1)<<8);if(x>32767)x-=65536;out[i]=x/32768}
  const s=ctx.createBufferSource();s.buffer=b;s.connect(ctx.destination)
  if(next>ctx.currentTime+10){clearOutput();return fail('Очередь воспроизведения переполнена.')}
  if(next>0&&next<ctx.currentTime&&receivingAudio&&soundSeen)telemetry.counts.underruns++
  next=Math.max(next,ctx.currentTime+.025);s.start(next);if(voiceEnd&&!soundSeen){soundSeen=true;const dt=performance.now()-voiceEnd;telemetry.add('firstAudio',dt);telemetry.add('play',dt+(next-ctx.currentTime)*1000)}next+=b.duration;players.add(s);s.onended=()=>{if(players.delete(s)&&!players.size)showTurn()}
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
   if(deleting||data.key)desk.clear()
   const status=await call('assistant:status')
   if(epoch===scopeEpoch&&dialog.open&&allowed()){
    view.configure(status);inputStatus(status);void desk.refresh()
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
  await desk.stopRecording(false);if(phase!=='idle'||starting||!allowed())return
  desk.cancel();telemetry=timing();backend='';sendStats=null;voiceEnd=0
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
   stream=media;ctx=new AudioContext();await ctx.resume()
   if(token!==seq)return
   const response=await call('assistant:start',{...bound,...(lite()?{transport:1}:desk.options()),dispatcher:allowDispatcher,...(chosenInput==='m5'?{inputSource:'m5'}:{})})
   if(token!==seq){await call('assistant:stop');return}
   if(chosenInput==='m5'&&response.inputSource!=='m5'){await call('assistant:stop');throw Error('M5 input was not confirmed')}
   id=response.id;view.timer(true,response.seconds);view.setState('connecting','','Соединяюсь с Google…');if(pendingReady===id){pendingReady=null;connectedReady()}if(pendingSnapshot?.id===id){view.setTaskSnapshot(pendingSnapshot.snapshot);pendingSnapshot=null}
   if(chosenInput==='pc'){
   source=ctx.createMediaStreamSource(stream)
   const local=await capture({ctx,source,gate:true,stats:telemetry,backend:name=>{const s=stream?.getAudioTracks()[0]?.getSettings?.();backend=name+' · '+ctx.sampleRate+' Гц · AEC '+(s?.echoCancellation??'—')+' · NS '+(s?.noiseSuppression??'—')},level:desk.level,
    current:()=>token===seq&&phase==='ready'&&!muted&&!scopePending&&!!id,
    send:({bytes,seq,speechStart,end})=>call('assistant:audio',{id:response.id,bytes,seq,speechStart,end}),
    failure:()=>{if(token===seq)fail('Передача звука прервана.')},
    barge:at=>{
     if(at===null){markEnd();return}
     voiceEnd=0;textSeen=soundSeen=false
     if(players.size||receivingAudio){skipAudio=receivingAudio;clearOutput();showTurn()}
    }})
   if(token!==seq){local.disconnect();return}
   processor=local
   for(const t of stream.getAudioTracks())t.addEventListener('ended',()=>{if(token===seq)fail('Микрофон отключён.')},{once:true})
   }
  }catch(e){if(token===seq)fail(String(e?.message||'Не удалось начать разговор.'))}finally{starting=false;busyState()}
 }
 mute.onclick=async()=>{
  if(activeInput!=='m5'&&!stream||!id||phase!=='ready')return
  const token=seq;muted=!muted;processor?.flush()
  for(const t of stream?.getAudioTracks()||[])t.enabled=!muted
  view.setPhase(phase,muted);showTurn()
  try{await call('assistant:mute',{id,muted})}catch{if(token===seq)fail('Не удалось изменить микрофон.')}
 }
 stop.onclick=()=>{finish();start.focus({preventScroll:true})}
 close.onclick=()=>{void desk.stopRecording(false);desk.cancel();if(phase!=='idle')finish();view.dismiss()}
 fallbackPanel=mountFallback({dialog:view.panel,call,api,allowed,activate:()=>{
  view.resetDispatcher();view.settings(false,false);setPhase('fallback');view.setState('fallback')
 },deactivate:()=>{setPhase('idle');view.setState('idle');view.settings(true);refresh();void desk.refresh()}})
 fallbackButton.onclick=()=>{void desk.stopRecording(false);desk.cancel();key.value='';fallbackPanel.open()}
 button.onclick=async()=>{if(!allowed())return;view.setLite(lite());const wasOpen=dialog.open;view.open();if(!wasOpen)await Promise.all([refresh(),desk.refresh()])}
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
  if(event?.kind?.startsWith('voice31:')){desk.event(event);return}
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
  if(event.kind==='m5-input-sent'&&activeInput==='m5'){markEnd();backend='M5 · PTT';thinking=true;showTurn()}
  if(event.kind==='context'){const snap=event.snapshot,current=context?.()||{};if(!snap?.bound||snap.profileId===profileId()&&snap.chatId===current.chat)view.setTaskSnapshot(snap)}
  if(event.kind==='greeting'){/* actual provider speech follows; no duplicated transcript */}
  if(event.kind==='ended'){stats(event.usage);finish(event.reason,true);return}
  if(event.kind==='audio'&&phase==='ready'){
   if(skipAudio||scopePending)return
   receivingAudio=true
   try{play(event.data)}catch{fail('Не удалось воспроизвести ответ.')}
  }
  if(event.kind==='speech-start'&&activeInput==='m5'){skipAudio=receivingAudio;clearOutput();showTurn()}
  if(event.kind==='interrupted'){receivingAudio=false;skipAudio=true;clearOutput();view.split();thinking=false;showTurn()}
  if(event.kind==='transcript'){
   if(event.role==='assistant'&&voiceEnd&&!textSeen){textSeen=true;telemetry.add('firstText',performance.now()-voiceEnd)}
   if(event.role==='user'&&event.finished&&!voiceEnd)markEnd()
   line(event.role,event.text,event.finished)
   if(event.role==='user'){thinking=!!event.finished;showTurn()}
  }
  if(event.kind==='usage'||event.kind==='turn-complete'){
   stats(event.usage)
   if(event.kind==='turn-complete'){voiceEnd=0;next=players.size?next:0;receivingAudio=skipAudio=false;view.split();thinking=false;showTurn()}
  }
  if(event.kind==='completion'){line('assistant',event.success?'Задача завершена.':'Задача остановлена или не выполнена.',true)}
  if(event.kind==='sources')for(const s of event.sources){const b=make('button',{type:'button',title:s.url},s.title);b.onclick=()=>{if(openSource)openSource(s.url);else navigator.clipboard.writeText(s.url).then(()=>notify('Ссылка скопирована')).catch(()=>notify('Не удалось скопировать ссылку'))};refs.append(b);while(refs.children.length>30)refs.firstElementChild.remove();view.stick()}
 })
 window.addEventListener('beforeunload',()=>{desk.clear();release();call('assistant:stop').catch(()=>{})})
 return {
  sync(){
   const permit=allowed(),isLite=lite();if(wasLite!==isLite){desk.clear();wasLite=isLite;scopeEpoch++;contextSeq++;memoryReviewKey='';if(phase!=='idle')finish();view.clear();if(dialog.open)view.dismiss()}view.setLite(isLite);if(memoryReviewKey&&memoryReviewKey!==scopeKey()){memoryReviewKey='';view.memoryReviewAvailable(false)}button.hidden=!permit;if(brandVoice)brandVoice.disabled=!permit
   if(id&&permit){
    const scope=autoKey(),changed=scope!==autoScope
    if(changed&&!scopePending&&activeInput==='m5'){finish('Контекст M5 изменился. Начни новый разговор.');return}
    if(changed&&!scopePending){
     processor?.flush();skipAudio=receivingAudio;clearOutput();desk.scopeChanged()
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
    desk.clear();scopeEpoch++;contextSeq++;scopePending=false;memoryReviewKey='';resetAuto();view.setTaskSnapshot(null)
    if(phase!=='idle')finish('Голосовой доступ завершён.')
    view.clear();if(dialog.open)view.dismiss()
   }
   wasAllowed=permit;syncInput()
  },minimize:()=>view.collapse(true),stop:()=>finish(),active:()=>phase!=='idle'
 }
}
