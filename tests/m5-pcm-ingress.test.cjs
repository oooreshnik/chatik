'use strict'
const {test}=require('node:test'),a=require('assert/strict')
const {createM5DictationWindow,FRAME_BYTES,FRAME_SAMPLES,MAX_FRAMES}=require('../main/m5-pcm-ingress')
const {validatePCM}=require('../main/voice')
const frame=()=>{const q=Buffer.alloc(FRAME_BYTES);q.writeInt16LE(-32768,0);q.writeInt16LE(32767,2);q.writeInt16LE(-16384,4);return q}
test('real existing voice.validatePCM accepts a confirmed minimum utterance, correct int16 conversion',()=>{
 const w=createM5DictationWindow({authorized:()=>true,maxFrames:5})
 for(let i=0;i<5;i++)a.equal(w.push(frame()),true)
 const out=w.finish({releaseConfirmed:true});a.equal(out.byteLength,5*FRAME_SAMPLES*4);a.equal(validatePCM(out),out)
 const samples=new Float32Array(out);a.equal(samples[0],-1);a.equal(samples[1],32767/32768);a.equal(samples[2],-0.5);a.equal(samples[3],0)
 a.equal(w.finish({releaseConfirmed:true}),null);a.equal(w.push(frame()),false);a.deepEqual(w.status(),{frames:0,ended:true})
})
test('default deny, permission revoked during stream or before release, missing release all fail closed',()=>{
 a.equal(createM5DictationWindow().push(frame()),false)
 let yes=true,w=createM5DictationWindow({authorized:()=>yes})
 a.equal(w.push(frame()),true);yes=false;a.equal(w.push(frame()),false)
 yes=true;a.equal(w.push(frame()),false);a.equal(w.finish({releaseConfirmed:true}),null)
 w=createM5DictationWindow({authorized:()=>yes});for(let i=0;i<5;i++)a.equal(w.push(frame()),true)
 yes=false;a.equal(w.finish({releaseConfirmed:true}),null)
 yes=true;w=createM5DictationWindow({authorized:()=>yes});for(let i=0;i<5;i++)w.push(frame());a.equal(w.finish(),null)
})
test('no silent truncation/partial utterance on malformed frame, too short, overflow, or abort',()=>{
 for(const bad of [Buffer.alloc(639),Buffer.alloc(641),new Uint8Array(640),null]){
  const w=createM5DictationWindow({authorized:()=>true});a.equal(w.push(bad),false);a.equal(w.finish({releaseConfirmed:true}),null)
 }
 let w=createM5DictationWindow({authorized:()=>true,maxFrames:5})
 for(let i=0;i<4;i++)w.push(frame());a.equal(w.finish({releaseConfirmed:true}),null)
 w=createM5DictationWindow({authorized:()=>true,maxFrames:5});for(let i=0;i<5;i++)w.push(frame());a.equal(w.push(frame()),false);a.equal(w.finish({releaseConfirmed:true}),null)
 w=createM5DictationWindow({authorized:()=>true});for(let i=0;i<5;i++)w.push(frame());w.abort();a.equal(w.finish({releaseConfirmed:true}),null)
 a.throws(()=>createM5DictationWindow({maxFrames:MAX_FRAMES+1}),/Invalid/)
})
test('max 90 seconds exactly matches TinyASR validator, no real worker/transcription',()=>{
 const w=createM5DictationWindow({authorized:()=>true}),q=Buffer.alloc(640)
 for(let i=0;i<MAX_FRAMES;i++)a.equal(w.push(q),true)
 const out=w.finish({releaseConfirmed:true});a.equal(out.byteLength,90*16000*4);a.equal(validatePCM(out),out)
})
