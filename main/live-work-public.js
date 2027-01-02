'use strict'
// Public presentation metadata only. Never pass arbitrary provider payloads,
// raw tools, reasoning, paths, credentials, snippets, or unconfirmed links.
const secret=/(?:(?:^|[^a-z])(?:secret|private|credential|credentials|password|passwd|token|apikey|api[-_ ]key|auth|authorization|bearer)(?:[^a-z]|$)|(?:^|[^a-z])(?:sk[-_]|AIza|AQ\.|gh[opsu]_)[A-Za-z0-9_-]*|секрет|парол|уч[её]тн|закрытый ключ|приватн|токен\s*[:=])/iu
const control=/[\x00-\x1f\x7f-\x9f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069]/
const opaque=/[A-Za-z0-9_-]{24,}/
const textSafe=(value,max=180)=>{
 if(typeof value!=='string')return null
 const v=value.trim()
 if(!v||v.length>max||control.test(v)||secret.test(v)||opaque.test(v)||/(?:https?:\/\/|file:|[A-Za-z]:[\\/]|[\\/][A-Za-z0-9._-]+[\\/]|\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?:\d[ .-]?){10,})/i.test(v)||/[<>{}`\\|$]/.test(v)||/\b(?:\.env|id_rsa|id_ed25519|config\.json)\b/i.test(v))return null
 if(!/^[\p{L}\p{M}\p{N}\p{Zs}.,!?():;«»"'+_\-–—/№&]+$/u.test(v))return null
 return v.replace(/ +/g,' ')
}
function publicUrl(value){
 if(typeof value!=='string'||value.length>500||control.test(value)||/[\s%\\]/.test(value)||secret.test(value)||opaque.test(value)||!/^https:\/\//i.test(value))return null
 let u;try{u=new URL(value)}catch{return null}
 const host=u.hostname.toLowerCase()
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||!/^([a-z0-9-]+\.)+[a-z]{2,63}$/.test(host)||/(?:^|\.)(?:localhost|local|internal|test|invalid|example|onion|lan|home|corp|arpa)$/.test(host)||/^\d+(?:\.\d+)*$/.test(host))return null
 if(u.pathname.split('/').some(x=>x.startsWith('.')||x.length>70||secret.test(x)||opaque.test(x)))return null
 // Explicitly no private or token-bearing query/fragment is retained.
 return u.href
}
function webFields(raw={}){
 const queries=[],sources=[]
 for(const value of [raw.query,...(Array.isArray(raw.queries)?raw.queries.slice(0,12):[])]){
  const q=textSafe(value,180)
  if(q&&!queries.includes(q)&&queries.length<4)queries.push(q)
 }
 for(const v of (Array.isArray(raw.sources)?raw.sources:[]).slice(0,16)){
  if(!v||typeof v!=='object'||Array.isArray(v))continue
  const url=publicUrl(v.url)
  if(!url||sources.some(s=>s.url===url)||sources.length>=6)continue
  const title=textSafe(v.title,160)
  sources.push({url,...(title?{title}:{})})
 }
 return {...(queries.length?{queries}:{}),...(sources.length?{sources}:{})}
}
function safeImageFilename(source){
 if(typeof source!=='string')return null
 const v=source.split(/[\\/]/).at(-1)
 return /^[\p{L}\p{N}][\p{L}\p{N}_. -]{0,87}\.(?:png|jpe?g|webp)$/iu.test(v)&&!/secret|credential|password|token|apikey|private|auth|passwd|keyring|sk[-_]|AIza|gh[opsu]_/i.test(v)&&!opaque.test(v)?v:null
}
const BAD=new Set(['failed','cancelled','error','interrupted','declined','rejected','blocked','stopped','skipped'])
const TERMINAL_STATUS=new Set([...BAD,'completed','success','succeeded','unavailable'])
const activeEvent=e=>!!e&&['started','updated'].includes(e.phase)&&!TERMINAL_STATUS.has(e.status)
function inlineVisible(e){
 if(!e)return false
 if(e.type==='image-view')return e.phase==='completed'&&!BAD.has(e.status)
 if(e.type==='web')return e.action==='search'
 if(e.type==='warning')return ['approval','guardianWarning','security','blocked','quota','rate-limit'].includes(e.warningCode)
 return false
}
const descriptions=Object.freeze({
 command:['Выполняет команду','Команда'],file:['Работает с файлами','Изменения файлов'],mcp:['Вызывает MCP-инструмент','MCP-инструмент'],plan:['Обновляет план','План'],context:['Работает с контекстом','Контекст'],model:['Меняет модель','Модель'],warning:['Предупреждение','Предупреждение'],hook:['Выполняет обработчик','Обработчик'],web:['Выполняет веб-действие','Веб-действие'],agent:['Работает с субагентами','Субагенты'],'image-view':['Просматривает изображение','Просмотр изображения'],'image-generation':['Создаёт изображение','Генерация изображения']
})
function operationLabel(e,{last=false}={}){
 if(!e||!Object.hasOwn(descriptions,e.type))return ''
 let [verb,noun]=descriptions[e.type]
 if(e.type==='web'){const row={search:['Ищет в интернете','Поиск в интернете'],openPage:['Открывает страницу','Открытие страницы'],findInPage:['Ищет на странице','Поиск на странице']}[e.action];if(row)[verb,noun]=row}
 if(e.type==='warning')return e.warningCode==='approval'?'Требуется подтверждение':'Уведомление Codex'
 if(!last&&activeEvent(e))return verb
 const phase=({cancelled:' · отменено',stopped:' · остановлено',interrupted:' · прервано',declined:' · отклонено',rejected:' · отклонено',blocked:' · заблокировано',skipped:' · пропущено',unavailable:' · недоступно',completed:' · завершено',success:' · завершено',succeeded:' · завершено',failed:' · ошибка',error:' · ошибка'})[e.status]||(e.phase==='failed'?' · ошибка':e.phase==='completed'?' · завершено':'')
 return (last?'Последнее: ':'')+noun+phase
}
module.exports={textSafe,publicUrl,webFields,safeImageFilename,activeEvent,inlineVisible,operationLabel}
