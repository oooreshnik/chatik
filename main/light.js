'use strict'
const crypto=require('node:crypto')
const path=require('node:path')
const fs=require('node:fs')
const context=require('./light-context'),stream=require('./light-stream'),artifacts=require('./light-artifacts')
const labels={flash:'Чатик Искра',pro:'Чатик Про',helium:'Чатик Гелий'}
const allowed=new Set(['chat:create','state','studio','preferences','project','due','index','references','tree','previewImage','read','write','taskMeta','remove','clearContext','stop','skills:state','skills:detail','light:chat','light:usage','light:save','light:page','light:undo','light:artifact-preview','light:artifact-apply','active-projects:list','active-projects:open'])
function permit(op){
 if(!allowed.has(op)&&!['projects:list','projects:edit','projects:bind','projects:status','projects:moveChat','memory:list','memory:add','memory:edit','memory:remove','memory:toggle'].includes(op))throw Error('Эта функция недоступна на тарифе Light')
}
function normalizeUsage(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return undefined
 const out={}
 if(typeof raw.enabled==='boolean')out.enabled=raw.enabled
 for(const k of ['daily','monthly','today','period'])if(Number.isFinite(raw[k])&&raw[k]>=0)out[k]=raw[k]
 if(Number.isSafeInteger(raw.reset)&&raw.reset>0&&raw.reset<100000000000)out.reset=raw.reset
 const costs={}
 if(raw.cost&&typeof raw.cost==='object')for(const id of Object.keys(labels))if(Number.isFinite(raw.cost[id])&&raw.cost[id]>=0)costs[id]=raw.cost[id]
 out.cost=costs
 const explicit=Array.isArray(raw.models)?raw.models:null
 if(explicit||Object.keys(costs).length)out.models=Object.keys(labels).filter(id=>explicit?explicit.some(x=>x===id||x?.id===id):Object.hasOwn(costs,id)).map(id=>({id,label:labels[id],cost:Object.hasOwn(costs,id)?costs[id]:null}))
 if(stream.protocol(raw.capabilities)||raw.capabilities?.history?.protocol==='history-v1'||raw.capabilities?.artifacts==='manifest-v1')out.capabilities={...(stream.protocol(raw.capabilities)?{stream:'ndjson-v1'}:{}),...(raw.capabilities?.history?.protocol==='history-v1'?{history:{protocol:'history-v1',...context.limits(raw.capabilities.history)}}:{}),...(raw.capabilities?.artifacts==='manifest-v1'?{artifacts:'manifest-v1'}:{})}
 return out
}
function modelAllowed(agent,usage){
 if(!Object.hasOwn(labels,agent))return false
 if(usage?.enabled===false)return false
 if(Array.isArray(usage?.models))return usage.models.some(m=>m.id===agent)
 if(usage?.cost&&Object.keys(usage.cost).length)return Object.hasOwn(usage.cost,agent)&&Number.isFinite(usage.cost[agent])&&usage.cost[agent]>=0
 // Historical backend without model metadata retains known IDs, never invents prices.
 return true
}
async function request(session,proxy,base,operation,payload,signal,{onDelta}={}){
 const url=new URL((session.pilot?'/chatik-pilot':'')+'/v1/light/'+operation,base)
 const useStream=operation==='chat'&&(stream.protocol(session.capabilities)||stream.protocol(session.usage?.capabilities))
 const headers={'Content-Type':'application/json','X-Light-Session':session.token,...(useStream?{Accept:'application/x-ndjson, application/json'}:{})}
 const r=await require('./route').via(proxy,url,{method:'POST',headers,body:JSON.stringify(useStream?{...payload,stream:'ndjson-v1'}:payload),signal})
 if(r.ok&&operation==='chat'&&/^application\/(?:x-)?ndjson(?:;|$)/i.test(r.contentType||'')){
  try{const answer=await stream.readNdjson(r.body,{signal,onDelta});answer.usage=normalizeUsage(answer.usage);return answer}
  catch(e){if(e.problem&&e.status)e.limitStop=require('./provider-quota').classifyLightFailure(e.problem,e.status);throw e}
 }
 const raw=await r.text()
 if(Buffer.byteLength(raw,'utf8')>stream.MAX_BYTES)throw Error('Ответ Light превышает допустимый размер.')
 const answer=JSON.parse(raw)
 if(!r.ok){const problem=Error(typeof answer.detail==='string'?answer.detail:'Запрос Light отклонён');if(operation==='chat')problem.limitStop=require('./provider-quota').classifyLightFailure(answer,r.status);throw problem}
 if(operation==='chat'&&typeof answer.text==='string'&&answer.text.length>stream.MAX_TEXT)throw Error('Ответ Light превышает допустимый размер.')
 if(answer.usage)answer.usage=normalizeUsage(answer.usage)
 if(operation==='chat')answer.streamed=false
 return answer
}

