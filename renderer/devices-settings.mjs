// Read-only desktop Settings view, separate managed Chatik module and external
// Dot Bridge. Hardware facts are from manufacturer specifications:
// https://docs.m5stack.com/en/core/StickC-Plus2
// https://docs.m5stack.com/en/core/StickS3
// Hardware capability ≠ software integration, firmware compatibility or live connection.
// No IPC, install, process probing, device access, credential handling, or network here.
const MAX_AGE=120000,ID=/^[A-Za-z0-9_-]{1,128}$/
const models=[
 {id:'m5stickc-plus2',name:'M5StickC PLUS2',hardware:'Микрофон · Wi-Fi 2,4 ГГц · USB-C · зуммер',voice:'unsupported',voiceDetail:'Встроенного речевого динамика нет; зуммер для сигналов. Голосовые ответы — через компьютер.'},
 {id:'m5sticks3',name:'M5StickS3',hardware:'MEMS-микрофон · Wi-Fi 2,4 ГГц · USB-C · динамик 1 Вт',voice:'hardware-capable',voiceDetail:'Аппаратно есть речевой звук; воспроизведение через Чатик требует отдельной прошивки и проверки.'}
]
const fresh=(t,now)=>Number.isSafeInteger(t)&&t>0&&t<=now&&now-t<=MAX_AGE
const support=new Set(['supported','unsupported','unverified']),connections=new Set(['connected','disconnected','unknown'])
const stateText={
 'unknown':'Неизвестно','stale':'Данные устарели','not-installed':'Не установлен','installed':'Установлен','connected':'Подключён','disconnected':'Не подключён',
 'unmanaged':'Внешний · не управляется','supported':'Совместимость проверена','unsupported':'Не поддерживается','unverified':'Совместимость не проверена'
}
export function buildDevicesView({profileId,observation,trustedMain=false,now=Date.now()}={}){
 // Even a well-shaped value is not proof: future caller must obtain this DTO
 // from its authorized main process. The current build has no such endpoint.
 const valid=trustedMain===true&&typeof profileId==='string'&&ID.test(profileId)&&Number.isSafeInteger(now)&&now>0&&
  observation?.version===1&&observation.source==='chatik-main-devices'&&observation.profileId===profileId&&
  observation.module?.managed===true&&typeof observation.module.installed==='boolean'&&Array.isArray(observation.devices)&&observation.devices.length<=2
 const observedAt=valid&&fresh(observation.observedAt,now)?observation.observedAt:null
 let module={state:valid&&!observedAt?'stale':'unknown',observedAt:null}
 if(observedAt)module={state:observation.module.installed?'installed':'not-installed',observedAt}
 const devices=models.map(m=>{
  const list=observedAt?observation.devices.filter(v=>v?.model===m.id):[]
  const o=list.length===1?list[0]:null
  // The host must attest the selected physical Chatik mode and its exact profile.
  // Dot pairings/sessions, model identity alone and generic verification are not
  // evidence of Chatik connection. These are bounded attestations, not IDs/secrets.
  const proof=!!o&&o.profileId===profileId&&o.mode==='chatik'&&o.verified===true&&fresh(o.observedAt,now)&&o.observedAt<=observedAt&&support.has(o.support)&&connections.has(o.connection)
  const firmwareCompatible=proof&&o.firmwareCapability==='chatik-compatible'
  const compatibility=proof&&o.support==='supported'&&!firmwareCompatible?'unverified':proof?o.support:'unverified'
  const paired=proof&&o.pairing==='chatik-confirmed'&&firmwareCompatible&&compatibility==='supported'
  let connection='unknown'
  if(paired&&module.state==='installed'&&o.connection==='disconnected'&&o.session==='disconnected')connection='disconnected'
  if(paired&&module.state==='installed'&&o.connection==='connected'&&o.session==='chatik-confirmed')connection='connected'
  return {...m,compatibility,connection,observedAt:proof?o.observedAt:null}
 })
 if(observedAt&&module.state==='not-installed'&&observation.devices.some(d=>d?.profileId===profileId&&d.mode==='chatik'&&d.connection==='connected')){
  // Contradictory observation. Never label an uninstalled component connected.
  module={state:'unknown',observedAt:null}
  for(const d of devices){d.compatibility='unverified';d.connection='unknown';d.observedAt=null}
 }
 return {version:1,module,external:{state:'unmanaged'},devices}
}
const el=(doc,tag,cls='',text='')=>{const e=doc.createElement(tag);e.className=cls;e.textContent=text;return e}
function card(doc,title,state,detail){
 const node=el(doc,'article','chatik-device-card'),head=el(doc,'div','chatik-device-card-head')
 const pill=el(doc,'span','chatik-device-state',stateText[state]||stateText.unknown);pill.dataset.state=state
 head.append(el(doc,'h4','',title),pill);node.append(head,el(doc,'p','chatik-device-note',detail));return node
}

