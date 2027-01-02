'use strict'
const crypto=require('node:crypto'),publicMeta=require('./live-work-public')
const LABELS=Object.freeze({command:'Команда',file:'Изменения файлов',mcp:'MCP-инструмент',plan:'План',context:'Контекст',model:'Модель',warning:'Предупреждение',hook:'Хук',web:'Веб-действие',agent:'Агент','image-view':'Просмотр изображения','image-generation':'Создание изображения'})
const TYPES=new Set(Object.keys(LABELS)),PHASES=new Set(['notice','started','updated','completed','failed'])
const STATES=new Set(['started','running','working','in_progress','inProgress','succeeded','stopped','pending','completed','failed','cancelled','error','success','approved','rejected','unavailable','unknown','interrupted','declined','blocked','skipped'])
const NUMBERS=['count','durationMs','outputBytes','progressCount','fileCount','added','removed','changed','diffAdded','diffRemoved','completedCount','totalCount','subagentCount']
const ACTIONS=new Set(['read','write','edit','add','delete','rename','search','browse','open','close','openPage','findInPage','start','finish','spawn','wait','resume','compact','compaction','model-change','switch','request','response','call','update','completed','failed'])
const WARNING=new Set(['blocked','security','quota','rate-limit','context','model','approval','hook','provider','unknown','warning','configWarning','guardianWarning','deprecationNotice'])
const HOOKS=new Set(['pre-tool','post-tool','session-start','session-end','stop','user-prompt-submit','before-tool','after-tool','unknown','SessionStart','UserPromptSubmit','PreToolUse','PostToolUse','Stop','SubagentStart','SubagentStop','PreCompact','PostCompact','Notification','PermissionRequest','sessionStart','userPromptSubmit','preToolUse','postToolUse','stop','subagentStart','subagentStop','preCompact','postCompact','notification','permissionRequest'])
const model=v=>typeof v==='string'&&/^(?:gpt-\d(?:\.\d+)?(?:-[a-z]{2,12}){0,3}|codex(?:-[a-z]{2,12}){0,3}|o[134](?:-[a-z]{2,12}){0,2}|astra[- ]?\d(?:\.\d+)?(?:-[a-z]{2,12}){0,2})$/i.test(v)?v:null
function normalize(input,now=Date.now()){
 if(!input||typeof input!=='object'||!TYPES.has(input.type)||!PHASES.has(input.phase)||input.phase==='notice'&&input.type!=='warning'||typeof input.itemId!=='string'||input.itemId.length<1||input.itemId.length>512)return null
 const itemId=crypto.createHash('sha256').update(input.type+'\0'+input.itemId).digest('hex').slice(0,32)
 const e={type:input.type,phase:input.phase,itemId,label:LABELS[input.type],at:Number.isSafeInteger(input.at)&&input.at>0&&Math.abs(now-input.at)<=86400000?input.at:now}
 if(STATES.has(input.status))e.status=input.status
 if(input.truncated===true)e.truncated=true
 for(const k of NUMBERS)if(Number.isSafeInteger(input[k])&&input[k]>=0&&input[k]<=1000000000)e[k]=input[k]
 if(Number.isSafeInteger(input.exitCode)&&input.exitCode>=-65536&&input.exitCode<=65536)e.exitCode=input.exitCode
 if(ACTIONS.has(input.action))e.action=input.action
 if(WARNING.has(input.warningCode))e.warningCode=input.warningCode
 if(HOOKS.has(input.hookKind))e.hookKind=input.hookKind
 for(const k of ['modelFrom','modelTo']){const m=model(input[k]);if(m)e[k]=m}
 if(e.type==='web')Object.assign(e,publicMeta.webFields({queries:input.queries,sources:input.sources}))
 return e
}
function upsert(chat,turnId,event,max=80,anchor=null){
 if(!chat||typeof chat.id!=='string'||typeof chat.root!=='string'||typeof turnId!=='string'||!event)return null
 const rows=Array.isArray(chat.liveWork)?chat.liveWork:[]
 const idx=rows.findIndex(r=>r?.turnId===turnId&&r.event?.itemId===event.itemId)
 const previous=idx>=0?rows[idx].event:null
 if(previous&&['completed','failed'].includes(previous.phase))return null
 const next={...(previous||{}),...event}
 if(previous&&JSON.stringify({...previous,at:0})===JSON.stringify({...next,at:0}))return null
 const first=idx>=0?rows[idx].anchor:anchor
 const safeAnchor=first&&Number.isSafeInteger(first.messageIndex)&&first.messageIndex>=0&&Number.isSafeInteger(first.textOffset)&&first.textOffset>=0&&Number.isSafeInteger(first.sequence)&&first.sequence>=0?{messageIndex:first.messageIndex,textOffset:first.textOffset,sequence:first.sequence}:null
 const row={chatId:chat.id,turnId,root:chat.root,event:next,...(safeAnchor?{anchor:safeAnchor}:{})}
 if(idx>=0)rows[idx]=row;else rows.push(row)
 chat.liveWork=rows.slice(-Math.max(1,Math.min(100,max)))
 return row
}
function createPreviewCache({maxBytes=2000000,maxItems=12}={}){
 const entries=new Map();let total=0
 function remove(token){const v=entries.get(token);if(v){total-=v.bytes;entries.delete(token)}}
 function add(scope,value){
  if(!scope||typeof scope.chatId!=='string'||typeof scope.turnId!=='string'||typeof scope.root!=='string'||typeof scope.projectId!=='string'||!scope.db)return null
  if(!value||typeof value.dataUrl!=='string'||!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value.dataUrl)||!['image/png','image/jpeg','image/webp'].includes(value.mime)||!value.dataUrl.startsWith('data:'+value.mime+';base64,')||!Number.isSafeInteger(value.width)||!Number.isSafeInteger(value.height)||value.width<1||value.height<1||value.width>480||value.height>480)return null
  const bytes=Buffer.byteLength(value.dataUrl);if(bytes>350000||bytes>maxBytes)return null
  while(entries.size>=maxItems||total+bytes>maxBytes)remove(entries.keys().next().value)
  const token=crypto.randomBytes(32).toString('hex'),data={dataUrl:value.dataUrl,mime:value.mime,width:value.width,height:value.height}
  entries.set(token,{scope:{...scope},data,bytes});total+=bytes
  return {token,mime:data.mime,width:data.width,height:data.height}
 }
 function get(token,scope){
  if(typeof token!=='string'||!(/^[a-f0-9]{64}$/.test(token)))return null
  const v=entries.get(token);if(!v||!scope||['db','root','projectId','chatId','turnId'].some(k=>v.scope[k]!==scope[k]))return null
  return {...v.data}
 }
 return {add,get,clear(){entries.clear();total=0},remove}
}
// These are already reduced/verified thumbnails, not source images. Workspace
// keeps this journal out of renderer state and encrypts the entire profile DB.
const THUMB_TTL=7*24*60*60*1000,THUMB_BYTES=1500000,THUMB_ITEMS=8
function validThumbnail(v){
 return !!v&&typeof v.dataUrl==='string'&&v.dataUrl.length<=350000&&['image/png','image/jpeg','image/webp'].includes(v.mime)&&v.dataUrl.startsWith('data:'+v.mime+';base64,')&&/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v.dataUrl)&&Number.isSafeInteger(v.width)&&v.width>=1&&v.width<=480&&Number.isSafeInteger(v.height)&&v.height>=1&&v.height<=480
}
function thumbnailScope(db,x){
 const c=Array.isArray(db?.chats)&&db.chats.find(c=>c.id===x.chatId&&c.root===x.root&&c.projectId===x.projectId)
 return !!c&&Array.isArray(c.liveWork)&&c.liveWork.some(r=>r.turnId===x.turnId&&r.event?.preview?.token===x.token)
}
function pruneThumbnails(db,now=Date.now()){
 if(!db||!Object.hasOwn(db,'liveThumbnailStore'))return
 let bytes=0;const items=[]
 for(const x of (Array.isArray(db.liveThumbnailStore)?db.liveThumbnailStore:[]).slice(-THUMB_ITEMS).reverse()){
  if(!x||!Number.isSafeInteger(x.expiresAt)||x.expiresAt<=now||x.expiresAt>now+THUMB_TTL||typeof x.token!=='string'||!(/^[a-f0-9]{64}$/.test(x.token))||!validThumbnail(x)||!thumbnailScope(db,x)||items.some(r=>r.token===x.token))continue
  bytes+=x.dataUrl.length;if(bytes>THUMB_BYTES)break;items.push(x)
 }
 db.liveThumbnailStore=items.reverse()
}
function rememberThumbnail(db,scope,ref,value,now=Date.now()){
 if(!db||scope?.db!==db||!ref||!validThumbnail(value)||!(/^[a-f0-9]{64}$/.test(ref.token||'')))return false
 const x={token:ref.token,root:scope.root,projectId:scope.projectId,chatId:scope.chatId,turnId:scope.turnId,expiresAt:now+THUMB_TTL,dataUrl:value.dataUrl,mime:value.mime,width:value.width,height:value.height}
 if(!thumbnailScope(db,x))return false
 db.liveThumbnailStore=[...(Array.isArray(db.liveThumbnailStore)?db.liveThumbnailStore:[]),x]
 pruneThumbnails(db,now);return db.liveThumbnailStore.some(r=>r.token===ref.token)
}
function storedThumbnail(db,scope,token,now=Date.now()){
 if(!db||scope?.db!==db||typeof token!=='string'||!(/^[a-f0-9]{64}$/.test(token)))return null
 pruneThumbnails(db,now)
 const x=db.liveThumbnailStore?.find(x=>x.token===token&&['root','projectId','chatId','turnId'].every(k=>x[k]===scope[k]))
 return x?{dataUrl:x.dataUrl,mime:x.mime,width:x.width,height:x.height}:null
}
const safeImageFilename=publicMeta.safeImageFilename
// Thumbnails are optional cache data. Preserve all user chat/event state when
// the encrypted workspace reaches its existing size budget.
function serializeWorkspace(db,maxBytes=24000000){
 let data=JSON.stringify(db)
 if(Array.isArray(db?.liveThumbnailStore))while(Buffer.byteLength(data)>maxBytes&&db.liveThumbnailStore.length){
  db.liveThumbnailStore.shift();data=JSON.stringify(db)
 }
 return data
}
module.exports={normalize,upsert,createPreviewCache,pruneThumbnails,rememberThumbnail,storedThumbnail,safeImageFilename,serializeWorkspace}