function pageTask(prompt){
 const text=prompt.split('\n\nФайлы проекта:')[0].toLowerCase()
 if(/не (?:создавай|сохраняй|записывай|делай)|только код|без (?:создания|записи|сохранения)|как (?:сделать|создать)|объясни|покажи (?:мне )?код|do not (?:save|create)|code only/.test(text))return false
 return /сдела[йть]|создай|создать|сгенерируй|собери|напиши|нарисуй|сверстай|разработай|построй|реализуй|создайте|верни|build|create|make|generate|design|return/.test(text)&&/страниц|сайт|лендинг|лэндинг|html|веб[ -]?(?:прилож|игр)|landing|web[ -]?(?:site|page|app)/.test(text)
}
function documentText(text){
 if(/\[Ответ ограничен по длине\.\]/.test(text))return
 const blocks=[...text.matchAll(/^```([^\n]*)\n([\s\S]*?)^```[ \t]*\r?$/gm)]
 if(blocks.length>1)return
 const html=(blocks[0]?.[2]??text).trim()
 if(!/^(?:<!doctype\s+html[^>]*>\s*)?<html[\s>]/i.test(html)||!/<body[\s>]/i.test(html)||!/<\/html>$/i.test(html))return
 return html
}
function createPage(root,html){
 for(let n=1;n<=999;n++){
  const rel=n===1?'index.html':'index-'+n+'.html'
  try{fs.writeFileSync(path.join(root,rel),html,{flag:'wx',mode:0o600});return rel}
  catch(e){if(e.code!=='EEXIST')throw e}
 }
 throw Error('Нет свободного имени страницы')
}

const extensions={html:'html',htm:'html',javascript:'js',js:'js',typescript:'ts',ts:'ts',tsx:'tsx',jsx:'jsx',css:'css',python:'py',py:'py',json:'json',markdown:'md',md:'md',txt:'txt',svg:'svg',sql:'sql',go:'go',rust:'rs',cpp:'cpp',java:'java'}
const names={html:'index',js:'script',css:'style',py:'main',json:'data',md:'notes',svg:'drawing'}
function extract(text,page){
 if(text.includes('[Ответ ограничен по длине.]'))return []
 const html=documentText(text)
 if(html)return [{name:'index.html',data:html}]
 if(page)return []
 const blocks=[...text.matchAll(/^```([^\n]*)\n([\s\S]*?)^```[ \t]*\r?$/gm)]
 const files=[]
 if(blocks.length>6)return []
 for(const [,header,data] of blocks){
  const [lang,name]=header.trim().split(/\s+/)
  if(!Object.hasOwn(extensions,lang)||!data.trim())return []
  const ext=extensions[lang]
  if(ext==='html'&&!documentText(data))return []
  const valid=name&&/^[a-z][\w-]{0,48}\.[a-z]+$/i.test(name)&&name.endsWith('.'+ext)&&!/^(?:con|nul|prn|aux|com\d|lpt\d|package|tsconfig|settings|setup|sitecustomize|usercustomize)\./i.test(name)
  const rel=valid?name:(names[ext]||'example')+'.'+ext
  if(files.some(x=>x.name.toLowerCase()===rel.toLowerCase()))return []
  files.push({name:rel,data})
 }
 return files
}
function createFiles(root,files){
 if(files.length===1&&files[0].name==='index.html')return [createPage(root,files[0].data)]
 let folder=root
 if(files.length>1)folder=fs.mkdtempSync(path.join(root,'chatik-'))
 const paths=[]
 for(const file of files){
  const {name,ext}=path.parse(file.name)
  for(let n=1;n<=999;n++){
   const full=path.join(folder,name+(n===1?'':'-'+n)+ext)
   try{fs.writeFileSync(full,file.data,{flag:'wx',mode:0o600});paths.push(path.relative(root,full).split(path.sep).join('/'));break}
   catch(e){if(e.code!=='EEXIST'||n===999)throw e}
  }
 }
 return paths
}
function intent(prompt,old){
 const text=prompt.split('\n\nФайлы проекта:')[0].trim().toLowerCase()
 if(/не (?:создавай|сохраняй|записывай|делай|меняй|изменяй)|только код|без (?:создания|записи|сохранения)|как (?:сделать|создать)|объясни|покажи (?:мне )?код|do not (?:save|create)|code only/.test(text))return {}
 const last=old?.messages.slice(old.contextStart||0).findLast(m=>m.artifact)
 const modify=last&&/(добав|замени|исправ|измени|поменяй|переделай|сделай|улучши|убери|доработай|перекрась|remove|update|change|add|fix)/i.test(text)&&!/(новую|новый|другую|с нуля|new )/.test(text)
 const page=pageTask(text)||!!(modify&&last.preview)
 const create=page||modify||/(создай|сделай|собери|напиши|сгенерируй|создать|build|create|make|write|generate)/.test(text)
 return {page,create:!!create,source:modify?last.artifact:null}
}



