'use strict'
// Main-only bounded completed M5 PTT input. Device PCM is Float32 (not renderer
// PCM), exact mono 16 kHz, complete 20 ms frames, accepted only once.
const {FRAME_SAMPLES,MIN_FRAMES,MAX_FRAMES}=require('./m5-pcm-ingress')
const PIPE_FIELDS=['profileId','projectId','chatId','deviceSession','consumerSession','routeEpoch']
const MAX_SAMPLES=MAX_FRAMES*FRAME_SAMPLES,MIN_SAMPLES=MIN_FRAMES*FRAME_SAMPLES
const ID=/^[A-Za-z0-9._:-]{1,256}$/
const validId=v=>typeof v==='string'&&ID.test(v)
function pinDeviceInput(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||!PIPE_FIELDS.every(k=>validId(v[k]))||typeof v.root!=='string'||!v.root||v.root.length>4096||v.root.includes('\0'))return null
 for(const k of ['selectionEpoch','windowId'])if(v[k]!==undefined&&!validId(v[k]))return null
 return Object.freeze(Object.fromEntries([...PIPE_FIELDS,'root',...['selectionEpoch','windowId'].filter(k=>v[k]!==undefined)].map(k=>[k,v[k]])))
}
const samePipe=(a,b)=>!!a&&!!b&&PIPE_FIELDS.every(k=>validId(a[k])&&a[k]===b[k])
const sameDevice=(a,b)=>samePipe(a,b)&&typeof a.root==='string'&&a.root===b.root&&(a.selectionEpoch??null)===(b.selectionEpoch??null)&&(a.windowId??null)===(b.windowId??null)
// The private device transport is profile-scoped dashboard, while the
// independently captured Live binding is the actual project/chat/root.
// Dashboard IDs never become authority for a chat.
const transportMatches=(a,b)=>samePipe(a,b)||!!a&&!!b&&b.projectId==='dashboard'&&b.chatId==='dashboard'&&b.consumerSession==='dashboard'&&
 ['profileId','deviceSession','consumerSession','routeEpoch'].every(k=>validId(a[k])&&a[k]===b[k])

function inputSource(v){
 if(v===undefined||v==='pc')return 'pc'
 if(v==='m5')return 'm5'
 throw Error('Invalid Live input source')
}
function samplesOf(pcm){
 if(!(pcm instanceof ArrayBuffer)||pcm.byteLength<MIN_SAMPLES*4||pcm.byteLength>MAX_SAMPLES*4||pcm.byteLength%(FRAME_SAMPLES*4)!==0)return null
 try{
  const a=new Float32Array(pcm)
  for(const sample of a)if(!Number.isFinite(sample)||sample< -1||sample>1)return null
  return a
 }catch{return null}
}
// m5-pcm-ingress divides signed PCM16 by 32768, so this preserves the
// original signed values exactly (including -32768 and +32767).
function packPCM16(samples,offset,count){
 const b=Buffer.alloc(count*2)
 for(let i=0;i<count;i++)b.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(samples[offset+i]*32768))),i*2)
 return b
}
function wipePCM(pcm){
 try{if(pcm instanceof ArrayBuffer&&pcm.byteLength<=MAX_SAMPLES*4)new Uint8Array(pcm).fill(0)}catch{}
}
module.exports={pinDeviceInput,samePipe,sameDevice,transportMatches,inputSource,samplesOf,packPCM16,wipePCM,MAX_SAMPLES}
