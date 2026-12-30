'use strict'
const crypto=require('node:crypto')
const ACTIONS=new Set(['create_chat','focus_chat','select_project','draft_task','send_task','cancel_task','steer_task','continue_task','open_preview','remember','forget_memory'])
function createOrchestrator({context,emit,authorized,resolveProject,validatePath,validateMemory=()=>null,now=Date.now}){
 const pending=new Map(),ttl=120000,max=4
 const clear=()=>pending.clear()
 const get=()=>{if(!authorized())throw Error('Voice workspace is not available');return context()}
 function invoke(name,args={}){
  const c=get()
  if(name==='workspace_status')return {projectId:c.projectId,chatId:c.chatId||null,busy:c.snapshot?.bound===true&&c.task?.active===true,activeTaskChatId:c.task?.active?c.chatId:null,...(c.snapshot?{snapshot:c.snapshot}:{})}
  if(name==='list_projects')return c.projects.slice(0,50).map(({id,name})=>({id,name}))
  if(name==='list_chats')return c.chats.slice(0,50).map(({id,title})=>({id,title}))
  if(name!=='propose_action'||!args||typeof args!=='object'||!ACTIONS.has(args.action))throw Error('Unsupported tool or action')
  const action=args.action
  const p={action,projectId:args.projectId||c.projectId,chatId:args.chatId||(['draft_task','focus_chat','cancel_task','steer_task','continue_task','open_preview'].includes(action)?c.chatId||null:null)}
  if(action==='create_chat'&&args.title!==undefined){
   if(typeof args.title!=='string'||/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(args.title)||!args.title.trim()||args.title.trim().length>65)throw Error('Invalid chat title')
   p.title=args.title.trim()
  }
  const target=resolveProject(p.projectId)
  if(!target)throw Error('Unknown or archived project')
  p.projectName=target.name
  if(action!=='select_project'&&p.projectId!==c.projectId)throw Error('Select the project first')
  if(['focus_chat','cancel_task','steer_task','continue_task'].includes(action)&&!p.chatId)throw Error('Chat ID required')
  if(p.chatId&&!c.chats.some(x=>x.id===p.chatId))throw Error('Unknown chat in current project')
  if(['cancel_task','steer_task'].includes(action)){
   const t=c.task,allowed=action==='cancel_task'?c.snapshot?.canStop:c.snapshot?.canSteer
   if(!t?.active||!allowed||p.chatId!==c.chatId||!t.id||args.turnId&&args.turnId!==t.id)throw Error('No matching active task in selected chat')
   p.turnId=t.id
   if(action==='steer_task'){if(typeof args.prompt!=='string'||!args.prompt.trim()||args.prompt.length>12000)throw Error('Invalid clarification');p.prompt=args.prompt.trim()}
  }
  if(action==='continue_task'){
   if(p.chatId!==c.chatId||c.task?.active||!c.snapshot?.canReviewContinue)throw Error('No unambiguous recovery row in selected chat')
   const r=c.snapshot.recovery?.find(x=>x.id===args.recoveryId&&x.revision===args.recoveryRevision)
   if(!r)throw Error('Check the recovery ID and revision first')
   p.recoveryId=r.id;p.recoveryRevision=r.revision
  }
  if(['draft_task','send_task'].includes(action)){
   if(typeof args.prompt!=='string'||!args.prompt.trim()||args.prompt.length>12000)throw Error('Invalid task draft')
   if(action==='send_task'&&(!['read','write'].includes(args.access)||!c.agents.includes(args.agent)))throw Error('Select a known agent and access')
   p.prompt=args.prompt.trim();p.agent=args.agent||'codex';p.access=args.access||'read'
   if(!c.agents.includes(p.agent)||!['read','write'].includes(p.access))throw Error('Unknown agent or access')
  }
  if(['remember','forget_memory'].includes(action)){
   if(!['account','project','chat'].includes(args.memoryScope))throw Error('Choose a memory scope')
   p.memoryScope=args.memoryScope
   if(p.memoryScope==='chat'&&!p.chatId)throw Error('Chat ID required')
   if(action==='remember'){
    if(typeof args.prompt!=='string'||!args.prompt.trim()||args.prompt.length>1600)throw Error('Invalid memory text')
    p.prompt=args.prompt.trim()
   }else{
    if(typeof args.memoryId!=='string'||!args.memoryId||args.memoryId.length>128)throw Error('Memory ID required')
    p.memoryId=args.memoryId
    const entry=validateMemory(p);if(!entry)throw Error('Unknown memory entry')
    p.prompt=entry.text
   }
  }
  if(action==='open_preview'){
   if(typeof args.path!=='string'||!validatePath(args.path))throw Error('Preview must be an existing file in current project')
   p.path=args.path
  }
  for(const [id,x] of pending)if(x.until<=now())pending.delete(id)
  if(pending.size>=max)throw Error('Confirm or dismiss pending proposals')
  const id=crypto.randomUUID();pending.set(id,{p,scope:c.projectId,chat:c.chatId||null,until:now()+ttl})
  emit({kind:'assistant:proposal',proposal:{id,...p,expiresAt:now()+ttl}})
  return {proposalId:id,message:'Wait for the user to confirm or decline this visible proposal. No action has run.'}
 }
 function consume(id,accept){
  const x=pending.get(id);pending.delete(id)
  if(!x||!accept)return null
  const c=get()
  if(x.until<=now()||c.projectId!==x.scope||(c.chatId||null)!==x.chat||!resolveProject(x.p.projectId))throw Error('Proposal expired or scope changed')
  if(x.p.chatId&&!c.chats.some(chat=>chat.id===x.p.chatId))throw Error('Chat no longer exists')
  if(['cancel_task','steer_task'].includes(x.p.action)){
   const allowed=x.p.action==='cancel_task'?c.snapshot?.canStop:c.snapshot?.canSteer
   if(!allowed||!c.task?.active||c.chatId!==x.p.chatId||c.task.id!==x.p.turnId)throw Error('Task already changed')
  }
  if(x.p.action==='continue_task'&&(c.task?.active||c.chatId!==x.p.chatId||!c.snapshot?.canReviewContinue||!c.snapshot.recovery?.some(r=>r.id===x.p.recoveryId&&r.revision===x.p.recoveryRevision)))throw Error('Recovery context changed')
  if(!['cancel_task','steer_task'].includes(x.p.action)&&c.busy)throw Error('Finish the running task first')
  if(x.p.action==='forget_memory'&&validateMemory(x.p)?.text!==x.p.prompt)throw Error('Memory entry changed')
  if(x.p.path&&!validatePath(x.p.path))throw Error('Preview no longer exists')
  return x.p
 }
 return {invoke,consume,clear,pendingCount:()=>[...pending.values()].filter(x=>x.until>now()).length,peek:id=>{const x=pending.get(id);return x&&x.until>now()?{...x.p}:null}}
}
module.exports={createOrchestrator}