function recoverPending(db){
 let changed=false
 for(const c of db?.chats||[])for(const m of c.messages||[]){
  if(m.lightArtifactProposal?.status==='applying'){m.lightArtifactProposal.status='application-uncertain';m.lightArtifactProposal.error='Сохранение файлов было прервано. Проверь рабочую папку; автоматически не повторяем.';changed=true}
  if(m.role==='assistant'&&m.provider==='light'&&['pending','streaming'].includes(m.lightStatus)){
   m.lightStatus='interrupted';m.error='Ответ был прерван до подтверждения завершения. Черновик сохранён; автоматически не повторяем.';m.cancelled=false;changed=true
  }
 }
 return changed
}
async function chat({a,db,memoryContext='',root,read,write,reference,save,send,alive,isCurrent=()=>true,onDelta=()=>{},onPending=()=>{},usage,capabilities,turnId}){
 if(typeof a.agent!=='string'||!modelAllowed(a.agent,usage)||a.parallel||typeof a.prompt!=='string'||!a.prompt.trim())throw Error('Проверь запрос и модель Light.')
 const old=db.chats.find(x=>x.id===a.id&&x.root===db.root)
 if(a.id&&!old)throw Error('Чат недоступен.')
 const started=Date.now(),packed=context.packHistory(old,capabilities?.history),messages=packed.messages
 const {page,create,source}=intent(a.prompt,old)
 let content=a.prompt+(memoryContext?'\n\n'+context.redact(memoryContext):'')
 if(source){
  let prior;try{prior=read(root,source.rel)}catch{}
  if((!prior||prior.hash!==source.hash)&&a.files?.includes(source.rel))prior=null
  else if(!prior||prior.hash!==source.hash)throw Error('Ранее созданный файл изменился. Прикрепи актуальный файл или начни новый чат.')
  if(prior)content+='\nПредыдущий созданный файл '+source.rel+' (предложи новую отдельную версию, не перезаписывай исходную):\n'+context.redact(prior.text)
 }
 // Explicit structured artifact protocol only if advertised. Legacy responses
 // remain ordinary answers; complete HTML can be offered as a preview, not saved.
 if(create&&capabilities?.artifacts==='manifest-v1')content+='\nЕсли нужен готовый файл, используй структурированный результат artifacts: массив объектов {name,content}, до 6 безопасных текстовых файлов. Не выполняй и не записывай файлы самостоятельно.'
 else if(create&&!page)content+='\nДля готовых файлов предоставь код в отдельных Markdown-блоках с языком и именем, до 6 файлов. Файлы будут сохранены только по запросу пользователя.'
 if(page)content+='\n\nВерни один законченный HTML-документ от <!doctype html> до </html> в одном блоке html. Только один файл, встроенные стили и графика, без внешних ресурсов и CDN. Страница показывается в безопасном предпросмотре, не запускай её код самостоятельно.'
 for(const file of (a.files||[]).slice(0,8)){
  const rel=reference(root,file)
  if(/(^|\/)(\.|id_rsa|id_ed25519)|\.(pem|key|pfx|p12|env|kdbx)$/i.test(rel))throw Error('Закрытые файлы нельзя прикреплять.')
  content+='\n\nФайл '+rel+'\n'+context.redact(read(root,rel).text)
 }
 if(content.length>33000)throw Error('Общий запрос и вложения не должны превышать 33 000 символов.')
 messages.push({role:'user',content})
 const rid=crypto.randomUUID(),id=old?.id||crypto.randomUUID()
 const reply={role:'assistant',provider:'light',label:labels[a.agent],text:'',lightStatus:'pending',turnId:turnId||rid,requestId:rid,model:a.agent,contextInfo:packed.stats,elapsed:0}
 const item={...(old||{id,root:db.root,title:a.prompt.trim().split('\n')[0].slice(0,65)}),time:started,messages:[...(old?.messages||[]),{role:'user',text:a.prompt,prompt:a.draft||a.prompt,files:a.files},reply]}
 const before=db.chats
 db.chats=[item,...before.filter(x=>x.id!==item.id)]
 try{save()}catch(e){db.chats=before;throw e}
 onPending(item)
 let result={},partial='',error,cancelled=false,limitStop=null,checkpointAt=started,checkpointChars=0
 const acceptDelta=value=>{
  if(!alive()||!isCurrent())throw Error('Контекст изменился.')
  if(typeof value!=='string'||partial.length+value.length>stream.MAX_TEXT)throw Error('Некорректный фрагмент ответа Light.')
  partial+=value;reply.text=partial;reply.lightStatus='streaming';reply.elapsed=Date.now()-started;onDelta(value)
  if(Date.now()-checkpointAt>=1000||partial.length-checkpointChars>=4000){save();checkpointAt=Date.now();checkpointChars=partial.length}
 }
 try{
  result=await send('chat',{model:a.agent,rid,messages},{onDelta:acceptDelta})
  if(!alive()||!isCurrent())throw Error('Ответ Light прерван.')
  if(typeof result.text!=='string'||result.text.length>stream.MAX_TEXT||partial&&result.text!==partial)throw Error('Нет подтверждённого полного ответа Light.')
 }catch(e){
  cancelled=!alive()||!isCurrent()
  if(!cancelled)limitStop=e.limitStop
  if(typeof e.partial==='string'&&e.partial.length>partial.length&&e.partial.length<=stream.MAX_TEXT)partial=e.partial
  error=cancelled?'Ответ остановлен. Фактический расход проверь в разделе лимитов.':String(e.message||'Не удалось получить ответ').slice(0,320)
 }
 // If the account/workspace was replaced, leave its persisted pending checkpoint
 // for recovery on next login; never save into the new account.
 if(!isCurrent())throw Error('Контекст изменился. Черновик сохранён в исходном профиле.')
 reply.text=error?partial:result.text;reply.error=error;reply.cancelled=cancelled;reply.elapsed=Date.now()-started
 reply.lightStatus=cancelled?'cancelled':error?(partial?'partial':'error'):'completed'
 reply.streamed=!!partial
 if(limitStop&&error&&!cancelled)reply.limitStop=limitStop
 if(!error){const p=artifacts.proposal(result,{legacyHtml:page});if(p)reply.lightArtifactProposal=p}
 item.time=Date.now();save()
 return {...item,lightUsage:normalizeUsage(result.usage)}
}

async function saveCode(dialog,win,root,a,alive){
 if(typeof a.text!=='string'||!a.text||a.text.length>200000)throw Error('Некорректный блок кода')
 const ext=({__proto__:null,html:'html',js:'js',javascript:'js',css:'css',python:'py',json:'json',typescript:'ts'})[a.lang]||'txt'
 const r=await dialog.showSaveDialog(win,{title:'Новый файл в папке проекта',defaultPath:path.join(root,'example.'+ext)})
 if(r.canceled||!r.filePath)return
 if(!alive()||fs.realpathSync.native(path.dirname(r.filePath))!==root||path.basename(r.filePath).includes(':'))throw Error('Выбери папку текущего проекта')
 fs.writeFileSync(r.filePath,a.text,{flag:'wx'})
 return path.basename(r.filePath)
}
module.exports={intent,extract,pageTask,documentText,createPage,chat,permit,request,saveCode,recoverPending,normalizeUsage,modelAllowed,artifacts}

