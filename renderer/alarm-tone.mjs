// Locally synthesized neutral, bounded repeating alarm. No microphone or system volume changes.
export const MAX_RING_MS=120_000
export function createAlarmTone({Audio=globalThis.AudioContext||globalThis.webkitAudioContext,now=Date.now,onSignal=()=>{}}={}){
 let ctx=null,active=null
 async function prime(){
  if(!Audio)return false
  try{
   if(!ctx||ctx.state==='closed')ctx=new Audio()
   if(ctx.state==='running')return true
   const c=ctx
   let timer
   try{return await Promise.race([Promise.resolve(c.resume()).then(()=>c.state==='running',()=>false),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),900)})])}
   finally{clearTimeout(timer)}
  }catch{return false}
 }
 function stop(){
  const item=active;active=null
  if(!item)return
  clearTimeout(item.timer)
  try{ctx?.removeEventListener('statechange',item.stateListener)}catch{}
  try{item.gain?.gain.cancelScheduledValues(ctx?.currentTime||0);item.gain?.gain.setValueAtTime(0,ctx?.currentTime||0);item.osc?.stop()}catch{}
  try{item.osc?.disconnect();item.gain?.disconnect()}catch{}
 }
 function start({deadline,onStatus=()=>{}}){
  stop()
  const item={};active=item
  const report=state=>{if(active===item)onStatus(state)}
  const finish=()=>{if(active===item){report('ended');stop()}}
  report('starting')
  item.timer=setTimeout(finish,Math.max(0,deadline-now()))
  void prime().then(ok=>{
   if(active!==item)return
   const remaining=Math.max(0,deadline-now())/1000
   if(!remaining)return finish()
   if(!ok||ctx?.state!=='running'){report('blocked');return}
   try{
    const osc=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime+.02
    item.osc=osc;item.gain=gain;osc.type='sine';osc.frequency.setValueAtTime(740,t)
    gain.gain.setValueAtTime(0,t)
    for(let n=0;n<remaining;n+=1.55){
     for(const [offset,freq] of [[0,740],[.36,880]]){
      const a=t+n+offset,end=t+remaining
      if(a+.24>end)continue
      osc.frequency.setValueAtTime(freq,a);gain.gain.setValueAtTime(0,a)
      gain.gain.linearRampToValueAtTime(.14,a+.025)
      gain.gain.linearRampToValueAtTime(.09,a+.14)
      gain.gain.linearRampToValueAtTime(0,a+.23)
     }
    }
    osc.connect(gain);gain.connect(ctx.destination);onSignal({ctx,output:gain})
    osc.start(t);osc.stop(t+remaining);report('playing')
    item.stateListener=()=>{if(active!==item)return;if(now()>=deadline)return finish();if(ctx.state!=='running'){try{osc.disconnect();gain.disconnect()}catch{};report('blocked')}};ctx.addEventListener('statechange',item.stateListener)
   }catch{report('blocked')}
  })
  return()=>{if(active===item)stop()}
 }
 function dispose(){stop();const c=ctx;ctx=null;try{c?.close().catch(()=>{})}catch{}}
 return {prime,start,stop,dispose}
}
