'use strict'
// A local profile snapshot only. Never infer activity from stored messages or
// scheduled/broker requests, or expose prompts, paths or arbitrary provider outputs.
const STATUS=new Set(['queued','preparing','thinking','reading','editing','tool','approval','responding','checking','working'])
const ACTION=new Set(['command','file','mcp','plan','context','model','warning','hook','web','agent','image-view','image-generation','thinking','reading','editing','tool','approval','responding','preparing','checking','working'])
const PROVIDER=new Set(['codex','claude','light'])
const safeText=(s,fallback)=>typeof s==='string'&&s.trim()?s.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ').trim().slice(0,120):fallback
const date=v=>Number.isSafeInteger(v)&&v>0?v:null
function snapshot(db,items,lightJob){
 if(!db||!Array.isArray(db.chats)||!Array.isArray(db.projectRegistry))return {known:false,rows:[]}
 const active=[...(Array.isArray(items)?items:[]),...(lightJob?.provider==='light'?[lightJob]:[])]
 const rows=[]
 for(const t of active){
  if(!t||t.ended||!PROVIDER.has(t.provider)||!STATUS.has(t.status)||typeof t.chatId!=='string'||typeof t.turnId!=='string'||typeof t.root!=='string')continue
  const chat=db.chats.find(c=>c.id===t.chatId&&c.root===t.root)
  const project=chat&&db.projectRegistry.find(p=>p.id===chat.projectId&&p.root===chat.root&&p.status==='active')
  if(!project||t.projectId&&t.projectId!==project.id||rows.some(r=>r.chatId===chat.id&&r.turnId===t.turnId))continue
  rows.push({projectId:project.id,projectName:safeText(project.name,'Проект'),chatId:chat.id,chatTitle:safeText(chat.title,'Чат'),turnId:t.turnId,provider:t.provider,status:t.status,action:ACTION.has(t.action)?t.action:ACTION.has(t.status)?t.status:null,startedAt:date(t.startedAt),updatedAt:date(t.updatedAt),providerStarted:t.started===true})
 }
 // Up to 8 executing turns and 32 requests waiting for admission.
 return {known:true,rows:rows.slice(0,40)}
}
function openTarget(db,items,lightJob,input){
 if(!input||typeof input.projectId!=='string'||typeof input.chatId!=='string'||typeof input.turnId!=='string')return null
 const v=snapshot(db,items,lightJob).rows.find(r=>r.projectId===input.projectId&&r.chatId===input.chatId&&r.turnId===input.turnId)
 if(!v)return null
 const chat=db.chats.find(c=>c.id===v.chatId&&c.projectId===v.projectId)
 const project=db.projectRegistry.find(p=>p.id===v.projectId&&p.root===chat?.root&&p.status==='active')
 return project?{root:project.root,projectId:project.id,chatId:chat.id,turnId:v.turnId}:null
}
module.exports={snapshot,openTarget}
