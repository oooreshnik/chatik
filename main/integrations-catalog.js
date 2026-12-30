'use strict'
// A catalog and a portable, inert outline. Not a scheduler or executor.
const FORMAT='chatik-workflow-outline',VERSION=1,MAX_STEPS=8,MAX_BYTES=4096
const PRESETS=Object.freeze([
 {id:'developer',label:'Разработчик',mode:'code',skills:['builtin-code-delivery','builtin-safe-work']},
 {id:'reviewer',label:'Ревьюер',mode:'code',skills:['builtin-code-review','builtin-safe-work']},
 {id:'architect',label:'Архитектор',mode:'code',skills:['builtin-architecture','builtin-safe-work']},
 {id:'game-designer',label:'Игровой дизайнер',mode:'game',skills:['builtin-game-prototype','builtin-safe-work']},
 {id:'presentation-editor',label:'Редактор презентаций',mode:'slides',skills:['builtin-slides-story','builtin-slides-layout']}
])
const plain=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype
const exact=(v,keys)=>plain(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
function catalog({skillsView={},github={},ego={}}={}){
 const modes=new Set((skillsView.modes||[]).map(x=>x.id))
 const skills=(skillsView.skills||[]).filter(s=>s.builtin===true)
 const existing=new Map(skills.map(s=>[s.id,s]))
 const roles=PRESETS.filter(p=>modes.has(p.mode)&&p.skills.every(id=>existing.has(id)&&[p.mode,'all'].includes(existing.get(id).mode)))
  .map(p=>({...p,skills:p.skills.map(id=>({id,title:existing.get(id).title}))}))
 const egoConnected=ego.installed===true&&ego.eligible===true&&ego.connected===true&&ego.state==='connected'&&ego.protectedRoute===false
 const egoState=ego.eligible===false?'unavailable':ego.installed!==true?'not-detected':egoConnected?'connected':['connection-lost','connecting','stopping'].includes(ego.state)?ego.state:'installed-unverified'
 return {roles,skillsCount:(skillsView.skills||[]).length,activeSkills:(skillsView.effectiveIds||[]).length,
  integrations:[
   {id:'github',label:'GitHub MCP',state:github.eligible!==true?'unavailable':github.bound===true?'bound':'not-connected',detail:'Подключение брокера только на время задачи; привязка проекта не означает активный сеанс.'},
   {id:'ego-browser',label:'Ego Browser MCP',state:egoState,enabled:egoConnected,detail:egoConnected?'Отдельная область вкладок Ego Default; открытие подтверждённого HTTPS-адреса и чтение. Внешний маршрут, изоляция cookies не подтверждена.':'Выберите локальный Ego Default явно. Защищённый маршрут не подтверждён; автоматического подключения нет.'}
  ]}
}
function validate(text,view){
 if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>MAX_BYTES)throw Error('Размер схемы превышает 4 КБ')
 let data
 try{data=JSON.parse(text)}catch{throw Error('Некорректный JSON')}
 if(!exact(data,['format','version','steps'])||data.format!==FORMAT||data.version!==VERSION||
   !Array.isArray(data.steps)||data.steps.length<1||data.steps.length>MAX_STEPS)throw Error('Допустима только схема Chatik Workflow Outline v1, 1–8 этапов')
 const roles=new Map((view?.roles||[]).map(r=>[r.id,r]))
 const steps=data.steps.map(s=>{
  if(!exact(s,['role'])||typeof s.role!=='string'||!roles.has(s.role))throw Error('Роль недоступна или неизвестна')
  return {role:s.role}
 })
 return {format:FORMAT,version:VERSION,steps}
}
function exportOutline(roleIds,view){
 if(!Array.isArray(roleIds)||roleIds.length<1||roleIds.length>MAX_STEPS||roleIds.some(id=>typeof id!=='string'||id.length>64))throw Error('Выберите 1–8 ролей')
 return JSON.stringify(validate(JSON.stringify({format:FORMAT,version:VERSION,steps:roleIds.map(role=>({role}))}),view),null,2)
}
module.exports={catalog,validate,exportOutline,FORMAT,VERSION,MAX_STEPS,MAX_BYTES}
