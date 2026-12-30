'use strict'
// A provider's quota is account-wide, never a task-specific billing meter.
function taskDelta(before,after,overlap=false,now=0){
 if(!Array.isArray(before)||!Array.isArray(after))return {status:'unavailable',windows:[]}
 const windows=[]
 for(const a of before){
  const b=after.find(x=>x.kind===a.kind&&x.label===a.label)
  if(!b||!Number.isFinite(a.until)||a.until<=now||a.until!==b.until||!Number.isFinite(a.percent)||!Number.isFinite(b.percent)||b.percent<a.percent||a.percent<0||b.percent>100)continue
  windows.push({label:a.label,points:Math.round((b.percent-a.percent)*100)/100})
 }
 return {status:!windows.length?'unavailable':overlap?'shared':'account-estimate',windows}
}
module.exports={taskDelta}
