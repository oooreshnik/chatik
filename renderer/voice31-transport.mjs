import {pcm16} from './assistant-pcm.mjs'
export function timing(){
 const samples={},counts={captured:0,sent:0,lost:0,gaps:0,underruns:0,reconnects:0}
 function add(name,n){if(Number.isFinite(n)&&n>=0){const a=samples[name]??=[];a.push(n);if(a.length>512)a.shift()}}
 function summary(){
  const out={...counts,lossPercent:100*counts.lost/Math.max(1,counts.captured)}
  for(const [k,v] of Object.entries(samples)){
   const a=[...v].sort((a,b)=>a-b),p=q=>+a[Math.ceil(a.length*q)-1].toFixed(2)
   out[k]={p50:p(.5),p95:p(.95)}
  }
  return out
 }
 return {add,counts,summary}
}
export function audioQueue({send,failure,stats,clock=()=>performance.now(),cap=12}){
 let closed=false,busy=false,sequence=0,epoch=0
 const queue=[],c=stats.counts
 async function pump(){
  if(closed||busy)return
  busy=true
  try{
   while(!closed&&queue.length){
    const row=queue.shift(),stamp=epoch,t=clock()
    stats.add('captureIPC',t-row.at)
    try{
     const ack=await send(row)
     if(!ack?.ok||ack.seq!==row.seq)throw Error()
     c.sent++;stats.add('captureAck',clock()-row.at)
     stats.add('socketWrite',ack.writeMs)
     if(ack.missing)c.gaps+=ack.missing
    }catch{
     c.lost++
     if(!closed&&stamp===epoch){close();failure()}
    }
   }
  }finally{busy=false}
 }
 function flush(){epoch++;c.lost+=queue.length;queue.length=0}
 function close(){closed=true;flush()}
 return {push(bytes,at,missing=0){
  if(closed)return
  c.captured+=1+missing;c.lost+=missing;sequence+=missing
  if(queue.length>=cap){queue.shift();c.lost++}
  queue.push({seq:++sequence,bytes,at});void pump()
 },flush,close}
}
export async function capture({ctx,source,current,send,stats,level,barge,failure,backend}){
 const queue=audioQueue({send,stats,failure})
 let processor,high=0,low=0,spoken=false,last=0,closed=false,t0=0
 const frame=(samples,at,seq)=>{
  const missing=last?Math.max(0,seq-last-1):0;last=seq
  if(!current()||closed)return
  const sum=samples.reduce((n,x)=>n+x*x,0),rms=Math.sqrt(sum/samples.length)
  level(Math.min(1,rms*8))
  high=rms>.043?high+1:0;low=rms<.02?low+1:0
  if(high===3&&!spoken){spoken=true;t0=at;barge(at)}
  if(low===10&&spoken){spoken=false;stats.add('utterance',at-t0);barge(null)}
  queue.push(pcm16(samples,ctx.sampleRate).buffer,at,missing)
 }
 if(ctx.audioWorklet&&ctx.sampleRate===48000){
  try{
   await ctx.audioWorklet.addModule(new URL('voice31-worklet.js',document.baseURI).href)
   processor=new AudioWorkletNode(ctx,'chatik-voice-31')
   processor.port.onmessage=({data:d})=>{
    if(closed)return
    processor.port.postMessage(1)
    frame(d.data,performance.now()-Math.max(0,ctx.currentTime-d.at)*1000,d.seq)
   }
   processor.onprocessorerror=failure;backend('AudioWorklet · 20 мс')
  }catch{}
 }
 if(!processor){
  processor=ctx.createScriptProcessor(1024,1,1)
  let seq=0
  processor.onaudioprocess=e=>frame(e.inputBuffer.getChannelData(0),performance.now()-1024000/ctx.sampleRate,++seq)
  backend('ScriptProcessor · 1024')
 }
 const silent=ctx.createGain();silent.gain.value=0
 source.connect(processor);processor.connect(silent);silent.connect(ctx.destination)
 return {flush(){queue.flush();high=low=0;spoken=false;level(0)},disconnect(){
  closed=true;queue.close();processor.onaudioprocess=null;processor.port?.close();processor.disconnect();silent.disconnect();level(0)
 }}
}
