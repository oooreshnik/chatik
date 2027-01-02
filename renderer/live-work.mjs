import {imageInspector} from './image-inspector.mjs'
// Scoped, bounded presentation of confirmed provider/workspace events only.
// No raw command/arguments, logs, internal reasoning, or filesystem paths.
import publicMeta from '../main/live-work-public.js'
export const operationLabel=publicMeta.operationLabel
const TYPES={command:'Команда',file:'Изменение файлов',mcp:'MCP-инструмент',plan:'План работы',context:'Контекст',model:'Модель',warning:'Предупреждение',hook:'Обработчик',web:'Поиск',agent:'Подагент', 'image-view':'Просмотр изображения','image-generation':'Генерация изображения'}
const PHASES={notice:'Уведомление',started:'Начато',updated:'В процессе',completed:'Завершено',failed:'Ошибка'}
const phaseLabel=e=>e.type==='warning'?'Codex · '+(e.count||1):e.type==='image-view'&&e.phase==='completed'?'Просмотрено':({completed:'Завершено',success:'Завершено',succeeded:'Завершено',failed:'Ошибка',error:'Ошибка',stopped:'Остановлено',cancelled:'Отменено',interrupted:'Прервано',declined:'Отклонено',rejected:'Отклонено',unavailable:'Недоступно',blocked:'Заблокировано',skipped:'Пропущено'})[e.status]||PHASES[e.phase]
const NUMS=['durationMs','exitCode','outputBytes','progressCount','fileCount','added','removed','changed','diffAdded','diffRemoved','completedCount','totalCount','subagentCount','count']
const MAX_ITEMS=100,MAX_TURNS=12,MAX_CHATS=10,MAX_IMAGES=6,MAX_DATA=350_000
const ID=/^[A-Za-z0-9._:-]{1,120}$/,MODEL=/^(?:gpt-\d(?:\.\d+)?(?:-[a-z]{2,12}){0,3}|codex(?:-[a-z]{2,12}){0,3}|o[134](?:-[a-z]{2,12}){0,2}|astra[- ]?\d(?:\.\d+)?(?:-[a-z]{2,12}){0,2})$/i,TOKEN=/^[a-f0-9]{64}$/
const raster=new Set(['image/png','image/jpeg','image/webp'])
const make=(tag,cls='',text='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n}
const btn=(text,action,cls='')=>{const b=make('button',cls,text);b.type='button';b.onclick=action;return b}
const integer=v=>Number.isSafeInteger(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER
const scopeKey=x=>JSON.stringify([x?.profileId||'',x?.root||'',x?.chatId||''])
const matches=(a,b)=>a?.root===b?.root&&a?.chatId===b?.chatId
const itemKey=x=>x.turnId+'\u0000'+x.event.type+'\u0000'+x.event.itemId
const firstAt=x=>x.anchor?.firstAt??x.event.at
const chronology=(a,b)=>a.turnId===b.turnId&&a.anchor&&b.anchor?a.anchor.sequence-b.anchor.sequence:firstAt(a)-firstAt(b)
const fmtNum=v=>new Intl.NumberFormat('ru-RU').format(v)
const duration=v=>v<1000?fmtNum(v)+' мс':v<60000?(v/1000).toFixed(v<10000?1:0)+' с':Math.floor(v/60000)+' мин '+Math.round(v%60000/1000)+' с'
const fmtTime=v=>v?new Date(v).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'Время не указано'
export function normalizeLiveWork(raw){
 const e=raw?.event
 if(!raw||typeof raw.root!=='string'||!raw.root||raw.root.length>4096||typeof raw.chatId!=='string'||!ID.test(raw.chatId)||typeof raw.turnId!=='string'||!ID.test(raw.turnId)||!e||!Object.hasOwn(TYPES,e.type)||!Object.hasOwn(PHASES,e.phase)||typeof e.itemId!=='string'||!ID.test(e.itemId)||!integer(e.at)||e.at>8.64e15)return null
 const event={type:e.type,phase:e.phase,itemId:e.itemId,at:e.at,...(e.legacy===true?{legacy:true}:{})}
 if(e.truncated===true)event.truncated=true
 for(const k of NUMS)if(integer(e[k])||(k==='exitCode'&&Number.isSafeInteger(e[k])&&Math.abs(e[k])<=2147483648))event[k]=e[k]
 for(const k of ['modelFrom','modelTo'])if(typeof e[k]==='string'&&MODEL.test(e[k]))event[k]=e[k]
 for(const k of ['status','action','warningCode','hookKind'])if(typeof e[k]==='string'&&/^[a-zA-Z0-9_.-]{1,60}$/.test(e[k]))event[k]=e[k]
 if(['image-view','image-generation'].includes(e.type)&&e.preview&&typeof e.preview.token==='string'&&TOKEN.test(e.preview.token)&&raster.has(e.preview.mime)&&integer(e.preview.width)&&integer(e.preview.height)&&e.preview.width>0&&e.preview.height>0&&e.preview.width<=480&&e.preview.height<=480){event.preview={token:e.preview.token,mime:e.preview.mime,width:e.preview.width,height:e.preview.height}}
 const out={chatId:raw.chatId,turnId:raw.turnId,root:raw.root,event}
 const a=raw.anchor;if(a&&integer(a.messageIndex)&&integer(a.textOffset)&&integer(a.sequence)&&a.messageIndex<=100000&&a.textOffset<=10000000&&a.sequence<=100000){out.anchor={messageIndex:a.messageIndex,textOffset:a.textOffset,sequence:a.sequence};out.anchor.firstAt=integer(a.firstAt)&&a.firstAt<=8.64e15?a.firstAt:e.at}
 const fn=e.filename??e.preview?.filename
 if(['image-view','image-generation'].includes(e.type)&&typeof fn==='string'&&publicMeta.safeImageFilename(fn)===fn)event.filename=fn
 if(e.type==='web')Object.assign(event,publicMeta.webFields({queries:e.queries,sources:e.sources}))
 return out
}
export function mergeLiveWork(items,raw){
 const x=normalizeLiveWork(raw);if(!x)return items
 if(x.event.legacy!==true&&items.some(a=>a.turnId===x.turnId&&a.event.legacy===true))items=items.filter(a=>a.turnId!==x.turnId||a.event.legacy!==true)
 else if(x.event.legacy===true&&items.some(a=>a.turnId===x.turnId&&a.event.legacy!==true))return items
 const key=itemKey(x),old=items.find(a=>itemKey(a)===key)
 if(old&&(old.event.at>x.event.at||(['completed','failed'].includes(old.event.phase)&&!['completed','failed'].includes(x.event.phase))))return items
 const merged=old?{...old,...x,event:{...old.event,...x.event}}:x
 if(old?.anchor)merged.anchor=old.anchor
 if(old&&JSON.stringify(old)===JSON.stringify(merged))return items
 // No preview may be inherited across event phase with a new explicit token; scope stays exact.
 return [...items.filter(a=>itemKey(a)!==key),merged].sort(chronology).slice(-MAX_ITEMS)
}
// Older/other provider events are still real tool observations. Show only
// category/status in the technical panel; never display historical raw args.
const legacyType=value=>{
 const k=typeof value==='string'?value.split('  ',1)[0]:''
 return ({Read:'file',Write:'file',Edit:'file',MultiEdit:'file',Grep:'file',Glob:'file',Bash:'command',Agent:'agent',Task:'agent',WebSearch:'web','Поиск в интернете':'web','Субагент':'agent','Инструмент':'mcp'})[k]||'mcp'
}
function legacyRows(scope,m,index=0,at=0){
 if(!m||m.role!=='assistant')return []
 const turnId=typeof m.turnId==='string'&&ID.test(m.turnId)?m.turnId:'legacy-message:'+index
 const rows=[],pending=new Map();let latest=null
 for(const [i,value] of (Array.isArray(m.tools)?m.tools:[]).slice(0,MAX_ITEMS).entries()){
  if(typeof value!=='string')continue
  const rawId=Array.isArray(m.toolIds)&&typeof m.toolIds[i]==='string'?m.toolIds[i]:null
  if(value.startsWith('Результат  ')){
   const row=rawId?pending.get(rawId):latest
   if(row&&!['completed','failed'].includes(row.event.phase)){
    const status=value.slice('Результат  '.length).trim(),code=/^Код (-?\d{1,8})$/.exec(status)
    row.event={...row.event,phase:status==='Ошибка'||code&&Number(code[1])!==0?'failed':'completed',status:status==='Ошибка'||code&&Number(code[1])!==0?'failed':status==='Выполнено'||code?'completed':'unknown',...(code?{exitCode:Number(code[1])}:{})}
   }
   continue
  }
  const row={...scope,turnId,event:{type:legacyType(value),phase:'started',status:'unknown',itemId:'legacy:'+i,at,legacy:true}}
  rows.push(row);latest=row;if(rawId)pending.set(rawId,row)
 }
 if(Array.isArray(m.plan)&&m.plan.length){const total=Math.min(m.plan.length,40),completedCount=m.plan.slice(0,total).filter(s=>s?.status==='completed').length;rows.push({...scope,turnId,event:{type:'plan',phase:'updated',status:'unknown',itemId:'legacy:plan',at,legacy:true,totalCount:total,completedCount}})}
 return rows
}
export function legacyHistory(scope,messages){
 const list=Array.isArray(messages)?messages:[],start=Math.max(0,list.length-60)
 return list.slice(start).flatMap((m,i)=>legacyRows(scope,m,start+i,Number.isSafeInteger(m?.startedAt)?m.startedAt:0)).slice(-MAX_ITEMS)
}
export function validateLiveRaster(value,expected){
 if(!value||typeof value.dataUrl!=='string'||value.dataUrl.length>MAX_DATA||!raster.has(value.mime)||value.mime!==expected.mime||value.width!==expected.width||value.height!==expected.height)return null
 const prefix='data:'+value.mime+';base64,'
 if(!value.dataUrl.startsWith(prefix)||!/^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value.dataUrl.slice(prefix.length))||value.dataUrl.length===prefix.length)return null
 return value.dataUrl
}
function metrics(e){
 const out=[]
 if(integer(e.durationMs))out.push('Длительность: '+duration(e.durationMs))
 if(e.type==='command'){
  if(Number.isSafeInteger(e.exitCode))out.push('Код завершения: '+e.exitCode)
  if(integer(e.outputBytes))out.push('Объём вывода: '+fmtNum(e.outputBytes)+' Б · содержимое скрыто')
 }
 if(e.type==='file'){
  for(const [k,t] of [['fileCount','Файлов'],['added','Создано'],['removed','Удалено'],['changed','Изменено'],['diffAdded','Добавлено строк'],['diffRemoved','Удалено строк']])if(integer(e[k]))out.push(t+': '+fmtNum(e[k]))
 }
 if(e.type==='plan'&&integer(e.completedCount)&&integer(e.totalCount)&&e.completedCount<=e.totalCount)out.push('Выполнено: '+fmtNum(e.completedCount)+' из '+fmtNum(e.totalCount))
 if(e.type==='mcp'&&integer(e.progressCount))out.push('Событий прогресса: '+fmtNum(e.progressCount))
 if(e.type==='agent'&&integer(e.subagentCount))out.push('Подагентов: '+fmtNum(e.subagentCount))
 if(e.type==='model'&&(e.modelFrom||e.modelTo))out.push([e.modelFrom,e.modelTo].filter(Boolean).join(' → '))
 if(e.type==='context'&&['compact','compaction','compacted'].includes(e.action))out.push('Компактизация контекста')
 if(e.type==='warning'){
  const labels={'rate-limit':'Достигнут лимит запросов. Проверьте время сброса в аккаунте.',quota:'Квота ограничена. Откройте лимиты аккаунта.',approval:'Ожидается подтверждение. Проверьте действие перед ответом.',configWarning:'Проверьте конфигурацию Codex.',deprecationNotice:'Устаревшая возможность Codex.',guardianWarning:'Предупреждение защиты Codex. Проверьте запрошенное действие и права.',security:'Проверьте безопасность действия и права.',blocked:'Действие заблокировано. Проверьте ограничения профиля.'}
  out.push(Object.hasOwn(labels,e.warningCode)?labels[e.warningCode]:'Уведомления провайдера · '+(e.count||1))
 }
 if(e.type==='web'&&['openPage','findInPage','search'].includes(e.action))out.push(({openPage:'Открытие страницы',findInPage:'Поиск на странице',search:'Поиск'})[e.action])
 if(e.truncated)out.push('Часть метаданных ограничена')
 if(e.preview)out.push(e.preview.width+' × '+e.preview.height)
 return out
}
export function mountLiveWork({host,call,context,ready=()=>true,allowed=()=>true,notify=()=>{},onUpdate=()=>{},isTurnActive=()=>false,preserveScroll=(fn)=>fn()}){
 if(!host)return null
 const panel=make('details','lw-panel'),summary=make('summary','lw-summary'),title=make('strong','','Живая работа агента'),badge=make('span','lw-badge'),body=make('div','lw-body'),desc=make('p','lw-note','Подтверждённые события · команды, файлы и инструменты. Не раскрывает внутренние рассуждения, команды целиком и содержимое журналов.')
 summary.append(make('i','lw-indicator'),title,badge);body.append(desc);panel.append(summary,body);host.replaceChildren(panel);host.hidden=true
 const modal=make('dialog','lw-image-dialog'),head=make('header','lw-image-head'),modalTitle=make('strong','','Просмотр изображения'),close=btn('Закрыть',()=>modal.close()),large=make('img','lw-image');large.alt='Подтверждённое изображение из текущей задачи';modal.setAttribute('aria-label','Просмотр изображения');head.append(modalTitle,close);modal.append(head,large);document.body.append(modal);imageInspector(modal,large)
 modal.addEventListener('close',()=>large.removeAttribute('src'))
 let current=null,currentKey='',profileKey='',epoch=0,items=[],stores=new Map(),imageCache=new Map(),inflight=new Map(),expandedCommands=new Set(),detailTurn=null,renderedOpen=false
 const liveScope=()=>allowed()&&current&&scopeKey(context())===currentKey
 function clearImages(){++epoch;imageCache.clear();inflight.clear();large.removeAttribute('src');body.replaceChildren(desc);if(modal.open)modal.close()}
 function store(key,rows){stores.delete(key);stores.set(key,rows);while(stores.size>MAX_CHATS)stores.delete(stores.keys().next().value)}
 function select(scope,history=[],messages=[]){
  const key=scopeKey(scope)
  if(profileKey!==(scope?.profileId||'')){stores.clear();profileKey=scope?.profileId||''}
  if(!scope?.chatId||!scope.root||!allowed()){if(current)clearImages();current=null;currentKey='';items=[];host.hidden=true;return}
  const changed=key!==currentKey
  if(changed){clearImages();currentKey=key;current={...scope};expandedCommands.clear();detailTurn=null;panel.open=false;renderedOpen=false}
  let next=stores.get(key)||[]
  for(const raw of Array.isArray(history)?history.slice(-MAX_ITEMS):[]){if(matches(raw,scope))next=mergeLiveWork(next,raw)}
  for(const raw of legacyHistory(scope,messages))next=mergeLiveWork(next,raw)
  if(changed||next!==items){items=next;store(key,next);render(!changed)}
 }
 function event(raw,profileId){
  const x=normalizeLiveWork(raw);if(!x||!allowed())return false
  const scope={profileId,root:x.root,chatId:x.chatId},key=scopeKey(scope)
  const next=mergeLiveWork(stores.get(key)||[],x)
  store(key,next)
  if(key===currentKey&&liveScope()&&items!==next){items=next;render();onUpdate()}
  return true
 }
 async function image(row,open=false){
  const p=row.event.preview
  if(!p||!liveScope()||!matches(row,current))return
  const stamp=epoch,key=row.turnId+'\u0000'+p.token
  if(imageCache.has(key)&&imageCache.get(key)!==null){const value=imageCache.get(key);if(open&&liveScope()){large.src=value;modalTitle.textContent='Изображение · '+p.width+' × '+p.height;if(!modal.open)modal.showModal()}return value}
  if(open&&imageCache.get(key)===null)imageCache.delete(key)
  if(!inflight.has(key)){
   if(inflight.size>=MAX_IMAGES)return
   const task=(async()=>{try{
    if(!await ready()||stamp!==epoch||!liveScope())return null
    const v=await call('live-work:preview',{chatId:row.chatId,turnId:row.turnId,token:p.token})
    if(stamp!==epoch||!liveScope())return null
    return validateLiveRaster(v,p)
   }catch{return null}})()
   inflight.set(key,task)
  }
  const task=inflight.get(key),src=await task
  if(stamp!==epoch||!liveScope())return
  inflight.delete(key);imageCache.set(key,src)
  while(imageCache.size>MAX_IMAGES){imageCache.delete(imageCache.keys().next().value)}
  if(open){if(!src){notify('Изображение недоступно в текущем чате.');return}large.src=src;modalTitle.textContent='Изображение · '+p.width+' × '+p.height;if(!modal.open)modal.showModal()}
  return src
 }
 function imageCard(row,permitThumbnail){
  const holder=make('div','lw-preview'),p=row.event.preview
  if(!p){holder.append(make('small','lw-note',row.event.type==='image-view'?'Изображение просмотрено. Безопасное превью недоступно.':'Без подтверждённого изображения.'));return holder}
  const key=row.turnId+'\u0000'+p.token,preview=btn('Открыть изображение',()=>image(row,true),'lw-preview-button')
  const src=imageCache.get(key)
  if(src){const img=make('img','lw-thumb');img.alt='Миниатюра изображения из текущей задачи';img.src=src;preview.prepend(img)}
  else if(permitThumbnail&&!imageCache.has(key)){
   const stamp=epoch;void image(row).then(value=>{if(value===null&&stamp===epoch&&liveScope()&&preview.isConnected){holder.append(make('small','lw-note','Превью недоступно после перезапуска или истечения срока хранения.'));return}if(value&&stamp===epoch&&liveScope()&&preview.isConnected){const img=make('img','lw-thumb');img.alt='Миниатюра изображения из текущей задачи';img.src=value;preview.prepend(img)}})
  }
  holder.append(preview);if(imageCache.has(key)&&!src)holder.append(make('small','lw-note','Миниатюра недоступна.'))
  return holder
 }
 function webCard(row){
  const e=row.event,holder=make('div','lw-web')
  if(e.queries?.length)for(const q of e.queries)holder.append(make('p','lw-query',q))
  else if(e.action==='search')holder.append(make('small','lw-note','Текст запроса не подтверждён для безопасного показа.'))
  if(e.sources?.length){const list=make('ul','lw-sources')
   for(const source of e.sources){const url=publicMeta.publicUrl(source.url);if(!url)continue
    const name=source.title||new URL(url).hostname,link=btn(name+' ↗',async()=>{
     if(!liveScope()||!matches(row,current)||publicMeta.publicUrl(url)!==url)return
     try{await navigator.clipboard.writeText(url);if(liveScope())notify('Ссылка на источник скопирована.')}catch{if(liveScope())notify('Не удалось скопировать ссылку.')}
    },'lw-source');link.title=url;link.setAttribute('aria-label','Скопировать ссылку: '+name);const li=make('li');li.append(link);list.append(li)
   }if(list.childElementCount)holder.append(list)
  }else if(e.phase==='completed')holder.append(make('small','lw-note','Провайдер не передал безопасные ссылки.'))
  return holder
 }
 function inlineRows(turnId,messageIndex){
  if(!liveScope()||typeof turnId!=='string')return []
  return items.filter(row=>publicMeta.inlineVisible(row.event)&&row.turnId===turnId&&row.anchor&&(messageIndex==null||row.anchor.messageIndex===messageIndex)).sort((a,b)=>a.anchor.textOffset-b.anchor.textOffset||a.anchor.sequence-b.anchor.sequence)
 }
 function inlineCard(row){
  if(!liveScope()||!matches(row,current)||!publicMeta.inlineVisible(row.event))return null
  const e=row.event,running=isTurnActive(row.turnId)&&publicMeta.activeEvent(e)
  const c=make('article','lw-card lw-inline-card');c.dataset.type=e.type;c.dataset.phase=e.phase;c.dataset.live=String(running)
  const top=make('div','lw-card-head'),dot=make('span','lw-dot');dot.setAttribute('aria-hidden','true')
  top.append(dot,make('strong','',TYPES[e.type]),make('span','lw-phase',!running&&['started','updated'].includes(e.phase)?'Последнее: '+phaseLabel(e):phaseLabel(e)),make('time','',fmtTime(row.anchor?.firstAt??e.at)));c.append(top)
  if(e.filename)c.append(make('p','lw-inline-name',e.filename))
  const details=metrics(e);if(details.length)c.append(make('p','lw-metrics',details.join(' · ')))
  if(e.type==='image-view')c.append(imageCard(row,true))
  if(e.type==='web')c.append(webCard(row))
  return c
 }
 function summaryState(turnId){
  const rows=items.filter(x=>turnId==null||x.turnId===turnId),byUpdate=[...rows].sort((a,b)=>a.event.at-b.event.at)
  const running=byUpdate.filter(x=>isTurnActive(x.turnId)&&publicMeta.activeEvent(x.event))
  const safe=x=>x?{type:x.event.type,phase:x.event.phase,...(x.event.action?{action:x.event.action}:{}),...(x.event.status?{status:x.event.status}:{}),...(x.event.warningCode?{warningCode:x.event.warningCode}:{})}:null
  const current=safe(running.at(-1)),last=safe(byUpdate.findLast(x=>x.event.type!=='warning'||publicMeta.inlineVisible(x.event)))
  return {events:rows.length,retained:true,active:running.length,current,last,label:current?operationLabel(current):last?operationLabel(last,{last:true}):''}
 }
 function renderBody(){
  const scroll=body.scrollTop;body.replaceChildren(desc);renderedOpen=panel.open
  if(!panel.open)return
  if(detailTurn){
   const line=make('div','lw-filter');line.append(make('small','lw-note','Показана выбранная задача'),btn('Все сеансы',()=>{detailTurn=null;render()}));body.append(line)
  }
  const turns=new Map()
  for(const row of items.filter(x=>!detailTurn||x.turnId===detailTurn)){const list=turns.get(row.turnId)||[];list.push(row);turns.set(row.turnId,list)}
  let thumbs=0
  for(const rows of [...turns.values()].slice(-MAX_TURNS)){
   const group=make('section','lw-turn'),h=make('header','lw-turn-head');h.append(make('strong','','Сеанс работы'),make('time','',fmtTime(firstAt(rows[0]))),make('small','',rows.length+' событий'));group.append(h)
   for(const row of rows){
    const e=row.event,running=isTurnActive(row.turnId)&&publicMeta.activeEvent(e),c=make('article','lw-card');c.dataset.type=e.type;c.dataset.phase=e.phase;c.dataset.live=String(running)
    const top=make('div','lw-card-head'),dot=make('span','lw-dot');dot.setAttribute('aria-hidden','true')
    top.append(dot,make('strong','',TYPES[e.type]),make('span','lw-phase',!running&&['started','updated'].includes(e.phase)?'Последнее: '+phaseLabel(e):phaseLabel(e)),make('time','',fmtTime(e.at)));c.append(top)
    const details=metrics(e)
    if(e.type==='command'&&details.length){const d=make('details','lw-command-details'),key=itemKey(row);d.open=expandedCommands.has(key);d.ontoggle=()=>{if(d.isConnected){if(d.open)expandedCommands.add(key);else expandedCommands.delete(key)}};d.append(make('summary','',integer(e.durationMs)?'Длительность '+duration(e.durationMs)+' · подробности':'Безопасная сводка'));const ul=make('ul');for(const line of details)ul.append(make('li','',line));d.append(ul);c.append(d)}
    else if(details.length)c.append(make('p','lw-metrics',details.join(' · ')))
    if(e.type==='file')c.append(make('small','lw-note','Подробные правки доступны в обычном просмотре результатов, если агент их сохранил.'))
    if(e.type==='image-view'||e.type==='image-generation')c.append(imageCard(row,thumbs++<MAX_IMAGES))
    if(e.type==='web')c.append(webCard(row))
    group.append(c)
   }
   body.append(group)
  }
  body.scrollTop=scroll
 }
 function render(preserve=true){
  const paint=()=>{
   host.hidden=!items.length||!liveScope();if(host.hidden)return
   const info=summaryState()
   badge.textContent=fmtNum(info.events)+' '+({one:'событие',few:'события'}[new Intl.PluralRules('ru').select(info.events)]||'событий')+(info.active?' · '+info.active+' в работе':'')
   panel.dataset.active=String(info.active>0)
   const valid=new Set(items.map(itemKey));for(const key of expandedCommands)if(!valid.has(key))expandedCommands.delete(key)
   renderBody()
  }
  if(preserve)preserveScroll(paint);else paint()
 }
 function toggle(open,turn=null,user=false){
  if(!liveScope()||!items.length)return false
  if(turn!=null&&!items.some(x=>x.turnId===turn))return false
  preserveScroll(()=>{detailTurn=turn;panel.open=open;renderBody()},summary,{unpin:user})
  return true
 }
 summary.addEventListener('click',e=>{e.preventDefault();toggle(!panel.open,null,true)})
 panel.addEventListener('toggle',()=>{if(renderedOpen!==panel.open)preserveScroll(renderBody,summary,{unpin:true})})
 function openDetails(turnId){return toggle(true,turnId??null,true)}

 return {select,event,legacy(scope,message){if(!scope?.chatId||!scope.root||!allowed())return false;const key=scopeKey(scope);let next=stores.get(key)||[];for(const raw of legacyRows(scope,message,0,Date.now()))next=mergeLiveWork(next,raw);store(key,next);if(key===currentKey&&liveScope()&&items!==next){items=next;render();onUpdate()}return true},inlineRows,inlineCard,summary:summaryState,openDetails,clear(){current=null;currentKey='';profileKey='';items=[];stores.clear();expandedCommands.clear();detailTurn=null;panel.open=false;renderedOpen=false;clearImages();host.hidden=true;body.replaceChildren(desc)},render,host}
}
