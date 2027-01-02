// Streaming 16 kHz conversion. Fractional phase and FIR history survive
// arbitrary Web Audio block boundaries. Reset both on mute or source change.
export function resampler(rate){
 if(!Number.isInteger(rate)||rate<16000||rate>192000)throw RangeError('Audio sample rate')
 const size=63,center=(size-1)/2,cutoff=6800/rate
 const kernel=Array.from({length:161},(_,phase)=>{
  const taps=Float32Array.from({length:size},(_,i)=>{
   const x=i-center+phase/160
   const sinc=x===0?2*cutoff:Math.sin(2*Math.PI*cutoff*x)/(Math.PI*x)
   return sinc*(.5-.5*Math.cos(2*Math.PI*i/(size-1)))
  })
  const total=taps.reduce((a,b)=>a+b,0)
  return taps.map(v=>v/total)
 })
 const ring=new Float32Array(size*2)
 let pos=0,phase=0
 return {reset(){phase=pos=0;ring.fill(0)},convert(samples){
  const out=new Int16Array(Math.floor((phase+samples.length*16000)/rate))
  let j=0
  for(let i=0;i<samples.length;i++){
   ring[pos]=ring[pos+size]=Number.isFinite(samples[i])?samples[i]:0
   pos=(pos+1)%size
   phase+=16000
   if(phase<rate)continue
   phase-=rate
   const taps=kernel[Math.round(phase/100)]
   let sum=0
   for(let k=0;k<size;k++)sum+=ring[pos+k]*taps[k]
   out[j++]=Math.max(-32768,Math.min(32767,Math.round(sum*32768)))
  }
  return out
 }}
}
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
     let timer
     const timeout=new Promise((_,reject)=>{timer=setTimeout(reject,2500)})
     let ack
     try{ack=await Promise.race([send(row),timeout])}finally{clearTimeout(timer)}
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
 return {push(bytes,at,missing=0,flags={}){
  if(closed)return
  c.captured+=1+missing;c.lost+=missing;sequence+=missing
  if(queue.length>=cap){queue.shift();c.lost++}
  queue.push({seq:++sequence,bytes,at,...flags});void pump()
 },flush,close}
}
export async function capture({ctx,source,current,send,stats,level,barge,failure,backend,gate=false}){
 const queue=audioQueue({send,stats,failure})
 const pcm=resampler(ctx.sampleRate),size=Math.round(ctx.sampleRate/50)
 let epoch=0,offset=0,processor,high=0,low=0,spoken=false,last=0,closed=false,t0=0
 const frame=(samples,at,seq)=>{
  const missing=last?Math.max(0,seq-last-1):0;last=seq
  if(!current()||closed){pcm.reset();return}
  const rms=Math.sqrt(samples.reduce((n,x)=>n+x*x,0)/samples.length)
  level(Math.min(1,rms*8))
  if(missing){pcm.reset();stats.counts.gaps+=missing}
  // A short release tail lets automatic server VAD close soft syllables.
  // Never transmit an idle microphone. Silent tail frames contain zeros.
  if(gate&&!spoken&&rms<.009){high=0;pcm.reset();return}
  high=rms>=.009?high+1:0;low=rms<.005?low+1:0
  const start=!spoken&&(rms>=.032||high>=2)
  if(start){spoken=true;t0=at;barge(at)}
  if(gate&&!spoken)return
  const end=low>=10&&spoken
  if(end){spoken=false;stats.add('utterance',at-t0);barge(null)}
  const data=gate&&low?new Float32Array(samples.length):samples
  queue.push(pcm.convert(data).buffer,at,missing,{speechStart:start,end})
 }
 if(ctx.audioWorklet){
  try{
   await ctx.audioWorklet.addModule(new URL('voice31-worklet.js',document.baseURI).href)
   processor=new AudioWorkletNode(ctx,'chatik-voice-31')
   processor.port.onmessage=({data:d})=>{
    if(closed)return
    processor.port.postMessage(1)
    if(d.epoch!==epoch)return
    frame(d.data,performance.now()-Math.max(0,ctx.currentTime-d.at)*1000,d.seq)
   }
   processor.onprocessorerror=failure;backend('AudioWorklet · 20 мс')
  }catch{}
 }
 if(!processor){
  processor=ctx.createScriptProcessor(1024,1,1)
  let seq=0
  const chunk=new Float32Array(size)
  processor.onaudioprocess=e=>{
   const input=e.inputBuffer.getChannelData(0)
   if(!current()){offset=0;return}
   for(let i=0;i<input.length;i++){
    chunk[offset++]=input[i]
    if(offset===size){frame(chunk,performance.now()-(size+input.length-i-1)*1000/ctx.sampleRate,++seq);offset=0}
   }
  }
  backend('ScriptProcessor · 1024')
 }
 const silent=ctx.createGain();silent.gain.value=0
 source.connect(processor);processor.connect(silent);silent.connect(ctx.destination)
 return {flush(){processor.port?.postMessage({reset:++epoch});pcm.reset();queue.flush();offset=high=low=last=0;spoken=false;level(0)},disconnect(){
  closed=true;queue.close();processor.onaudioprocess=null;processor.port?.close();processor.disconnect();silent.disconnect();level(0)
 }}
}
