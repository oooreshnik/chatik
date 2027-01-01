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
export function renderDevicesSettings(host,input={}){
 if(!host||typeof host.replaceChildren!=='function')throw Error('Devices host required')
 const doc=host.ownerDocument||document,view=buildDevicesView(input)
 const wrap=el(doc,'div','chatik-devices'),summary=el(doc,'p','chatik-device-note','Устройства M5 в Чатике — отдельный дополнительный модуль. Этот экран показывает возможности и только подтверждённое состояние.')
 const detail=view.module.state==='unknown'?'В этой сборке управляющий модуль и проверка его состояния ещё не подключены. Данные об установке и связи недоступны.':view.module.state==='stale'?'Последняя проверка устарела. Состояние подключения неизвестно.':view.module.state==='installed'?'Установка подтверждена локальным модулем. Состояние каждого устройства проверяется отдельно.':'Отсутствие управляемого компонента подтверждено.'
 wrap.append(summary,card(doc,'Chatik Bridge',view.module.state,detail),
  card(doc,'Dot Voice Bridge','unmanaged','Самостоятельная программа. Чатик не проверяет, не устанавливает, не останавливает и не перепрошивает её.'))
 for(const d of view.devices){
  const node=card(doc,d.name,d.compatibility,d.hardware)
  const conn=el(doc,'span','chatik-device-connection','Связь: '+stateText[d.connection]);conn.dataset.state=d.connection
  const voice=el(doc,'p','chatik-device-note',d.voiceDetail);voice.dataset.voiceCapability=d.voice
  node.append(conn,voice);wrap.append(node)
 }
 wrap.append(el(doc,'p','chatik-device-note','Установка, запуск моста, сопряжение и обновление прошивки появятся после реализации управляемого компонента. Никаких действий на устройствах здесь не выполняется.'))
 host.replaceChildren(wrap);return view
}
