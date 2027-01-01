'use strict'
// A pure, bounded projection of ONE authorized profile's existing journals.
// No storage, dispatch, retry, lease, provider calls, or cross-profile transport.
// Persisted "running" is not liveness; receipts are journal evidence, not a new
// verification of artifacts, provider state, or an authorization to act.
const VERSION=1,MAX_LIMIT=100
const CAPS={planner:500,scheduled:100,recovery:100,goal:120,workflow:30}
const ACTIVE=new Set(['starting','running','dispatching','awaiting-approval','provider-finished','continuation-claimed','prepared'])
const OWN=Object.hasOwn
const id=v=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,256}$/.test(v)
const timestamp=v=>Number.isSafeInteger(v)&&v>=0
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/i.test(v)
const counter=v=>Number.isSafeInteger(v)&&v>=0
const key=(source,profileId,sourceId)=>[source,profileId,sourceId].map(encodeURIComponent).join(':')
const names={planner:'Задача',scheduled:'Запланированная задача',recovery:'Восстановление задачи',goal:'Цель',workflow:'Цепочка задач'}
const PLAN=new Set(['open','done','archived'])
const ATTEMPT=new Set(['starting','running','result','failed','cancelled','waiting-quota','uncertain'])
const SCHEDULE=new Set(['planned','waiting-limit','waiting-network','waiting-context','waiting-busy','paused','starting','completed','error','cancelled','uncertain'])
const RECOVERY=new Set(['prepared','dispatching','running','awaiting-approval','provider-finished','continuation-claimed','waiting-quota','uncertain','not-started','review-required','completed','cancelled','error','abandoned'])
const GOAL=new Set(['active','completed','archived'])
const WORKFLOW=new Set(['draft','running','paused','completed','failed','cancelled','waiting-quota','approval-required','uncertain','blocked'])
const DECISION=new Set(['clarification','waiting_approval','blocked','review_required','paused'])
function label(v,source){
 if(typeof v!=='string')return names[source]
 const clean=v.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim()
 // Only local display titles/labels, never full prompts, paths or identities.
 // This is a conservative display filter, not an external-sharing redactor.
 return !clean||/(?:[a-z]:[\\/]|\\\\|https?:\/\/|(?:api[_ -]?key|token|password|secret|bearer)\s*[:=]|\S+@\S+\.\S+)/i.test(clean)?names[source]:clean.slice(0,100)
}
function ownScope(a,b){
 return !!a&&!!b&&a.profile===b.profile&&id(a.projectId)&&a.projectId===b.projectId&&
   id(a.chatId)&&a.chatId===b.chatId&&typeof a.root==='string'&&a.root.length>0&&a.root===b.root
}
function claimProof(r){
 return r?.status==='completed'&&id(r.turnId)&&id(r.threadId)&&id(r.providerTurnId)&&hash(r.accountIdentity)&&
   hash(r.promptHash)&&hash(r.resultHash)&&counter(r.messageIndex)&&counter(r.assistantMessageIndex)&&r.assistantMessageIndex>r.messageIndex
}
function sameTurn(r,a){
 return ownScope(r,a)&&id(a.turnId)&&r.turnId===a.turnId&&r.provider==='codex'&&
   r.agent===a.agent&&r.model===a.model&&r.effort===a.effort&&r.access===a.access
}
function base(source,p,r,recorded){
 return {id:key(source,p,r.id),source,sourceId:r.id,profileId:p,projectId:id(r.projectId)?r.projectId:null,
  chatId:id(r.chatId)?r.chatId:null,label:label(source==='recovery'?r.label:r.title,source),
  recordedStatus:recorded,status:'unknown',updatedAt:timestamp(r.updatedAt)?r.updatedAt:null,
  createdAt:timestamp(r.createdAt)?r.createdAt:null,completionProof:null,related:[],issues:[]}
}
function issue(row,code,status='review-required'){
 if(!row.issues.includes(code))row.issues.push(code)
 if(row.status!=='conflict'||status==='conflict')row.status=status
 row.completionProof=null
}
function journalStatus(s){
 if(s==='prepared')return 'not-started'
 if(ACTIVE.has(s))return s==='awaiting-approval'?'waiting-approval':s==='provider-finished'?'review-required':'active-unverified'
 if(s==='error')return 'failed'
 if(s==='waiting-limit')return 'waiting-quota'
 if(s==='approval-required')return 'waiting-approval'
 if(s==='abandoned')return 'cancelled'
 return s
}
function normalized(raw,allowed){return allowed.has(raw)?raw:'unknown'}
function verifyPlannerAttempt(a,p){
 return !!a&&a.profile===p&&id(a.id)&&id(a.turnId)&&ATTEMPT.has(a.status)&&id(a.projectId)&&id(a.chatId)&&
   typeof a.root==='string'&&a.root.length>0
}
function workflowStepProof(a){
 return a?.status==='completed'&&a.verified===true&&id(a.turnId)&&Array.isArray(a.outputs)&&
  a.outputs.length<=10&&Array.isArray(a.artifacts)&&a.artifacts.length<=10&&new Set(a.outputs).size===a.outputs.length&&
  a.outputs.every(p=>typeof p==='string'&&a.artifacts.some(f=>f?.path===p&&hash(f.sha256)&&counter(f.bytes)))&&
  a.artifacts.every(f=>a.outputs.includes(f?.path)&&hash(f.sha256)&&counter(f.bytes))&&
  (!!(typeof a.summary==='string'&&a.summary.trim())||a.artifacts.length>0)
}
function snapshotTaskPool({profileId,planner,scheduled,recovery,goals,workflows,limit=60}={}){
 if(!id(profileId))throw Error('Invalid profile scope')
 if(!Number.isInteger(limit)||limit<1||limit>MAX_LIMIT)throw Error('Invalid task pool limit')
 const sources={},rows=[],claimed=new Map()
 const source=(name,input,field)=>{
  const stat=sources[name]={state:'ok',accepted:0,skipped:0}
  if(input===undefined){stat.state='not-provided';return []}
  if(input===null&&field)return [] // unmigrated/empty journal in existing workspace
  let items=input
  if(field){
   if(!input||input.version!==1||input.profile!==profileId||!Array.isArray(input[field])){stat.state='invalid';return []}
   items=input[field]
  }
  if(!Array.isArray(items)||items.length>CAPS[name]){stat.state='invalid';return []}
  const picked=new Map(),duplicates=new Set()
  for(const item of items){
   if(!item||typeof item!=='object'||Array.isArray(item)){stat.skipped++;continue}
   // Planner entries inherit the validated store scope; other records must
   // themselves carry an exact profile. Foreign rows are never interpreted.
   if(field&&name==='planner'){if(OWN(item,'profile')&&item.profile!==profileId){stat.skipped++;continue}}
   else if(item.profile!==profileId){stat.skipped++;continue}
   if(!id(item.id)){stat.skipped++;continue}
   if(picked.has(item.id)){duplicates.add(item.id);stat.skipped++}
   else picked.set(item.id,item)
  }
  const out=[]
  for(const [k,r] of picked){
   if(duplicates.has(k)){stat.skipped++;continue}
   out.push(r)
  }
  stat.accepted=out.length
  if(stat.skipped)stat.state='partial'
  return out
 }
 const plan=source('planner',planner,'entries').filter(x=>x.kind==='task')
 const schedule=source('scheduled',scheduled)
 const recover=source('recovery',recovery)
 const goal=source('goal',goals)
 const workflow=source('workflow',workflows,'runs')
 const recIndex=new Map()
 for(const r of recover){
  const row=base('recovery',profileId,r,normalized(r.status,RECOVERY))
  row.status=journalStatus(row.recordedStatus)
  if(row.recordedStatus==='completed'){
   if(claimProof(r))row.completionProof='recovery-ledger'
   else issue(row,'missing-terminal-receipt','unknown')
  }
  if(!id(r.projectId)||!id(r.chatId)||typeof r.root!=='string'||!r.root)issue(row,'scope-incomplete','unknown')
  recIndex.set(r.id,{r,row})
 }
 function add(row){rows.push(row);return row}
 function claim(row,matches,{recorded,verified=false}={}){
  if(matches.length>1){issue(row,'multiple-recovery-records','conflict');for(const x of matches)issue(x.row,'ambiguous-execution-owner','conflict');return}
  if(!matches.length)return
  const {r,row:ref}=matches[0]
  const claims=claimed.get(r.id)||[]
  claims.push(row);claimed.set(r.id,claims)
  // Limit public history, but retain count and dedup for all exact links.
  row.relatedCount=(row.relatedCount||0)+1
  if(row.related.length<12)row.related.push({id:ref.id,source:'recovery',status:ref.status,recordedStatus:ref.recordedStatus})
  if(recorded==='completed'||verified){
   if(r.status!=='completed'||!claimProof(r))issue(row,'terminal-receipt-conflict','conflict')
  }else if(claimProof(r)){if(row.completionProof!=='user-marked')issue(row,'recovery-result-needs-reconciliation')}
  else if(['failed','cancelled','error'].includes(r.status)&&ACTIVE.has(recorded))issue(row,'recovery-terminal-needs-reconciliation')
 }
 for(const r of plan){
  const row=add(base('planner',profileId,r,normalized(r.status,PLAN)))
  row.status=row.recordedStatus
  if(['high','normal','low'].includes(r.priority))row.priority=r.priority
  if(!Array.isArray(r.attempts)||r.attempts.length>40||r.attempts.some(a=>!verifyPlannerAttempt(a,profileId)||r.projectId!=null&&a.projectId!==r.projectId)||new Set(r.attempts.map(a=>a.id)).size!==r.attempts.length||new Set(r.attempts.map(a=>a.turnId)).size!==r.attempts.length){issue(row,'invalid-attempt-history','unknown');continue}
  const attempts=r.attempts,latest=attempts.at(-1),running=attempts.filter(a=>['starting','running'].includes(a.status))
  row.attemptCount=attempts.length
  if(latest){row.latestAttemptStatus=latest.status;row.latestAttemptId=latest.id;row.chatId=latest.chatId;row.projectId=row.projectId||latest.projectId}
  if(running.length>1||running.length&&running[0]!==latest){issue(row,'invalid-attempt-history','conflict');continue}
  if(row.recordedStatus==='open'&&latest){
   row.status=latest.status==='result'?'review-required':['failed','cancelled'].includes(latest.status)?'open':journalStatus(latest.status)
   if(['failed','cancelled'].includes(latest.status))row.issues.push('latest-attempt-'+latest.status)
   if(latest.status==='result'&&latest.verified!==true)issue(row,'unverified-planner-result','unknown')
  }
  if(row.recordedStatus==='done'){
   const completed=r.completion
   if(running.length||!completed||!timestamp(completed.at))issue(row,'invalid-planner-completion','conflict')
   else if(completed.kind==='manual'){row.status='completed';row.completionProof='user-marked'}
   else if(['agent','agent-reviewed'].includes(completed.kind)&&attempts.some(a=>a.id===completed.attemptId&&a.status==='result'&&a.verified===true)){
    row.status='completed';row.completionProof='planner-receipt'
   }else issue(row,'invalid-planner-completion','conflict')
  }
  for(const a of attempts){
   const matches=[...recIndex.values()].filter(x=>!x.r.scheduledId&&sameTurn(x.r,a))
   // Historical exact matches aid dedup. They may not replace current state.
   if(a!==latest&&a.id!==r.completion?.attemptId){if(matches.length===1){const ref=matches[0];const claims=claimed.get(ref.r.id)||[];claims.push(row);claimed.set(ref.r.id,claims);row.relatedCount=(row.relatedCount||0)+1;if(row.related.length<12)row.related.push({id:ref.row.id,source:'recovery',status:ref.row.status,recordedStatus:ref.row.recordedStatus})}continue}
   claim(row,matches,{recorded:a.status==='result'?'completed':a.status,verified:a.status==='result'&&a.verified===true})
  }
 }
 for(const r of schedule){
  const row=add(base('scheduled',profileId,r,normalized(r.status,SCHEDULE)),r)
  row.status=journalStatus(row.recordedStatus)
  if(['queue','timer','quota'].includes(r.trigger))row.trigger=r.trigger
  if(row.recordedStatus==='planned'&&r.trigger==='queue')row.status='queued'
  if(timestamp(r.dueAt))row.dueAt=r.dueAt
  if(timestamp(r.resetAt)&&r.resetAt>0)row.resetAt=r.resetAt
  if(!id(r.projectId)||!id(r.chatId)||typeof r.root!=='string'||!r.root)issue(row,'scope-incomplete','unknown')
  const candidates=[...recIndex.values()].filter(x=>x.r.scheduledId===r.id)
  const matches=candidates.filter(x=>ownScope(x.r,r)&&x.r.provider==='codex'&&x.r.agent===r.agent&&x.r.model===r.model&&x.r.effort===r.effort&&x.r.access===r.access)
  if(candidates.length!==matches.length)issue(row,'schedule-scope-conflict','conflict')
  if(row.recordedStatus==='completed'&&row.status!=='conflict'&&row.status!=='unknown'){
   if((r.strictReceipt===true||r.receiptRequired===true)&&matches.length===1&&claimProof(matches[0].r))row.completionProof='recovery-ledger'
   else issue(row,'schedule-completion-unverified')
  }
  claim(row,matches,{recorded:row.recordedStatus})
 }
 for(const r of workflow){
  const row=add(base('workflow',profileId,r,normalized(r.status,WORKFLOW)),r)
  row.status=journalStatus(row.recordedStatus)
  if(!id(r.projectId)||typeof r.root!=='string'||!r.root){issue(row,'scope-incomplete','unknown');continue}
  if(!Array.isArray(r.steps)||r.steps.length<2||r.steps.length>8||new Set(r.steps.map(a=>a?.id)).size!==r.steps.length||new Set(r.steps.map(a=>a?.chatId)).size!==r.steps.length||r.steps.some(a=>!id(a?.id)||!id(a.chatId)||a.profile!=null&&a.profile!==profileId||a.projectId!=null&&a.projectId!==r.projectId)){
   issue(row,'invalid-workflow-stages','unknown');continue
  }
  row.progress={completed:r.steps.filter(workflowStepProof).length,total:r.steps.length}
  if(row.recordedStatus==='completed'){
   if(row.progress.completed===row.progress.total)row.completionProof='workflow-receipts'
   else issue(row,'invalid-workflow-completion','conflict')
  }
  for(const a of r.steps)if(id(a.turnId)){
   const matches=[...recIndex.values()].filter(x=>!x.r.scheduledId&&sameTurn(x.r,{...a,profile:profileId,projectId:r.projectId,root:r.root}))
   claim(row,matches,{recorded:a.status,verified:workflowStepProof(a)})
  }
 }
 for(const r of goal){
  const row=add(base('goal',profileId,r,normalized(r.status,GOAL)),r)
  row.status=row.recordedStatus
  if(!id(r.projectId)||!id(r.chatId)||typeof r.root!=='string'||!r.root)issue(row,'scope-incomplete','unknown')
  if(!Array.isArray(r.steps)||!r.steps.length||r.steps.length>12||new Set(r.steps.map(s=>s?.id)).size!==r.steps.length||r.steps.some(s=>!id(s?.id)||s.confirmedAt!==null&&!timestamp(s.confirmedAt))){issue(row,'invalid-goal-criteria','unknown');continue}
  row.progress={completed:r.steps.filter(s=>timestamp(s.confirmedAt)).length,total:r.steps.length}
  if(r.decisions!==undefined&&(!Array.isArray(r.decisions)||r.decisions.length>16)){issue(row,'invalid-goal-decisions','unknown');continue}
  const decisions=(r.decisions||[]).filter(d=>d?.state==='open')
  if(decisions.length>1||decisions.some(d=>!DECISION.has(d.kind))){issue(row,'invalid-goal-decisions','conflict');continue}
  if(row.recordedStatus==='completed'&&row.status!=='unknown'){
   if(row.progress.completed===row.progress.total&&!decisions.length)row.completionProof='user-confirmed-criteria'
   else issue(row,'invalid-goal-completion','conflict')
  }else if(row.status!=='unknown'&&row.recordedStatus==='active'&&decisions.length)row.status=decisions[0].kind==='waiting_approval'?'waiting-approval':decisions[0].kind==='review_required'?'review-required':decisions[0].kind==='paused'?'paused':'blocked'
  // Goal evidence is a reference, never a competing execution owner.
  for(const s of r.steps){const ref=recIndex.get(s.evidence?.recordId)
   if(ref&&ownScope(ref.r,r)&&claimProof(ref.r)&&s.evidence.resultHash===ref.r.resultHash){
    if(row.related.length<12&&!row.related.some(x=>x.id===ref.row.id))row.related.push({id:ref.row.id,source:'recovery',status:ref.row.status,recordedStatus:ref.row.recordedStatus})
   }
  }
 }
 for(const [rid,{row}] of recIndex){
  const parents=[...new Set(claimed.get(rid)||[])]
  if(parents.length===1)continue // exact owner only, no duplicate execution count
  if(parents.length>1){issue(row,'multiple-execution-owners','conflict');for(const p of parents)issue(p,'multiple-execution-owners','conflict')}
  rows.push(row)
 }
 const settled=new Set(['completed','cancelled','archived','failed'])
 rows.sort((a,b)=>Number(settled.has(a.status))-Number(settled.has(b.status))||(b.updatedAt??0)-(a.updatedAt??0)||(a.id<b.id?-1:a.id>b.id?1:0))
 const counts={}
 for(const r of rows)counts[r.status]=(counts[r.status]||0)+1
 return {version:VERSION,profileId,sources,counts,total:rows.length,truncated:rows.length>limit,rows:rows.slice(0,limit)}
}
module.exports={snapshotTaskPool}
