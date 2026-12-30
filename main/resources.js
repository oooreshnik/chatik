'use strict'
const {execFile}=require('node:child_process'),path=require('node:path'),os=require('node:os')
const agents=new Map()
function track(child,provider){
 if(!child?.once||!Number.isSafeInteger(child.pid)||child.pid<1||!['Codex','Claude','Antigravity'].includes(provider))return
 const id=child.pid,record={provider,id,child}
 agents.set(id,record)
 const release=()=>{if(agents.get(id)===record)agents.delete(id)}
 child.once('exit',release);child.once('close',release)
}
function create(app){
 let sample,last=0,previous=new Map(),pending,ready=false
 const cores=os.cpus().length
 const binary=app.isPackaged?path.join(process.resourcesPath,'resource-tree.exe'):path.join(__dirname,'..','resource-tree.exe')
 async function collect(detail){
  const now=Date.now(),metrics=app.getAppMetrics()
  const data={count:metrics.length,ram:metrics.reduce((v,p)=>v+p.memory.workingSetSize*1024,0),
   cpu:ready?metrics.reduce((v,p)=>v+p.cpu.percentCPUUsage,0):null,uptime:Math.floor(process.uptime()),pid:process.pid}
  ready=true
  if(!detail){previous.clear();return data}
  const roots=[...agents.values()].filter(r=>r.child.exitCode==null&&r.child.signalCode==null)
  data.trees=[]
  if(!roots.length){previous.clear();return data}
  if(process.platform!=='win32'){data.unavailable=true;return data}
  const out=await new Promise(resolve=>execFile(binary,roots.map(r=>String(r.id)),{windowsHide:true,timeout:15000,maxBuffer:512000},(err,text)=>resolve(err?null:text)))
  if(out===null){data.unavailable=true;return data}
  const records=out.trim().split(/\r?\n/).map(line=>line.split(' ').map(Number)).filter(row=>row.length===6&&row.every(Number.isSafeInteger))
  const next=new Map(),time=performance.now()
  for(const root of roots){
   if(agents.get(root.id)!==root)continue
   const rows=records.filter(r=>r[0]===root.id)
   const head=rows.find(r=>r[1]===root.id)
   if(!head){data.unavailable=true;continue}
   const group={provider:root.provider,pid:root.id,seconds:Math.max(0,Math.floor((now-head[3])/1000)),ram:0,cpu:0,processes:[]}
   for(const [,pid,parent,birth,total,ram] of rows){
    const key=[root.id,pid,birth].join('/'),old=previous.get(key)
    const cpu=old&&total>=old.total&&time>old.time?100*(total-old.total)/((time-old.time)*cores):null
    next.set(key,{time,total});group.ram+=ram
    if(cpu===null)group.cpu=null
    else if(group.cpu!==null)group.cpu+=cpu
    group.processes.push({pid,parent,ram,cpu})
   }
   data.trees.push(group)
  }
  previous=next
  return data
 }
 return function snapshot(detail=false){
  if(typeof detail!=='boolean')throw Error('Неверный формат')
  if(pending)return pending
  if(sample&&Date.now()-last<2000)return sample
  last=Date.now()
  pending=collect(detail).then(x=>sample=x).finally(()=>{pending=null})
  return pending
 }
}
module.exports={track,create}

