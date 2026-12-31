'use strict'
// Typed provider telemetry -> bounded handoff point. This is a progress marker,
// NOT a fresh filesystem backup or authority to continue a turn.
const WINDOWS=new Set([300,10080]),STALE=120000
const DURABLE_STAGES=new Set(['running','awaiting-approval','dispatching','waiting-quota','uncertain','not-started','review-required','completed','cancelled','error','provider-finished'])
function preLimit(existing,rows,now){
 if(!Number.isFinite(now)||!Array.isArray(rows))return existing??null
 const next=Array.isArray(existing)?existing.filter(old=>WINDOWS.has(old?.durationMins)).slice(0,2):[]
 let changed=false
 for(const mins of WINDOWS){
  // Duplicate / contradictory window snapshots are not reliable evidence.
  const found=rows.filter(x=>x?.durationMins===mins);if(found.length!==1)continue
  const r=found[0],resetAt=r.resetAt??r.until
  if(!Number.isFinite(r.percent)||r.percent<85||r.percent>100||!Number.isSafeInteger(resetAt)||resetAt<=now||resetAt>now+mins*60000+STALE)continue
  const level=r.percent>=100?100:r.percent>=95?95:85,i=next.findIndex(x=>x.durationMins===mins),before=next[i]
  if(before&&(resetAt<before.resetAt||resetAt===before.resetAt&&level<=before.level))continue
  const value={durationMins:mins,level,percent:r.percent,resetAt,observedAt:now}
  if(i>=0)next[i]=value;else next.push(value);changed=true
 }
 return changed?next:existing??null
}
function handoff(row,goal){
 if(!row||!DURABLE_STAGES.has(row.status))throw Error('Нет сохранённого состояния задачи.')
 // Deliberately omit user/assistant prompt, provider/account/thread IDs, root,
 // files, hashes, tool arguments, checkpoint keys, credentials and raw plan.
 const point=Array.isArray(row.parachutePoints)?row.parachutePoints.filter(x=>WINDOWS.has(x?.durationMins)&&[85,95,100].includes(x.level)).map(({durationMins,level,percent,resetAt,observedAt})=>({durationMins,level,percent,resetAt,observedAt})):[]
 const steps=Array.isArray(row.steps)?row.steps:[],counts={}
 for(const s of steps){if(!['reading','editing','checking','tool','approval','responding','checkpoint','result'].includes(s.kind))continue;counts[s.kind]=(counts[s.kind]||0)+1}
 const report={version:1,kind:'local-task-handoff',status:row.status,updatedAt:row.updatedAt,hasConfirmedConversation:!!row.threadId&&!!row.providerTurnId,hasBeforeImage:!!row.checkpointBefore,partialBeforeImage:!!row.checkpointBefore?.partial,possibleExternalEffects:row.uncertainEffects===true,stepCounts:counts,quotaPoints:point,
  note:'Это локальный снимок наблюдений, не доказательство успешного результата и не право выполнить повтор. Сначала сверить проект и уже выполненные изменения; при неизвестном внешнем эффекте запросить подтверждение. Автозапуска нет.'}
 if(goal&&goal.profile===row.profile&&goal.projectId===row.projectId&&goal.root===row.root&&goal.chatId===row.chatId&&goal.status!=='archived')report.goal={title:goal.title,criteria:goal.steps.map(s=>({label:s.label,userConfirmed:s.confirmedAt!==null,linkedTerminalResult:!!s.evidence})),decisionState:require('./task-goals').pendingDecision(goal)?.kind||null,decisionCount:goal.decisions?.length||0}
 return report
}
module.exports={preLimit,handoff}
