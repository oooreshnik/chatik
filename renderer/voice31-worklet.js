// Mono input, 20 ms frames at the actual AudioContext rate. Keep the fractional render quantum across callbacks.
// Credit is returned by the renderer only on delivery. Never queue arbitrary PCM.
class VoiceFrames extends AudioWorkletProcessor{
 constructor(){
  super()
  this.size=Math.round(sampleRate/50);this.epoch=0;this.credit=6;this.seq=0;this.frames=new Float32Array(this.size);this.offset=0;this.gaps=0
  this.port.onmessage=e=>{
   if(e?.data?.reset){this.epoch=e.data.reset;this.offset=0;this.frames.fill(0);return}
   this.credit=Math.min(6,this.credit+1)
  }
 }
 process(inputs){
  const samples=inputs[0]?.[0]
  if(!samples)return true
  for(let i=0;i<samples.length;i++){
   this.frames[this.offset++]=samples[i]
   if(this.offset!==this.size)continue
   this.offset=0;this.seq++
   if(this.credit===0){this.gaps++;continue}
   this.credit--
   const data=this.frames
   this.port.postMessage({data,epoch:this.epoch,seq:this.seq,gaps:this.gaps,at:currentTime+(i+1-this.size)/sampleRate},[data.buffer])
   this.frames=new Float32Array(this.size)
  }
  return true
 }
}
registerProcessor('chatik-voice-31',VoiceFrames)
