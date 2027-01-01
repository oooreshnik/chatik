import {createAlarmTone,MAX_RING_MS} from './alarm-tone.mjs'
/* Local alarm presentation. Clock schedule and persistence are main-owned. */
const e=(tag,cls='',text='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n}
const btn=(text,action)=>{const b=e('button','alarm-action',text);b.type='button';b.onclick=action;return b}
const time=t=>Number.isFinite(t)?new Date(t).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):''
const date=t=>Number.isFinite(t)?new Date(t).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):''
const localInput=t=>{const d=new Date(t),pad=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes())}
const safeState=s=>s&&['idle','armed','ringing','missed','dismissed','cancelled'].includes(s.status)&&(!['armed','ringing','missed'].includes(s.status)||Number.isFinite(s.dueAt))?s:null
function nextTime(v,now=Date.now()){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))return null;const [h,m]=v.split(':').map(Number),d=new Date(now);d.setHours(h,m,0,0);if(d.getTime()<=now)d.setDate(d.getDate()+1);return d.getHours()===h&&d.getMinutes()===m?localInput(d.getTime()):null}
export function mountAlarm({button,call,allowed=()=>true,notify=()=>{},tone=null,now=Date.now,audio=createAlarmTone({now})}){
 const label=button.querySelector('span'),d=e('dialog','alarm-dialog'),head=e('header','', 'Будильник'),desc=e('p','alarm-note','Сигнал прозвучит на этом ПК, если Чатик открыт. При закрытом приложении будильник будет отмечен как пропущенный.'),status=e('p','alarm-current','Не проверено')
 d.setAttribute('aria-label','Будильник')
 status.setAttribute('role','status')
 const dateLabel=e('label','alarm-field','Дата и время (местные)'),input=e('input');input.type='datetime-local';input.setAttribute('aria-label','Дата и время будильника');dateLabel.append(input)
 const nextLabel=e('label','alarm-field','Ближайшее время (сегодня или завтра)'),hm=e('input');hm.type='time';hm.setAttribute('aria-label','Ближайшее время будильника');nextLabel.append(hm)
 const actions=e('footer','alarm-actions'),set=btn('Установить по дате',()=>setAlarm(input.value)),quick=btn('Установить на ближайшее время',()=>{const v=nextTime(hm.value,now());if(v)setAlarm(v);else error('Введите корректное время.')})
 const cancel=btn('Отменить будильник',()=>change('alarm:cancel',{})),dismiss=btn('Выключить сигнал',()=>change('alarm:dismiss',{})),close=btn('Закрыть',()=>d.close()),message=e('p','alarm-note'),sound=e('p','alarm-note alarm-sound'),retry=btn('Включить звук',()=>retrySound())
 message.setAttribute('role','status');sound.setAttribute('role','status');const byDate=e('div','alarm-choice'),byTime=e('div','alarm-choice')
 byDate.append(dateLabel,set);byTime.append(nextLabel,quick);head.append(close);actions.append(cancel,dismiss,retry);d.append(head,desc,status,byDate,byTime,actions,message,sound);document.body.append(d)
 let current=null,busy=false,generation=0,eventSeq=0,lastRing=null,stopTone=null,soundState='unknown',deadline=0,scopeTag=null,toneEpoch=0
 function error(s){message.textContent=s}
 const russianError=err=>{const t=String(err?.message||err);for(const [a,b] of [['Select local date and time','Выберите дату и время.'],['Local time does not exist','Такого местного времени не существует.'],['Ambiguous local time','Выберите однозначное местное время.'],['Choose a future time','Выберите будущее время в пределах года.'],['Alarm data unavailable','Данные будильника недоступны.'],['Invalid alarm parameters','Проверьте параметры будильника.']])if(t.includes(a))return b;return 'Не удалось изменить будильник. Повторите попытку.'}
 function draw(){
  const s=current?.status||'unknown',active=s==='armed',ring=s==='ringing',miss=s==='missed'
  button.dataset.alarmState=s;button.hidden=!allowed();button.title=active?'Будильник · '+date(current.dueAt):ring?(soundState==='ended'?'Будильник · сигнал завершён':soundState==='blocked'?'Будильник · звук недоступен':'Будильник звонит'):miss?'Будильник пропущен · '+date(current.dueAt):'Будильник';button.setAttribute('aria-label',button.title)
  if(label)label.textContent=active?time(current.dueAt):ring?(soundState==='ended'?'Сработал':soundState==='blocked'?'Без звука':'Сигнал'):miss?'Пропущен':'Будильник'
  status.textContent=active?'Установлен: '+date(current.dueAt):ring?'Будильник сработал: '+date(current.dueAt):miss?'Пропущен: '+date(current.dueAt):s==='unknown'?'Состояние не подтверждено':'Будильник не установлен'
  cancel.hidden=!active;dismiss.hidden=!ring&&!miss;dismiss.textContent=miss?'Закрыть отметку':'Выключить сигнал'
  retry.hidden=!ring||soundState!=='blocked'||deadline<=now();retry.disabled=busy;sound.hidden=!ring&&soundState!=='blocked';sound.textContent=soundState==='blocked'?(ring?'Звук недоступен. Проверьте параметры звука; сигнал можно включить вручную.':'Будильник сохранён, но подготовить звук не удалось. Проверьте настройки звука.'):soundState==='playing'?'Звуковой сигнал активен. Остановите его кнопкой «Выключить сигнал».':soundState==='starting'?'Включаю звуковой сигнал…':soundState==='ended'?'Звуковой сигнал завершён. Закройте отметку будильника.':'';button.dataset.alarmSound=soundState;
  set.disabled=busy||!input.value;quick.disabled=busy||!hm.value;cancel.disabled=busy;dismiss.disabled=busy;input.disabled=busy;hm.disabled=busy
 }
 function stopSound(){++toneEpoch;stopTone?.();stopTone=null;deadline=0;soundState='unknown'}
 function setStatus(v){soundState=v;draw();if(v==='blocked')notify('Будильник сработал, но звук не удалось включить. Откройте будильник.')}
 function play(){
  stopTone?.()
  if(now()>=deadline){setStatus('ended');return}
  const epoch=++toneEpoch,accept=v=>{if(epoch===toneEpoch&&allowed()&&current?.status==='ringing')setStatus(v)}
  if(tone){stopTone=tone({deadline,onStatus:accept});accept('playing')}
  else stopTone=audio.start({deadline,onStatus:accept})
 }
 function retrySound(){if(current?.status==='ringing'&&deadline>now()){void audio.prime();play()}}
 function apply(s){const parsed=safeState(s);if(!parsed)return false;const tag=typeof parsed.scopeTag==='string'&&/^[a-f0-9]{64}$/.test(parsed.scopeTag)?parsed.scopeTag:null;if(parsed.scopeTag!==undefined&&!tag)return false;if(scopeTag!==tag){stopSound();current=null;lastRing=null;scopeTag=tag}const prior=current;current=parsed
  if(parsed.status!=='ringing'){if(parsed.status!=='armed'||prior?.status!=='armed'||prior.dueAt!==parsed.dueAt)stopSound()}
  else if(allowed()&&Number.isFinite(parsed.firedAt)){
   const key=parsed.dueAt+':'+parsed.firedAt,age=now()-parsed.firedAt
   if(key!==lastRing){
    lastRing=key;stopSound()
    if(age>=0&&age<=60000&&parsed.firedAt>=parsed.dueAt){
     deadline=parsed.firedAt+MAX_RING_MS;play();notify('Будильник в '+date(parsed.dueAt))
    }else soundState='ended'
   }
  }
  draw();return true
 }
 async function setAlarm(localDateTime){
  // The actual click provides the user activation needed by WebAudio.
  // Never block setting the alarm on audio permission or provider availability.
  const priming=tone?Promise.resolve(true):audio.prime()
  await change('alarm:set',{localDateTime})
  const expected=current?.dueAt,g=generation,ready=await priming
  if(allowed()&&g===generation&&current?.status==='armed'&&current.dueAt===expected&&!ready){soundState='blocked';draw()}
 }
 async function sync(){if(!allowed()||busy)return;const g=++generation,seq=eventSeq;try{const s=await call('alarm:state',{});if(g===generation&&seq===eventSeq&&allowed())apply(s)}catch{if(g===generation&&seq===eventSeq&&current?.status!=='ringing'){current=null;draw()}}}
 async function change(op,data){if(busy||!allowed())return;const g=++generation,seq=eventSeq;busy=true;draw();error('');try{const s=await call(op,data);if(g===generation&&allowed()){if(seq===eventSeq&&!apply(s))throw Error('Состояние не подтверждено');error(op==='alarm:set'?'Будильник сохранён.':'Состояние подтверждено.')}}catch(err){if(g===generation)error(russianError(err))}finally{if(g===generation){busy=false;draw()}}}
 function open(){if(!allowed()||d.open)return;input.value=current?.status==='armed'&&current.localDateTime?current.localDateTime:localInput(now()+60000);hm.value=input.value.slice(11);error('');d.showModal();if(!tone&&current?.status!=='ringing')void audio.prime();draw();sync()}
 button.onclick=open;input.oninput=draw;hm.oninput=draw;draw()
 return {sync,event(s){if(!allowed()||!safeState(s))return;const incoming=s.scopeTag??null;if(incoming!==scopeTag)return;++eventSeq;apply(s)},clear(){++generation;busy=false;current=null;scopeTag=null;lastRing=null;stopSound();audio.dispose();if(d.open)d.close();draw()},dialog:d}
}
export {nextTime}
