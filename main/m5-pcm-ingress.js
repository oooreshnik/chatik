'use strict'
// A pure, bounded in-memory PCM16LE->Float32 window for a future, explicitly
// armed Chatik-only device source. No microphone, renderer, file, provider,
// bridge, task, process, network or audio playback side effect.
const FRAME_BYTES=640, FRAME_SAMPLES=320, MIN_FRAMES=5, MAX_FRAMES=4500
function createM5DictationWindow({authorized=()=>false,maxFrames=MAX_FRAMES}={}){
 if(typeof authorized!=='function'||!Number.isInteger(maxFrames)||maxFrames<MIN_FRAMES||maxFrames>MAX_FRAMES)throw Error('Invalid scoped PCM window')
 let frames=0,ended=false,buffer=null
 function allowed(){try{return authorized()===true}catch{return false}}
 function wipe(){buffer?.fill(0);buffer=null;frames=0}
 function abort(){ended=true;wipe()}
 function push(frame){
  if(ended||!allowed()||!Buffer.isBuffer(frame)||frame.length!==FRAME_BYTES||frames>=maxFrames){abort();return false}
  buffer??=new Float32Array(maxFrames*FRAME_SAMPLES)
  const offset=frames*FRAME_SAMPLES
  for(let i=0;i<FRAME_SAMPLES;i++)buffer[offset+i]=frame.readInt16LE(i*2)/32768
  frames++;return true
 }
 function finish({releaseConfirmed=false}={}){
  // Transport disconnect/timeout/aborted PTT cannot become transcribed text.
  if(ended||releaseConfirmed!==true||!allowed()||frames<MIN_FRAMES){abort();return null}
  const out=buffer.slice(0,frames*FRAME_SAMPLES).buffer
  abort();return out
 }
 function status(){return Object.freeze({frames,ended})}
 return Object.freeze({push,finish,abort,status})
}
module.exports={FRAME_BYTES,FRAME_SAMPLES,MIN_FRAMES,MAX_FRAMES,createM5DictationWindow}
