'use strict'
// 0.180.0 app-server typed presentation metadata. Never forward provider raw output,
// command arguments, diffs, MCP content, reasoning content, or arbitrary file paths.
// Verified local image paths are internal events; workspace is the only preview authority.
const {webFields}=require('./live-work-public')
const MAX_ITEMS=240,MAX_UPDATES=360,MAX_ITEM_UPDATES=16,MAX_BYTES=1_000_000,MAX_CHANGES=64,MAX_DIFF=64*1024
const ident=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,120}$/.test(x)?x:null
const validStatus=x=>['inProgress','running','completed','failed','declined','cancelled','interrupted','blocked','stopped','pending','success','succeeded','error','rejected','unavailable','skipped'].includes(x)?x:'unknown'
const failed=x=>['failed','declined','cancelled','interrupted','blocked','stopped','error','rejected','unavailable','skipped'].includes(x)
const duration=x=>Number.isSafeInteger(x)&&x>=0&&x<=86_400_000?x:null
const exitCode=x=>Number.isSafeInteger(x)&&x>=-2147483648&&x<=2147483647?x:null
const int=(x,max=MAX_BYTES)=>Number.isSafeInteger(x)&&x>=0?Math.min(x,max):0
const pathString=x=>typeof x==='string'&&x.length>0&&x.length<=4096&&!/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(x)?x:null
const safeName=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,64}$/.test(x)&&!/^(sk[-_]|AIza|AQ\.|gh[opsu]_)/i.test(x)?x:null
const modelName=x=>typeof x==='string'&&/^(?:gpt|codex|o[0-9]|astra)[A-Za-z0-9._-]{0,62}$/i.test(x)?x:null
const hookKind=x=>typeof x==='string'&&['preModelRequest','postModelRequest','preToolUse','permissionRequest','postToolUse','preCompact','postCompact','sessionStart','sessionEnd','userPromptSubmit','subagentStart','subagentStop','stop','interrupt'].includes(x)?x:null
function diffCounts(value){
 if(typeof value!=='string')return {}
 const truncated=value.length>MAX_DIFF
 let plus=0,minus=0,files=0,inside=false
 const lines=value.slice(0,MAX_DIFF).split('\n'),hasHunk=lines.some(line=>line.startsWith('@@'))
 for(const line of lines){
  if(line.startsWith('diff --git ')){files++;inside=false;continue}
  if(line.startsWith('@@')){inside=true;continue}
  if(hasHunk&&!inside)continue
  if(line[0]==='+'&&(inside||!line.startsWith('+++ ')))plus++
  else if(line[0]==='-'&&(inside||!line.startsWith('--- ')))minus++
 }
 return {diffAdded:plus,diffRemoved:minus,...(files?{fileCount:files}:{}),...(truncated?{truncated:true}:{})}
}
function patchCounts(changes){
 if(!Array.isArray(changes))return {}
 let added=0,removed=0,changed=0,diffAdded=0,diffRemoved=0,truncated=changes.length>MAX_CHANGES
 // Bound both per-file and cumulative diff inspection.
 let remaining=MAX_DIFF
 for(const f of changes.slice(0,MAX_CHANGES)){
  const kind=typeof f?.kind==='string'?f.kind:f?.kind?.type
  if(kind==='add')added++
  else if(kind==='delete')removed++
  else if(kind==='update')changed++
  if(typeof f?.diff==='string'){
   const part=f.diff.slice(0,remaining),d=diffCounts(part);diffAdded+=d.diffAdded||0;diffRemoved+=d.diffRemoved||0
   if(f.diff.length>remaining)truncated=true
   remaining-=part.length
  }
 }
 return {fileCount:int(changes.length,1000000),added,removed,changed,diffAdded,diffRemoved,...(truncated?{truncated:true}:{})}
}
function createCodexLiveEvents({emit,now=Date.now}){
 const seen=new Map(),notices=new Map()
 let updates=0,extra=0
 function publish(id,type,phase,label,fields={},state=null){
  if(!id)return
  let row=state||seen.get(id)
  if(row&&row.type!==type)return
  if(!row){if(seen.size>=MAX_ITEMS)return;row={type,phase:null,updates:0,lastAt:0,last:null};seen.set(id,row)}
  if(row.phase==='completed'||row.phase==='failed')return
  const body={type,phase,itemId:id,label,...fields}
  const fingerprint=JSON.stringify(body)
  if(row.last===fingerprint)return
  if(phase==='updated'){
   if(updates>=MAX_UPDATES||row.updates>=MAX_ITEM_UPDATES||row.phase!==null&&now()-row.lastAt<120)return
   row.updates++;updates++
  }
  row.phase=phase;row.label=label;row.body=body;row.last=fingerprint;row.lastAt=now()
  emit({kind:'live-work',event:{...body,at:row.lastAt}})
 }
 function image(id,type,label,sourcePath,threadId,turnId){
  if(!id||seen.has(id)||seen.size>=MAX_ITEMS)return
  const p=pathString(sourcePath)
  if(!p&&type!=='image-view')return
  seen.set(id,{type,phase:'completed',updates:0,lastAt:now(),last:null})
  emit({kind:'live-work-image',event:{type,phase:'completed',itemId:id,label,at:now()},imagePath:p,providerThreadId:threadId,providerTurnId:turnId})
 }
 function itemEvent(method,item,threadId,turnId){
  if(!item||typeof item!=='object')return
  const id=ident(item.id);if(!id)return
  const completed=method==='item/completed',stat=validStatus(item.status)
  const phase=completed?(failed(stat)?'failed':'completed'):'started'
  const fields={status:stat},d=duration(item.durationMs)
  if(d!==null)fields.durationMs=d
  switch(item.type){
  case 'commandExecution':{
   let row=seen.get(id)
   if(row&&row.type!=='command')return
   if(completed){const x=exitCode(item.exitCode);if(x!==null)fields.exitCode=x
    // Count only, do not persist/output even redacted shell output.
    const n=typeof item.aggregatedOutput==='string'?Buffer.byteLength(item.aggregatedOutput):0
    fields.outputBytes=Math.min(MAX_BYTES,Math.max(row?.outputBytes||0,n));if(n>MAX_BYTES||row?.outputTruncated)fields.truncated=true
   }
   publish(id,'command',phase,'Команда',fields,row);return
  }
  case 'fileChange':publish(id,'file',phase,'Изменения файлов',{...fields,...patchCounts(item.changes)});return
  case 'mcpToolCall':
  case 'dynamicToolCall':{
   const a=safeName(item.server),b=safeName(item.tool)
   const label=item.type==='dynamicToolCall'?'Инструмент приложения':a&&b?'MCP · '+a+' / '+b:'Инструмент MCP'
   if(completed){fields.progressCount=seen.get(id)?.progressCount||0}
   publish(id,'mcp',phase,label,fields);return
  }
  case 'plan':publish(id,'plan',phase,'План',{status:completed?'completed':'inProgress'});return
  case 'contextCompaction':publish(id,'context',phase,'Сжатие контекста',{status:completed?'completed':'inProgress'});return
  case 'webSearch':{
   const action=['search','openPage','findInPage'].includes(item.action?.type)?item.action.type:item.action==null&&typeof item.query==='string'&&item.query.trim()?'search':undefined
   // Pinned app-server schema: query + action query/queries; results are opaque
   // provider metadata, so consume only direct title/url fields, never snippets.
   const links=completed&&phase!=='failed'?[...(Array.isArray(item.results)?item.results.slice(0,16):[]),...(['openPage','findInPage'].includes(action)?[{url:item.action?.url}]:[])]:[]
   const meta=webFields({query:action==='search'?item.query:undefined,queries:action==='search'?[item.action?.query,...(Array.isArray(item.action?.queries)?item.action.queries.slice(0,12):[])]:[],sources:links})
   publish(id,'web',phase,action==='openPage'?'Открытие страницы':action==='findInPage'?'Поиск на странице':'Поиск в интернете',{status:completed?(stat==='unknown'?'completed':stat):'inProgress',...(action?{action}:{}),...meta});return
  }
  case 'collabAgentToolCall':
   publish(id,'agent',phase,'Работа субагентов',{...fields,subagentCount:Array.isArray(item.receiverThreadIds)?int(item.receiverThreadIds.length,1000):0});return
  case 'subAgentActivity':
   publish(id,'agent',phase,'Активность субагента',{status:completed?'completed':'inProgress'});return
  case 'imageView':
   if(completed&&!failed(stat))image(id,'image-view','Просмотр изображения',item.path,threadId,turnId)
   return
  case 'imageGeneration':
   if(!completed)return
   if(['completed','success','succeeded'].includes(stat)&&!item.failure&&pathString(item.savedPath))image(id,'image-generation','Созданное изображение',item.savedPath,threadId,turnId)
   else publish(id,'image-generation',failed(stat)||item.failure?'failed':'completed','Генерация изображения',{status:stat})
   return
  // reasoning, raw response, raw tool result, user messages are deliberately omitted.
  }
 }
 function receive(method,p,threadId,turnId){
  if(!threadId||!turnId||!p||p.threadId!==threadId)return
  if(method==='turn/completed'&&p.turn?.id===turnId){
   const terminal=validStatus(p.turn.status)
   for(const id of ['summary:turn-diff','summary:turn-plan']){
    const row=seen.get(id);if(!row?.body||row.phase==='completed'||row.phase==='failed')continue
    const {type,label,phase,itemId,status,...fields}=row.body
    const state=failed(terminal)?terminal:id==='summary:turn-plan'&&status!=='completed'?'unknown':terminal==='completed'?'completed':'unknown'
    publish(id,type,failed(terminal)?'failed':'completed',label,{...fields,status:state},row)
   }
   return
  }
  // Warning notifications scope to a thread but have no turnId in 0.180.0.
  // This connector owns one active turn/process; still never surface global warnings.
  const threadWarning=['warning','configWarning','guardianWarning','deprecationNotice'].includes(method)&&p.turnId==null
  if(!threadWarning&&p.turnId!==turnId)return
  if(method==='item/started'||method==='item/completed'){itemEvent(method,p.item,threadId,turnId);return}
  if(method==='item/commandExecution/outputDelta'){
   const id=ident(p.itemId),row=id&&seen.get(id)
   if(!row||row.type!=='command'||row.phase==='completed'||row.phase==='failed'||typeof p.delta!=='string')return
   const total=(row.outputBytes||0)+Buffer.byteLength(p.delta);row.outputBytes=Math.min(total,MAX_BYTES);row.outputTruncated=row.outputTruncated||total>MAX_BYTES
   publish(id,'command','updated','Команда',{status:'inProgress',outputBytes:row.outputBytes,...(row.outputTruncated?{truncated:true}:{})},row);return
  }
  if(method==='item/fileChange/patchUpdated'){
   const id=ident(p.itemId),row=id&&seen.get(id);if(row?.type==='file')publish(id,'file','updated','Изменения файлов',{status:'inProgress',...patchCounts(p.changes)},row);return
  }
  if(method==='turn/diff/updated'&&typeof p.diff==='string'){
   publish('summary:turn-diff','file','updated','Сводка изменений',{status:'inProgress',...diffCounts(p.diff)});return
  }
  if(method==='item/mcpToolCall/progress'){
   const id=ident(p.itemId),row=id&&seen.get(id)
   if(!row||row.type!=='mcp'||row.phase==='completed'||row.phase==='failed')return
   row.progressCount=Math.min((row.progressCount||0)+1,1000000)
   publish(id,'mcp','updated',row.label||'Инструмент MCP',{status:'inProgress',progressCount:row.progressCount},row);return
  }
  if(method==='turn/plan/updated'&&Array.isArray(p.plan)){
   const totalCount=Math.min(p.plan.length,1000),completedCount=p.plan.slice(0,totalCount).filter(x=>x?.status==='completed').length
   publish('summary:turn-plan','plan','updated','План',{status:completedCount===totalCount&&totalCount>0?'completed':'inProgress',totalCount,completedCount,...(p.plan.length>1000?{truncated:true}:{})});return
  }
  if(method==='model/rerouted'){
   if(extra>=32)return
   const from=modelName(p.fromModel),to=modelName(p.toModel)
   publish('notice:model-'+(++extra),'model','completed','Модель изменена',{...(from?{modelFrom:from}:{}),...(to?{modelTo:to}:{})});return
  }
  if(threadWarning||method==='warning'||method==='configWarning'||method==='guardianWarning'||method==='deprecationNotice'){
   const code=method==='warning'&&['quota','rate-limit','approval','blocked','security'].includes(p.code)?p.code:method
   const correlation=require('node:crypto').createHash('sha256').update(JSON.stringify([threadId,turnId,code])).digest('hex').slice(0,20)
   const id='notice:'+correlation,count=(notices.get(id)||0)+1
   if(count>1000||!notices.has(id)&&notices.size>=32)return
   notices.set(id,count)
   publish(id,'warning','notice','Codex',{warningCode:code,count});return
  }
  if(method==='hook/started'||method==='hook/completed'){
   const run=p.run,id=ident(run?.id),completed=method==='hook/completed';if(!id)return
   const status=validStatus(run.status),d=duration(run.durationMs),kind=hookKind(run.eventName)
   publish('hook:'+id,'hook',completed?(failed(status)?'failed':'completed'):'started','Хук',{status,...(d===null?{}:{durationMs:d}),...(kind?{hookKind:kind}:{})})
  }
 }
 return {receive}
}
module.exports={createCodexLiveEvents,diffCounts,patchCounts}
