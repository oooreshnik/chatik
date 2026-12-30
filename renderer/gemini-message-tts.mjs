// Message speech is separate from microphone conversation and local TTS.
// Cloud never falls back to Windows/Piper without a new explicit user action.
export function mountGeminiMessageTTS({container,call,available,notify,decide,scope,requestArgs,beforeSpeak}){
 const mk=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n}
 const box=mk('section');box.className='local-tts-panel';box.setAttribute('aria-label','Озвучка Gemini')
 const title=mk('h3','Озвучка сообщений Gemini · 1,2×'),info=mk('small','По явному нажатию выбранная реплика отправляется Google через рабочий прокси. Возможна тарификация. Локальный голос не подменяет Gemini при ошибке.'),label=mk('label'),check=mk('input');check.type='checkbox';label.append(check,document.createTextNode(' Использовать Gemini для кнопки озвучки сообщения'))
 const status=mk('p');status.setAttribute('role','status');box.append(title,info,label,status);container.append(box)
 let enabled=false,known=false,audio=null,url='',busy=false,seq=0,stamp='',loading=false,btn=null,stopBtn=null,lastStatus=0
 function free(){if(audio){audio.pause();audio.src='';audio=null}if(url){URL.revokeObjectURL(url);url=''}if(btn){btn.textContent='🔊';btn.title='Озвучить сообщение Gemini';btn.setAttribute('aria-label',btn.title);btn=null}if(stopBtn){stopBtn.remove();stopBtn=null}}
 function render(text){if(text)status.textContent=text;check.checked=enabled;box.hidden=!available?.();check.disabled=busy||loading}
 function stop(){seq++;free();busy=false;stamp='';call('assistant:tts-stop').catch(()=>{});render()}
 async function refresh(){if(loading||!available?.())return;lastStatus=Date.now();loading=true;render();try{const s=await call('assistant:tts-status');enabled=s?.enabled===true;known=true;render(s?.configured?'Ключ Gemini настроен.':'Нужен сохранённый ключ Gemini API.')}catch{known=false;render('Gemini TTS недоступна.')}finally{loading=false;render()}}
 check.onchange=async()=>{const desired=check.checked;check.checked=enabled
  try{const s=await call('assistant:tts-config',{enabled:desired});enabled=s?.enabled===true;known=true;render(enabled?'Gemini TTS включена.':'Выбрана локальная озвучка.')}catch(e){notify(String(e?.message||e));render()}
 }
 async function toggle(message,button){
  if(!known)await refresh();if(!known){notify('Не удалось проверить выбранную озвучку; голос не переключён автоматически.');return true}
  if(!enabled)return false
  if(!available?.()){notify('Озвучка Gemini недоступна в текущем чате.');return true}
  if(audio&&btn===button){if(audio.paused){await audio.play().catch(()=>{});button.textContent='⏸';button.title='Пауза';button.setAttribute('aria-label',button.title)}else{audio.pause();button.textContent='▶';button.title='Продолжить';button.setAttribute('aria-label',button.title)}return true}
  if(busy&&btn===button){stop();return true}
  if(typeof beforeSpeak==='function')await beforeSpeak();stop();const token=++seq;const current=scope?.();stamp=JSON.stringify(current);busy=true;btn=button;button.textContent='■';button.title='Остановить загрузку Gemini';button.setAttribute('aria-label',button.title);render(String(message?.text||'').length>1500?'Озвучиваются первые 1500 символов через Gemini…':'Получаю голос Gemini…');stopBtn=mk('button','■');stopBtn.type='button';stopBtn.title='Остановить Gemini';stopBtn.setAttribute('aria-label',stopBtn.title);stopBtn.onclick=stop;button.after(stopBtn)
  try{
   const args=requestArgs?.(message,current);if(!args)throw Error('Реплика текущего чата недоступна.')
   const s=await call('assistant:tts-speak',args)
   if(token!==seq||stamp!==JSON.stringify(scope?.())||!available?.())return true
   if(s?.mime!=='audio/wav'||typeof s.data!=='string')throw Error('Gemini не вернула звук.')
   const b=Uint8Array.from(atob(s.data),c=>c.charCodeAt(0));url=URL.createObjectURL(new Blob([b],{type:'audio/wav'}));audio=new Audio(url);audio.playbackRate=1.2;audio.preservesPitch=true
   audio.onended=()=>{free();render('Готово.')};audio.onerror=()=>{free();render('Не удалось воспроизвести Gemini WAV.')}
   await audio.play();button.textContent='⏸';button.title='Пауза';button.setAttribute('aria-label',button.title);render(String(message?.text||'').length>1500?'Gemini · 1,2× · первые 1500 символов.':'Воспроизводится Gemini · 1,2×.')
  }catch(e){if(token===seq){free();notify(String(e?.message||e));render('Ошибка Gemini, локальный голос не включался.')}}
  finally{if(token===seq){busy=false;render()}}
  return true
 }
 function sync(){const current=JSON.stringify(scope?.());if((stamp&&stamp!==current||!available?.())&&(audio||busy))stop();render();if(available?.()&&Date.now()-lastStatus>5000)refresh()}
 return {toggle,stop,refresh,sync,clear(){stop();known=false;enabled=false;lastStatus=0},allowLocalAutoRead:()=>known&&!enabled,enabled:()=>known&&enabled,active:()=>!!(audio||busy)}
}
