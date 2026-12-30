'use strict'
// Synthetic JSONL app-server executable for actual process lifecycle tests only.
const readline=require('node:readline'),fs=require('node:fs')
const role=process.argv[2]||'fixture',threadId='thread-'+role,turnId='turn-'+role
const emit=m=>process.stdout.write(JSON.stringify(m)+'\n')
let timer,finished=false
function finish(status){if(finished)return;finished=true;clearTimeout(timer);emit({method:'turn/completed',params:{threadId,turn:{id:turnId,status}}})}
readline.createInterface({input:process.stdin,crlfDelay:Infinity}).on('line',line=>{
 let m;try{m=JSON.parse(line)}catch{return}
 if(m.method==='initialize')emit({id:m.id,result:{}})
 else if(m.method==='thread/start'){
  if(m.params.sandbox!=='read-only'||m.params.approvalPolicy!=='never')return emit({id:m.id,error:{message:'fixture denied non-read-only'}})
  emit({id:m.id,result:{thread:{id:threadId},cwd:m.params.cwd,sandbox:{type:'readOnly'},approvalPolicy:'never'}})
 }else if(m.method==='turn/start'){
  emit({id:m.id,result:{turn:{id:turnId}}});emit({method:'turn/started',params:{threadId,turn:{id:turnId}}})
  emit({method:'item/agentMessage/delta',params:{threadId,turnId,itemId:'answer',delta:'Synthetic '+role+' result'}})
  emit({method:'item/started',params:{threadId,turnId,item:{type:'commandExecution',id:'cmd',status:'inProgress',command:'fixture-private-command'}}})
  emit({method:'item/completed',params:{threadId,turnId,item:{type:'commandExecution',id:'cmd',status:'completed',durationMs:10,exitCode:0,aggregatedOutput:'fixture-secret-output'}}})
  if(process.argv[4])timer=setInterval(()=>{if(fs.existsSync(process.argv[4]))finish('completed')},100)
  else timer=setTimeout(()=>finish('completed'),Number.isFinite(Number(process.argv[3]))?Math.max(100,Math.min(20000,Number(process.argv[3]))):role==='a'?700:15000)
 }else if(m.method==='turn/interrupt'){emit({id:m.id,result:{}});finish('interrupted')}
}).on('close',()=>{clearTimeout(timer);process.exit(0)})
