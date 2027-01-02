// Mono 48 kHz -> 16 kHz. Keep the fractional render quantum across callbacks.
// Credit is returned by the renderer only on delivery. Never queue arbitrary PCM.
class VoiceFrames extends AudioWorkletProcessor{
 constructor(){
  super()
  this.credit=6;this.seq=0;this.frames=new Float32Array(960);this.offset=0;this.gaps=0
  this.port.onmessage=()=>{this.credit=Math.min(6,this.credit+1)}
 }
 process(inputs){
  const samples=inputs[0]?.[0]
  if(!samples)return true
  for(let i=0;i<samples.length;i++){
   this.frames[this.offset++]=samples[i]
   if(this.offset!==960)continue
   this.offset=0;this.seq++
   if(this.credit===0){this.gaps++;continue}
   this.credit--
   const data=this.frames
   this.port.postMessage({data,seq:this.seq,gaps:this.gaps,at:currentTime+(i+1-960)/sampleRate},[data.buffer])
   this.frames=new Float32Array(960)
  }
  return true
 }
}
registerProcessor('chatik-voice-31',VoiceFrames)