function ownerControls(doc,control,run){
 if(!control||typeof run!=='function'||typeof control.available!=='boolean')return null
 const panel=el(doc,'article','chatik-device-card'),buttons=el(doc,'div','chatik-device-actions')
 const labels={unknown:'Не проверен',installed:'Установлен','not-installed':'Не установлен',unpaired:'Не сопряжён',pending:'Ожидает USB',configured:'Ожидает TLS',paired:'Сопряжён'}
 panel.append(el(doc,'h4','','Управление Chatik Bridge'),el(doc,'p','chatik-device-note','Модуль: '+(labels[control.module]||'Неизвестно')+' · '+(labels[control.pairing]||'Неизвестно')+(control.connected===true?' · Связь подтверждена':' · Нет подтверждённого подключения')))
 const button=(label,kind,enabled,payload=()=>({}))=>{const b=el(doc,'button','chatik-device-button',label);b.type='button';b.disabled=!enabled;b.onclick=()=>{if(b.disabled)return;const value=payload();b.disabled=true;void run(kind,value)};return b}
 buttons.append(button('Обновить','status',true),button('Установить модуль','install',control.canInstall===true),button('Подключить','connect',control.canConnect===true),button('Отключить','disconnect',control.canDisconnect===true))
 panel.append(buttons)
 if(control.available!==true){const why=control.reason==='owner-required'?'Открой основной профиль Pro в локальном режиме. Подключение устройства пока недоступно.':control.reason==='loading'?'Проверяю состояние отдельного моста…':'Проверенный DEV-модуль пока недоступен. Старый Dot Bridge продолжает работать отдельно.';panel.append(el(doc,'p','chatik-device-note',why));return panel}
 if(control.canPair===true&&control.pairing==='configured'){
  panel.append(el(doc,'p','chatik-device-note','USB уже подтверждён. Оставь M5 в режиме Chatik (APP); при проверке сети коротко нажми A для подтверждения голосового канала.'),button('Проверить TLS-подключение','pair',true,()=>({host:'',ssid:'',password:'',port:''})))
 }else if(control.canPair===true){
  const form=el(doc,'div','chatik-device-fields'),field=(label,type,placeholder)=>{const box=el(doc,'label','chatik-device-field',label),i=el(doc,'input');i.type=type;i.placeholder=placeholder;i.autocomplete='off';box.append(i);form.append(box);return i}
  const host=field('IPv4 компьютера','text','192.168.1.10'),ssid=field('Имя Wi-Fi','text','SSID'),pwd=field('Пароль Wi-Fi','password',''),port=field('USB-порт M5','text','COM5')
  if(typeof control.suggestedHost==='string'&&/^[0-9.]+$/.test(control.suggestedHost))host.value=control.suggestedHost
  if(typeof control.suggestedPort==='string'&&/^COM[1-9][0-9]{0,2}$/.test(control.suggestedPort))port.value=control.suggestedPort
  const pair=button('Выполнить USB-сопряжение','pair',true,()=>{const v={host:host.value,ssid:ssid.value,password:pwd.value,port:port.value.toUpperCase()};pwd.value='';return v})
  panel.append(el(doc,'p','chatik-device-note','На M5 выбери Chatik (APP), затем открой USB pairing удержанием B. Отпусти A во время USB-записи. После появления APP Wi-Fi коротко нажми A для проверки голосового канала; пароль не сохраняется в приложении.'),form,pair)
 }
 const settings=el(doc,'div','chatik-device-fields'),check=(label,flag)=>{const line=el(doc,'label','chatik-device-toggle'),i=el(doc,'input');i.type='checkbox';i.checked=flag===true;line.append(i,el(doc,'span','',label));settings.append(line);return i}
 const quota=check('Показывать разрешённые лимиты Codex на M5',control.localQuotaEnabled),notice=check('Уведомлять о подтверждённом восстановлении лимитов',control.notifyQuotaRestored),tasks=check('Показывать состояние моих задач на M5',control.shareTasksEnabled)
 notice.disabled=!quota.checked;quota.onchange=()=>{notice.disabled=!quota.checked;if(!quota.checked)notice.checked=false}
 panel.append(settings,button('Сохранить настройки','consent',true,()=>({localQuotaEnabled:quota.checked,notifyQuotaRestored:quota.checked&&notice.checked,shareTasksEnabled:tasks.checked})))
 return panel
}

export function renderDevicesSettings(host,input={}){
 if(!host||typeof host.replaceChildren!=='function')throw Error('Devices host required')
 const doc=host.ownerDocument||document,view=buildDevicesView(input)
 const wrap=el(doc,'div','chatik-devices'),summary=el(doc,'p','chatik-device-note','Устройства M5 в Чатике — отдельный дополнительный модуль. Этот экран показывает возможности и только подтверждённое состояние.')
 const detail=view.module.state==='unknown'?'Состояние отдельного моста пока не подтверждено. Нажми «Обновить», чтобы проверить установку.':view.module.state==='stale'?'Последняя проверка устарела. Состояние подключения неизвестно.':view.module.state==='installed'?'Установка подтверждена локальным модулем. Состояние каждого устройства проверяется отдельно.':'Отсутствие управляемого компонента подтверждено.'
 wrap.append(summary,card(doc,'Chatik Bridge',view.module.state,detail),
  card(doc,'Dot Voice Bridge','unmanaged','Самостоятельная программа. Чатик не проверяет, не устанавливает, не останавливает и не перепрошивает её.'))
 for(const d of view.devices){
  const node=card(doc,d.name,d.compatibility,d.hardware)
  const conn=el(doc,'span','chatik-device-connection','Связь: '+stateText[d.connection]);conn.dataset.state=d.connection
  const voice=el(doc,'p','chatik-device-note',d.voiceDetail);voice.dataset.voiceCapability=d.voice
  node.append(conn,voice);wrap.append(node)
 }
 wrap.append(el(doc,'p','chatik-device-note','Установка и подключение Chatik Bridge независимы от Dot. Сопряжение требует физического режима APP и отдельного подтверждения. Прошивка здесь не обновляется.'))
 const controls=ownerControls(doc,input.controls,input.onAction);if(controls)wrap.prepend(controls);
 host.replaceChildren(wrap);return view
}
