'use strict'
// A provider's cumulative thread counter is not the same as a turn's usage.
// Count only scoped, monotonically increasing observations; no estimated tokens.
const integer=v=>Number.isSafeInteger(v)&&v>=0
const fields=['input','output','cached']
function counts(v){
 if(!v||!integer(v.inputTokens)||!integer(v.outputTokens)||!Number.isSafeInteger(v.inputTokens+v.outputTokens))return null
 const cached=integer(v.cachedInputTokens)&&v.cachedInputTokens<=v.inputTokens?v.cachedInputTokens:undefined
 return {input:v.inputTokens,output:v.outputTokens,...(cached!==undefined?{cached}:{})}
}
const fits=(a,b)=>a&&b&&a.input>=b.input&&a.output>=b.output&&(a.cached===undefined||b.cached===undefined||a.cached>=b.cached)
function createTurnUsage(){
 let lastCounter=null,baseline=null,acc=null,thread=null,turn=null,reports=0
 function observe(params,threadId,turnId){
  // The trusted app-server connector owns the active turn. Late or foreign
  // events cannot change its totals, including thread-only context events.
  if(typeof threadId!=='string'||!threadId||typeof turnId!=='string'||!turnId||params?.threadId!==threadId||params?.turnId!==turnId)return null
  if(thread!==null&&(thread!==threadId||turn!==turnId))return null
  const u=params.tokenUsage,last=counts(u?.last),total=counts(u?.total),counter=u?.total?.totalTokens
  if(!last||!integer(counter)||counter<last.input+last.output||lastCounter!==null&&counter<=lastCounter)return null
  if(thread===null){thread=threadId;turn=turnId}
  if(!acc){
   acc={...last}
   if(fits(total,last)&&total.input+total.output===counter){
    baseline={input:total.input-last.input,output:total.output-last.output,...(total.cached!==undefined&&last.cached!==undefined?{cached:total.cached-last.cached}:{})}
   }
  }else if(baseline&&total){
   if(!fits(total,baseline)||total.input+total.output!==counter)return null
   const next={input:total.input-baseline.input,output:total.output-baseline.output,...(baseline.cached!==undefined&&total.cached!==undefined?{cached:total.cached-baseline.cached}:{})}
   // Do not accept inconsistent component counters or turn regression.
   if(!fits(next,acc))return null
   acc=next
  }else{
   const next={input:acc.input+last.input,output:acc.output+last.output,...(acc.cached!==undefined&&last.cached!==undefined?{cached:acc.cached+last.cached}:{})}
   if(!integer(next.input)||!integer(next.output)||!integer(next.input+next.output)||next.cached!==undefined&&(!integer(next.cached)||next.cached>next.input))return null
   acc=next
  }
  lastCounter=counter;reports++
  // A missed first provider update, cancellation or process exit can omit usage.
  // Never claim complete billing coverage.
  return {kind:'tokens',...acc,source:'codex-provider-events',coverage:'observed',reports}
 }
 return {observe}
}
const STAGES=new Set(['initialize','thread/start','thread/resume','turn/start','turn/steer','account/rateLimits/read'])
function diagnostic(value){
 if(!value||!STAGES.has(value.stage)||!['waiting','completed','failed','timeout'].includes(value.status)||!integer(value.at)||value.at<=0)return null
 const d=value.durationMs
 if(value.status!=='waiting'&&(!integer(d)||d>600000))return null
 return {stage:value.stage,status:value.status,at:value.at,...(value.status!=='waiting'?{durationMs:d}:{})}
}
function recordDiagnostic(rows,event){
 const v=diagnostic(event);if(!v)return Array.isArray(rows)?rows:[]
 return [...(Array.isArray(rows)?rows:[]).slice(-23),v]
}
module.exports={createTurnUsage,diagnostic,recordDiagnostic}
