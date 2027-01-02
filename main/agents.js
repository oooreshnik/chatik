const efforts=['none','minimal','low','medium','high','xhigh','max','ultra']
const {spawn}=require('child_process'),fs=require('fs'),path=require('path')
const {createInterface}=require('readline')
const providerQuota=require('./provider-quota')
const {createCodexLiveEvents}=require('./codex-live-events')
// One local app-server per turn. Persist the provider's thread ID for resumption.
function mcpArgs(config,name='chatik_github'){
 if(!['chatik_github','chatik_subagents'].includes(name))throw Error('Invalid MCP scope')
 return Object.entries(config||{}).flatMap(([key,value])=>['-c','mcp_servers.'+name+'.'+key+'='+JSON.stringify(value)])
}
// Codex creates config.toml for project trust as well. Its existence says
// nothing about the Windows sandbox. Never rewrite the user's TOML.
function windowsDefaults(home){
 if(!home)return []
 let config=''
 try{config=fs.readFileSync(path.join(home,'config.toml'),'utf8')}
 catch(e){if(e.code!=='ENOENT')throw Error('Не удалось прочитать настройки Codex. Проверь доступ к config.toml.')}
 // Leave explicit policy, sandbox backend and ambiguous TOML to the CLI.
 const custom=/^\s*(?:\[\s*)?["']?(?:windows|sandbox_mode|permissions|default_permissions|prefer_mxc|(?:features["']?\s*\.\s*["']?)?(?:prefer_mxc|(?:experimental_|elevated_)?windows_sandbox))["']?\s*(?:[.=\]])/im
 if(custom.test(config)||/^\s*["']?features["']?\s*=|\\[uU][0-9a-f]{4}/im.test(config))return []
 return ['-c','features.prefer_mxc=true','-c','windows.sandbox="unelevated"']
}
function confirmThread(result,options,session){
 if(!result?.thread?.id||(session&&result.thread.id!==session))
  throw Error('Codex не подтвердил нужную сессию. Запрос не отправлен.')
 if(typeof result.cwd!=='string'||!path.isAbsolute(result.cwd)||path.relative(options.cwd,result.cwd)!=='')
  throw Error('Codex открыл другую папку. Проверь выбранный проект. Запрос не отправлен.')
 const write=options.sandbox==='workspace-write'
 if(result.sandbox?.type!==(write?'workspaceWrite':'readOnly')){
  if(write&&result.sandbox?.type==='readOnly')throw Error('Codex разрешил только чтение. Проверь настройки песочницы Windows в профиле Чатика. Запрос не отправлен.')
  throw Error('Режим доступа Codex отличается от выбранного. Запрос не отправлен.')
 }
 if(result.approvalPolicy!==options.approvalPolicy)
  throw Error('Codex не подтвердил правила согласования действий. Запрос не отправлен.')
}
function serverArgs(env,githubMcp,subagentMcp){
 const args=['-c','cli_auth_credentials_store="file"','app-server','--listen','stdio://','-c','features.multi_agent=false','-c','features.multi_agent_v2=false']
 args.push(...mcpArgs(githubMcp),...mcpArgs(subagentMcp,'chatik_subagents'))
 if(process.platform==='win32')args.push(...windowsDefaults(env.CODEX_HOME))
 return args
}
function codex({cwd,env,prompt,emit,launch=spawn,bin,session,writable=false,images=[],effort,codexModel,githubMcp,subagentMcp,ephemeral=false,executionGate29}){
 if(!bin)throw Error('Сначала проверьте Codex CLI в настройках этого профиля.')
 // Only the main owner may supply a branded, single-use gate. Claim
 // before spawning so a replay/invalid token cannot start even a child.
 const pipeSession=Object.freeze({})
 let executionGate=null
 if(executionGate29!==undefined){
  const proof=require('./owner-execution-proof-29')
  const turnBinding=proof.executionTurnBinding29({cwd,env,bin,prompt,session,writable,images,effort,codexModel,githubMcp,subagentMcp,ephemeral})
  executionGate=proof.claimExecutionGate29(executionGate29,{session:pipeSession,turnBinding,request:(pipe,method,params,signal)=>{
   if(pipe!==pipeSession||signal.aborted||ended)throw Error('Codex owner execution proof unavailable')
   return rpc(method,params)
  }})
 }
 const args=serverArgs(env,githubMcp,subagentMcp)
 const child=launch(bin,args,{cwd,env,windowsHide:true,shell:false})
 require('./resources').track(child,'Codex')
 const pending=new Map(),asks=new Map(),streamed=new Set(),details=new Map()
 const turnUsage=require('./turn-usage').createTurnUsage(),diagnostics=require('./turn-usage')
 let stopping=false,stopTimer,killTimer,closeWarningTimer,closed=false,resolveClosed
 let sequence=0,threadId,turnId,ended=false,resolveDone,length=0,toolCount=0,previousId
 const done=new Promise(r=>resolveDone=r)
 // A provider terminal receipt or local stop timeout is not native process exit.
 // Workspace admission must await settled, not done, before releasing the root.
 const processClosed=new Promise(r=>resolveClosed=r)
 const settled=Promise.all([done,processClosed]).then(([error])=>error)
 const liveEvents=createCodexLiveEvents({emit})
 const safe=x=>String(x||'').replace(/https?:\/\/[^\s/@:]+:[^\s/@]*@/gi,'https://***@').slice(0,600)
 const send=msg=>{if(child.stdin.writable)child.stdin.write(JSON.stringify(msg)+'\n')}
 const questions=require('./codex-questions').requests({send,emit,current:p=>!!threadId&&!!turnId&&!ended&&!stopping&&child.stdin.writable&&p.threadId===threadId&&p.turnId===turnId})
 function rpc(method,params){
  return new Promise((resolve,reject)=>{
   if(ended||!child.stdin.writable)return reject(Error('Сеанс Codex закрыт'))
   const id=++sequence
   const at=Date.now(),report=(status)=>{const d=diagnostics.diagnostic({stage:method,status,at:Date.now(),durationMs:Math.max(0,Date.now()-at)});if(d)try{emit({kind:'provider-timing',...d})}catch{}}
   report('waiting')
   const timeout=setTimeout(()=>{pending.delete(id);report('timeout');reject(Error('Codex не ответил на '+method))},45000)
   pending.set(id,{resolve,reject,timeout,method,report})
   send({id,method,params})
  })
 }
 function finish(error=''){
  if(ended)return
  ended=true;clearTimeout(stopTimer)
  executionGate?.invalidate()
  for(const p of pending.values()){clearTimeout(p.timeout);p.reject(Error('Запрос завершён'))}
  pending.clear()
  for(const id of asks.keys())emit({kind:'cancel',id})
  asks.clear();questions.clear()
  if(!closed){
   try{child.stdin.end()}catch{}
   if(!closed){
    killTimer=setTimeout(()=>{if(!closed)try{child.kill()}catch{}},1600)
    killTimer.unref()
    closeWarningTimer=setTimeout(()=>{if(!closed)try{emit({kind:'warning',message:'Codex process exit is unconfirmed. The workspace remains locked until the process closes.'})}catch{}},6000)
    closeWarningTimer.unref()
   }
  }
  resolveDone(error)
 }
 function text(id,value){
  if(typeof value!=='string'||!value||length>=1000000)return
  value=((length&&id!==previousId?'\n\n':'')+value).slice(0,1000000-length)
  previousId=id;length+=value.length
  emit({kind:'text',value})
 }
 function tool(name,value,toolId){if(toolCount++<512)emit({kind:'tool',toolId,value:name+'  '+safe(value)})}
 function respond(id,allow){
  if(!asks.has(id))return
  const raw=asks.get(id);asks.delete(id)
  send({id:raw,result:{decision:!stopping&&writable&&allow===true?'accept':'decline'}})
 }
 let quotaSnapshot=null,terminalQuota=null
 function event(m){
  if(!m||ended)return
  if(!m.method){
   const req=pending.get(m.id)
   if(!req)return
   clearTimeout(req.timeout);pending.delete(m.id);req.report(m.error?'failed':'completed')
   if(m.error){if(req.method==='turn/start'){const q=providerQuota.classifyCodexFailure(m.error,{snapshot:quotaSnapshot});if(q)emit({kind:'provider-limit',limitStop:q})}req.reject(Error('Codex · '+req.method+' · '+safe(m.error.message)))}
   else req.resolve(m.result)
   return
  }
  const p=m.params||{},item=p.item||{},method=m.method
  // Identity changes or unexpected pre-turn server requests revoke the
  // owner gate. A consumed gate never interrupts an already started turn.
  if(executionGate&&(['account/updated','account/login/completed'].includes(method)||m.id!=null||method==='account/rateLimits/updated'&&providerQuota.codexSnapshot(p)?.blocked===true)&&executionGate.invalidate()){
   finish('Codex owner execution proof changed; no prompt sent');return
  }
  if(stopping&&m.id!=null){
   send({id:m.id,error:{code:-32000,message:'Turn stopping'}});return
  }
  if(stopping&&!['turn/completed','serverRequest/resolved','item/completed'].includes(method))return
  if(m.id!=null){
   if(method==='item/tool/requestUserInput'){questions.receive(m.id,p);return}
   const cmd=method==='item/commandExecution/requestApproval',file=method==='item/fileChange/requestApproval'
   if(!cmd&&!file){send({id:m.id,error:{code:-32601,message:'Unsupported request'}});return}
   if(!writable||!threadId||p.threadId!==threadId||!turnId||p.turnId!==turnId){send({id:m.id,result:{decision:'decline'}});return}
   const id='codex-'+m.id
   asks.set(id,m.id)
   emit({kind:'ask',id,name:cmd?'Codex · Выполнение команды':'Codex · Разрешение на запись',input:{
    command:p.command||details.get(p.itemId)?.command,cwd:p.cwd||cwd,reason:p.reason,
    grantRoot:p.grantRoot,changes:details.get(p.itemId)?.changes,permissions:p.additionalPermissions,network:p.networkApprovalContext
   }})
   return
  }
  if(method==='account/rateLimits/updated'){quotaSnapshot=providerQuota.codexSnapshot(p);if(quotaSnapshot?.rows?.length)emit({kind:'provider-quota-snapshot',rows:quotaSnapshot.rows});return}
  if(!threadId||p.threadId!==threadId)return
  if(method==='turn/started'&&typeof p.turn?.id==='string'){if(turnId&&turnId!==p.turn.id)throw Error('Turn mismatch');turnId=p.turn.id;emit({kind:'provider-turn',threadId,turnId})}
  if(turnId&&p.turnId&&p.turnId!==turnId)return
  try{liveEvents.receive(method,p,threadId,turnId)}catch{} // Optional UI metadata must never interrupt a provider turn.
  if(method==='error'&&p.willRetry===false&&turnId&&p.turnId===turnId){terminalQuota=providerQuota.classifyCodexFailure(p.error,{snapshot:quotaSnapshot})}
  else if(method==='serverRequest/resolved'){
   if(questions.resolved(p.requestId))return
   const id='codex-'+p.requestId
   if(asks.delete(id))emit({kind:'cancel',id})
  }else if(method==='item/agentMessage/delta'){
   if(p.delta){streamed.add(p.itemId);text(p.itemId,p.delta)}
  }else if(method==='item/started'){
   if(item.type==='commandExecution'){details.set(item.id,item);tool('Bash','Команда',item.id)}
   if(item.type==='fileChange'){details.set(item.id,item);tool('Edit','Изменения файлов',item.id)}
   if(item.type==='collabAgentToolCall')tool('Субагент','Работа субагента',item.id)
   if(item.type==='webSearch')tool('Поиск в интернете','Веб-действие',item.id)
   if(item.type==='mcpToolCall')tool('Инструмент','MCP-инструмент',item.id)
  }else if(method==='item/completed'){
   details.delete(item.id)
   if(item.type==='collabAgentToolCall'&&item.status)tool('Результат',['completed','failed','cancelled','interrupted','declined','blocked','stopped','success','succeeded'].includes(item.status)?item.status:'Неизвестный статус',item.id)
   if(item.type==='agentMessage'&&!streamed.has(item.id))text(item.id,item.text)
   if(item.type==='commandExecution'&&Number.isSafeInteger(item.exitCode)&&Math.abs(item.exitCode)<=2147483648)tool('Результат','Код '+item.exitCode,item.id)
  }else if(method==='turn/plan/updated'&&Array.isArray(p.plan)){
   emit({kind:'plan',steps:p.plan.slice(0,40).map((x,i)=>({step:'Этап '+(i+1),status:['completed','inProgress','pending'].includes(x?.status)?x.status:'pending'}))})
  }else if(method==='thread/tokenUsage/updated'){
   const u=p.tokenUsage,report=turnUsage.observe(p,threadId,turnId)
   if(report)emit(report)
   if(p.turnId===turnId&&turnId&&Number.isSafeInteger(u?.modelContextWindow)&&u.modelContextWindow>0&&Number.isSafeInteger(u.last?.totalTokens)&&u.last.totalTokens>=0)emit({kind:'context',tokens:u.last.totalTokens,max:u.modelContextWindow})
  }else if(method==='turn/completed'&&p.turn?.id===turnId){
   emit({kind:'provider-terminal',threadId,turnId,status:p.turn.status==='interrupted'?'cancelled':p.turn.status,terminal:true})
   if(p.turn.status==='failed'){const q=providerQuota.classifyCodexFailure(p.turn.error,{snapshot:quotaSnapshot})||terminalQuota;if(q)emit({kind:'provider-limit',limitStop:q})}
   finish(p.turn.status==='completed'?'':safe(p.turn.error?.message)||'Запрос Codex прерван')
  }
 }
 createInterface({input:child.stdout}).on('line',line=>{
  let msg
  try{msg=JSON.parse(line)}catch{return}
  try{event(msg)}catch{finish('Не удалось обработать событие Codex')}
 })
 child.stderr.resume()
 child.stdin.on('error',()=>finish('Канал Codex закрыт'))
 child.on('error',()=>finish('Не удалось запустить Codex CLI'))
 child.once('close',()=>{
  closed=true;clearTimeout(killTimer);clearTimeout(closeWarningTimer)
  finish('Codex завершился до конца задачи. Проверьте вход и версию CLI.');resolveClosed()
 })
 const input=text=>[{type:'text',text,text_elements:[]}]
 async function start(){
  await rpc('initialize',{clientInfo:{name:'nestdesk',title:'Чатик',version:'1.8.8'}})
  send({method:'initialized',params:{}})
  if(executionGate){await executionGate.beforeThread();executionGate.allowThread()}
  const options={cwd,...(typeof codexModel==='string'&&/^[a-zA-Z0-9._-]{1,120}$/.test(codexModel)?{model:codexModel}:{}),sandbox:writable?'workspace-write':'read-only',approvalPolicy:writable?'on-request':'never'}
  const result=session?await rpc('thread/resume',{...options,threadId:session}):await rpc('thread/start',ephemeral?{...options,ephemeral:true}:options)
  confirmThread(result,options,session)
  threadId=result.thread.id
  emit({kind:'session',value:threadId})
  if(executionGate){await executionGate.beforeTurn(threadId);executionGate.allowTurn(threadId)}
  const resultTurn=await rpc('turn/start',{threadId,...(efforts.includes(effort)?{effort}:{}),input:[...input(prompt),...images.map(path=>({type:'localImage',path}))]})
  if(turnId&&turnId!==resultTurn.turn.id)throw Error('Turn mismatch')
  turnId=resultTurn.turn.id
  emit({kind:'provider-turn',threadId,turnId})
 }
 start().catch(e=>finish(e.message))
 return {done,settled,respond,answerQuestion:questions.answer,cancelQuestion:questions.cancel,async readQuota(){
   if(ended||!turnId)throw Error('Сеанс Codex завершён')
   const expected=turnId,result=await rpc('account/rateLimits/read',{})
   if(ended||turnId!==expected)throw Error('Сеанс Codex изменился')
   return providerQuota.codexSnapshot(result?.rateLimits)?.rows||[]
  },async steer(message,images=[]){
  if(stopping||!turnId||ended)throw Error('Сейчас нельзя уточнить задачу. Добавьте сообщение в очередь.')
  const expectedTurnId=turnId
  const receipt=await rpc('turn/steer',{threadId,expectedTurnId,input:[...input(message),...images.map(path=>({type:'localImage',path}))]})
  if(stopping||ended||turnId!==expectedTurnId||receipt?.turnId&&receipt.turnId!==expectedTurnId)throw Error('Получение уточнения не подтверждено для этой задачи')
  emit({kind:'steered',value:message})
 },stop(){
  if(ended||stopping)return
  stopping=true
  if(!turnId){child.kill();finish('Остановлено до подтверждения запуска');return}
  // A JSON-RPC response acknowledges interrupt, not termination.
  stopTimer=setTimeout(()=>finish('Codex не подтвердил остановку. Проверьте результат.'),6000)
  send({id:++sequence,method:'turn/interrupt',params:{threadId,turnId}})
 }}
}

function profile(input){
 if(!['claude','codex'].includes(input.provider)||typeof input.name!=='string'||!input.name.trim()||input.name.length>42||typeof input.instructions!=='string'||input.instructions.length>6000)throw Error('Проверьте имя и инструкции агента')
 return {name:input.name.trim(),provider:input.provider,instructions:input.instructions}
}
function plugin(input){
 if(!input||typeof input.name!=='string'||!input.name.trim()||input.name.length>50||typeof input.prompt!=='string'||!input.prompt.trim()||input.prompt.length>10000)throw Error('Нужны поля name и prompt')
 return {name:input.name.trim(),prompt:input.prompt}
}
module.exports={windowsDefaults,confirmThread,serverArgs,mcpArgs,codex,profile,plugin}

module.exports.efforts=efforts
