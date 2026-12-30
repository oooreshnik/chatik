'use strict'
// A deliberately narrow state/event envelope for future desktop/web/mobile projection.
// Does not transport prompt, file path, raw tool output, token, or credentials.
const VERSION=1
const kinds=new Set(['task.status','subagent.status','voice.status','schedule.status','quota.status','notification.status'])
const states=new Set(['idle','queued','scheduled','running','waiting','waiting-quota','completed','cancelled','failed','unknown','connecting','listening','speaking','ready','muted','ended','unread','read'])
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x)
function eventEnvelope({eventId,kind,scope,at,state,revision=0}={}){
 if(!id(eventId)||!kinds.has(kind)||!scope||!id(scope.profileId)||!id(scope.projectId)||!id(scope.chatId)||!id(scope.taskId)||!Number.isSafeInteger(at)||at<0||!states.has(state)||!Number.isSafeInteger(revision)||revision<0)throw Error('Invalid portable event')
 return {schemaVersion:VERSION,eventId,kind,scope:{profileId:scope.profileId,projectId:scope.projectId,chatId:scope.chatId,taskId:scope.taskId},at,state,revision}
}
function applyEvent(state,event){
 const x=eventEnvelope(event),key=JSON.stringify([x.kind,x.scope.profileId,x.scope.projectId,x.scope.chatId,x.scope.taskId]),old=state.get(key)
 if(old&&(old.revision>x.revision||old.revision===x.revision))return false
 state.set(key,x);return true
}
module.exports={VERSION,eventEnvelope,applyEvent}
