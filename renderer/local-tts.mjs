// Drop into existing Voice settings pane; no new window, defaults to existing Windows voice.
export function mountLocalTTS({container,call,api,available=()=>true,notify=()=>{},decide}){
 const el=(tag,attrs={},text='')=>{const x=document.createElement(tag);for(const [k,v] of Object.entries(attrs))x.setAttribute(k,v);x.textContent=text;return x}
 const box=el('section',{class:'local-tts-panel','aria-label':'Локальная озвучка'})
 const h=el('h3',{},'Локальная озвучка'),hint=el('small',{},'Голос Windows работает сразу, без скачивания и Google API. Piper — отдельный качественный голос для CPU, устанавливается только по вашему выбору.')
 const picker=el('select',{'aria-label':'Локальный голос'}),auto=el('input',{type:'checkbox'}),autoLabel=el('label',{},'Читать завершённые ответы автоматически');autoLabel.prepend(auto)
 const status=el('p',{role:'status',class:'local-tts-note'}),progress=el('progress',{value:'0',max:'100',hidden:''})
 const controls=el('div',{class:'local-tts-controls'}),apply=el('button',{type:'button'},'Выбрать'),test=el('button',{type:'button'},'Проба'),stopButton=el('button',{type:'button',disabled:''},'Стоп'),remove=el('button',{type:'button',hidden:''},'Удалить Piper')
 controls.append(apply,test,stopButton,remove)
 box.append(h,hint,picker,autoLabel,status,progress,controls);container.append(box)
 let choices=[],info=null,persisted=null,prefLoading=false,audio=null,url='',seq=0,busy=false,loading=false
 const selection=()=>choices[Number(picker.value)]
 function freeAudio(){
  if(audio){try{audio.pause();audio.src=''}catch{};audio=null}
  if(url){URL.revokeObjectURL(url);url=''}
 }
 function render(){
  const s=selection(),piper=s?.engine==='piper'
  apply.disabled=busy||!s;test.disabled=busy||!s||(piper&&!info?.ready)
  stopButton.disabled=!busy&&!audio;remove.hidden=!info?.installed;remove.disabled=busy
  apply.textContent=piper&&!info?.ready?'Установить Piper':'Выбрать'
  if(piper&&!info?.ready)status.textContent='Дополнительная загрузка '+(Number(info.bytes)/1e6).toFixed(2)+' МБ. Перед использованием будет проверка SHA-256 и тест WAV.'
 }
 async function refresh(){
  if(loading||busy||!available())return;loading=true
  try{
   info=await call('tts-local:status');persisted=info.preference
   const windows=await call('tts-local:list-windows')
   choices=(Array.isArray(windows)?windows:[]).filter(v=>['sapi','onecore'].includes(v.engine)&&typeof v.name==='string')
   if(info.platform)choices.push({engine:'piper',name:'Denis · Piper (≈ '+(info.bytes/1e6).toFixed(2)+' МБ)'})
   picker.replaceChildren()
   if(!choices.length){picker.append(el('option',{},'Нет доступных русских голосов'));picker.disabled=true;status.textContent='Добавьте русский голос в настройках Windows. Автоматически ничего не устанавливается.';return}
   picker.disabled=false
   choices.forEach((v,i)=>picker.append(el('option',{value:String(i)},v.name+(v.engine==='sapi'?' · SAPI':v.engine==='onecore'?' · Windows':'')+(v.engine==='piper'&&info.ready?' · готов':''))))
   let index=choices.findIndex(v=>v.engine===info.preference?.engine&&(v.engine==='piper'||!info.preference.voice||v.name===info.preference.voice))
   if(index<0)index=choices.findIndex(v=>v.engine!=='piper')
   picker.value=String(Math.max(0,index));auto.checked=info.preference?.autoRead===true
   status.textContent=choices.some(v=>v.engine!=='piper')?'Русские голоса Windows обнаружены.':'Русских голосов Windows нет. Можно отдельно установить Piper.'
   render()
  }catch{status.textContent='Локальный голос недоступен. Проверьте голосовые пакеты Windows.'}
  finally{loading=false}
 }
 picker.onchange=render
 async function stop(){
  seq++;freeAudio();stopButton.disabled=true;try{await call('tts-local:cancel')}catch{};busy=false;progress.hidden=true;render()
 }
 async function speak(text,{engine,voice,play=true}={}){
  if(!available())return false
  if(busy||audio)await stop()
  const token=++seq;busy=true;status.textContent=String(text).length>1500?'Озвучиваю первые 1500 символов…':'Локальная озвучка…';render()
  try{
   const result=await call('tts-local:speak',{text:String(text).slice(0,1500),engine,voice})
   if(token!==seq)return false
   if(result?.mime!=='audio/wav'||typeof result.data!=='string')throw Error('Не получен локальный WAV.')
   if(play){
    const raw=atob(result.data),data=Uint8Array.from(raw,c=>c.charCodeAt(0))
    url=URL.createObjectURL(new Blob([data],{type:'audio/wav'}));audio=new Audio(url)
    audio.onended=()=>{freeAudio();status.textContent='Готово.';render()};audio.onerror=()=>{freeAudio();status.textContent='Не удалось воспроизвести WAV.';render()};await audio.play()
   }
   status.textContent=play?'Воспроизводится локально.':'Локальный WAV готов.';return true
  }catch(e){if(token===seq){freeAudio();status.textContent=String(e?.message||'Озвучка недоступна.');notify(status.textContent)}return false}
  finally{if(token===seq){busy=false;render()}}
 }
 apply.onclick=async()=>{
  const s=selection();if(!s||busy||!available())return
  const token=++seq;busy=true;render()
  try{
   if(s.engine==='piper'&&!info.ready){
    const accepted=await decide('Установить Piper?','Загрузка '+(info.bytes/1e6).toFixed(2)+' МБ из официальных источников. На диске потребуется до '+Math.ceil(info.estimatedDiskMax/1e6)+' МБ. Piper GPL-3.0-or-later; голос Denis (CC0 цепочка данных). Третьесторонняя лицензия, исходники/модельная карточка доступны. После установки озвучка работает локально.','Скачать и проверить','download')
    if(!accepted||token!==seq)return
    progress.hidden=false;progress.value=0
    info=await call('tts-local:install',{id:info.manifestId,consent:true})
    if(token!==seq||!info.ready)throw Error('Установка не подтверждена.')
   }
   const pref=await call('tts-local:select',{engine:s.engine,voice:s.engine==='piper'?'':s.name,autoRead:auto.checked});persisted=pref;if(info)info.preference=pref
   status.textContent='Выбран локальный голос.'
  }catch(e){if(token===seq)status.textContent=String(e?.message||'Не удалось выбрать локальный голос.')}
  finally{if(token===seq){busy=false;progress.hidden=true;render()}}
 }
 test.onclick=()=>{const s=selection();if(s)speak('Привет! Это голос Чатика. Всё работает локально.',{engine:s.engine,voice:s.engine==='piper'?'':s.name})}
 stopButton.onclick=stop
 remove.onclick=async()=>{
  if(!info?.installed||busy)return
  if(!await decide('Удалить Piper?','Будет удалён только компонент локального профиля. Системные голоса Windows останутся.','Удалить','danger'))return
  try{info=await call('tts-local:remove',{id:info.manifestId,confirm:true});await refresh()}catch(e){status.textContent=String(e?.message||'Удаление не выполнено.')}
 }
 api.event(e=>{if(e?.kind!=='tts-local:progress')return;progress.hidden=false;progress.value=Number(e.percent)||0;status.textContent=e.phase==='verify'?'Проверка локального WAV…':'Скачано '+(Number(e.bytes||0)/1e6).toFixed(1)+' / '+(Number(e.total||0)/1e6).toFixed(1)+' МБ'})
 window.addEventListener('beforeunload',()=>{freeAudio();call('tts-local:cancel').catch(()=>{})})
 return {refresh,speak,stop,toggle:text=>(busy||audio)?stop():speak(text),active:()=>!!(busy||audio),loadPreference:async()=>{if(available()){prefLoading=true;try{persisted=await call('tts-local:preference')}catch{}finally{prefLoading=false}}},autoRead:()=>!!persisted?.autoRead,sync(){box.hidden=!available();if(available()&&!persisted&&!prefLoading){prefLoading=true;call('tts-local:preference').then(x=>persisted=x).catch(()=>{}).finally(()=>prefLoading=false)}if(!available()&&(audio||busy))stop()}}
}
