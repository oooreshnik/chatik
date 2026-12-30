const {spawn}=require('child_process')
const path=require('path'),fs=require('fs')
const {createInterface}=require('readline')
const uuid=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const redact=s=>String(s||'').replace(/https?:\/\/[^\s/@:]+(?::[^\s/@]*)?@/gi,'https://***@').slice(0,2500)
function envFor(url){
 const env={...process.env}
 for(const key of Object.keys(env))if(/^(http_proxy|https_proxy|all_proxy|no_proxy|OPENAI_API_KEY|CODEX_API_KEY|ANTHROPIC_API_KEY|CLAUDECODE|ELECTRON_RUN_AS_NODE|NEST_ADMIN_KEY|NEST_ENCRYPTION_KEY|BOT_TOKEN|PAYMENT_WEBHOOK_SECRET)$/i.test(key))delete env[key]
 return {...env,HTTP_PROXY:url,HTTPS_PROXY:url,ALL_PROXY:url,NO_PROXY:'localhost,127.0.0.1,::1'}
}
function executable(){
 const name=process.platform==='win32'?'claude.exe':'claude'
 for(const dir of (process.env.PATH||'').split(path.delimiter)){
   if(!path.isAbsolute(dir))continue
   const f=path.join(dir,name)
   if(fs.existsSync(f))return f
 }
 throw Error('Установите официальный Claude Code CLI и перезапустите NestDesk.')
}
function start({cwd,env,model,prompt,session,emit,usageOnly=false,proposal=false,launch=spawn,bin=executable()}){
 if(!['auto','sonnet','haiku','opus'].includes(model)||typeof prompt!=='string'||!prompt.trim())throw Error('Проверьте модель и запрос')
 const args=['-p','--verbose','--input-format','stream-json','--output-format','stream-json','--include-partial-messages','--permission-mode','manual','--permission-prompt-tool','stdio']
 args.push('--disallowedTools','Agent,Task')
 if(model!=='auto')args.push('--model',model)
 if(proposal)args.push('--disable-slash-commands','--setting-sources','')
 if(usageOnly)args.push('--strict-mcp-config','--no-session-persistence','--tools','','--permission-prompts','none')
 else if(session&&uuid.test(session))args.push('--resume',session)
 const child=launch(bin,args,{cwd,env,windowsHide:true,shell:false})
 require('./resources').track(child,'Claude')
 let contextTokens,error='',result=false,stopped=false,partial=false,text='',answer='',timer,truncated=false,tools=0
 const emitText=value=>{
  if(typeof value!=='string'||!value)return
  const remaining=1000000-text.length
  if(remaining>0){const chunk=value.slice(0,remaining);text+=chunk;emit({kind:'text',value:chunk})}
  if(value.length>remaining&&!truncated){truncated=true;emit({kind:'text',value:'\n\n[Ответ превышает лимит отображения NestDesk]'})}
 }
 const requests=new Map()
 function send(data){if(child.stdin.writable)child.stdin.write(JSON.stringify(data)+'\n')}
 child.stdin.on('error',()=>{})
 child.stderr.setEncoding('utf8').on('data',s=>error=(error+s).slice(-3000))
 function respond(id,decision){
   const input=requests.get(id)
   if(!input)return
   requests.delete(id)
   const response=decision===true&&!usageOnly?{behavior:'allow',updatedInput:input}:{behavior:'deny',message:'Пользователь отклонил операцию'}
   send({type:'control_response',response:{subtype:'success',request_id:id,response}})
 }
 let rateEvidence=null,assistantError=null,limitFailure=null
 function line(str){
  let m
  try{m=JSON.parse(str)}catch{return}
  if(!m||typeof m!=='object')return
  if(m.type==='system'&&m.subtype==='init'&&!usageOnly&&uuid.test(m.session_id))emit({kind:'session',value:m.session_id})
  if(m.type==='result'&&m.usage){
   const {input_tokens:i,output_tokens:o,cache_creation_input_tokens:w=0,cache_read_input_tokens:r=0}=m.usage
   if([i,o,w,r].every(x=>Number.isSafeInteger(x)&&x>=0))emit({kind:'tokens',input:i+w+r,output:o,cached:r})
  }
  if(m.parent_tool_use_id&&['assistant','stream_event','user'].includes(m.type))return
  if(m.type==='user'&&Array.isArray(m.message?.content)){
   for(const b of m.message.content)if(b?.type==='tool_result'&&tools++<512)emit({kind:'tool',toolId:b.tool_use_id,value:'Результат  '+(b.is_error?'Ошибка':'Выполнено')})
  }
  if(m.type==='result'&&m.modelUsage){
   const u=Object.values(m.modelUsage)[0]
   if(u?.contextWindow>0&&Number.isFinite(contextTokens))emit({kind:'context',tokens:contextTokens,max:u.contextWindow})
  }
  if(m.usage_report&&typeof m.usage_report==='object')emit({kind:'usage',report:m.usage_report})
  else if(m.type==='usage_report'&&m.rate_limits)emit({kind:'usage',report:m})
  if(m.type==='rate_limit_event'&&m.rate_limit_info){rateEvidence=require('./provider-quota').claudeRate(m.rate_limit_info);emit({kind:'rate',info:m.rate_limit_info})}
  if(m.type==='control_request'){
    const r=m.request||{}
    if(typeof m.request_id!=='string'||!m.request_id||m.request_id.length>200)return
    if(r.subtype!=='can_use_tool'||typeof r.tool_name!=='string')return send({type:'control_response',response:{subtype:'error',request_id:m.request_id,error:'Unsupported request'}})
    requests.set(m.request_id,r.input&&typeof r.input==='object'?r.input:{})
    if(usageOnly)return respond(m.request_id,false)
    emit({kind:'ask',id:m.request_id,name:r.tool_name,input:r.input})
  }else if(m.type==='control_cancel_request'){
    requests.delete(m.request_id);emit({kind:'cancel',id:m.request_id})
  }else if(m.type==='stream_event'){
    const ev=m.event
    if(ev?.type==='message_start')partial=false
    if(ev?.delta?.type==='text_delta'){
      partial=true;emitText(ev.delta.text)
    }
  }else if(m.type==='assistant'){
    assistantError=m.error?m:null
    const u=m.message?.usage
    if(u&&Number.isFinite(u.input_tokens))contextTokens=u.input_tokens+(u.cache_read_input_tokens||0)+(u.cache_creation_input_tokens||0)
    for(const b of Array.isArray(m.message?.content)?m.message.content:[]){
      if(!b||typeof b!=='object')continue
      if(b.type==='text'&&!partial)emitText(b.text)
      if(b.type==='tool_use'&&b.name==='TodoWrite'&&Array.isArray(b.input?.todos)){
       emit({kind:'plan',steps:b.input.todos.slice(0,40).map(x=>({step:redact(x?.content),status:x?.status==='in_progress'?'inProgress':x?.status}))})
      }
      if(b.type==='tool_use'&&tools++<512)emit({kind:'tool',toolId:b.id,value:redact(String(b.name||'Инструмент')+'  '+String(b.input?.file_path||b.input?.command||b.input?.pattern||b.input?.description||'').slice(0,180))})
    }
    partial=false
  }else if(m.type==='result'){
    result=true
    limitFailure=require('./provider-quota').classifyClaudeFailure(m,{rate:rateEvidence,assistantError})
    if(m.is_error||m.subtype!=='success')answer=m.result||(Array.isArray(m.errors)?m.errors.join('\n'):'')||'Claude не завершил запрос'
    else {
      if(!usageOnly&&uuid.test(m.session_id))emit({kind:'session',value:m.session_id})
      if(!text&&m.result)emitText(m.result)
    }
    child.stdin.end()
    timer=setTimeout(()=>child.kill(),3500)
  }
 }
 createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line)
 const done=new Promise(resolve=>{
  child.on('error',e=>{error=e.message})
  child.on('close',code=>{
   clearTimeout(timer)
   const err=stopped?'Остановлено':result?answer:error||'Процесс завершился без ответа. Код '+code
   requests.clear()
   if(limitFailure&&!stopped&&!usageOnly&&err)emit({kind:'provider-limit',limitStop:limitFailure})
   resolve(redact(err))
  })
 })
 send({type:'user',message:{role:'user',content:prompt},parent_tool_use_id:null,session_id:usageOnly?'':session||''})
 return {done,respond,stop(){stopped=true;child.kill()}}
}
module.exports={start,envFor,executable}
