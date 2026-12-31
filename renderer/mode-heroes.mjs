// For the local mode catalog only. Runtime data is fixed, not renderer/provider input.
import lottie from '../chatik-assets/node_modules/lottie-web/build/player/lottie_light.js'
import {HERO_LOADERS,HERO_IDS} from './mode-heroes-loader.mjs'
import './mode-heroes.css'
export {HERO_IDS}
const ids=new Set(HERO_IDS)
export const MAX_ACTIVE_HEROES=6
export function heroPoster(id){return ids.has(id)?'./mode-heroes/mode-'+id+'-hero-preview.png':null}
// A renderer controller owns every animation instance and pending module load.
// Intersection callbacks are bounded and all async completions revalidate scope.
export function createModeHeroes({root,page,player=lottie,loaders=HERO_LOADERS,limit=MAX_ACTIVE_HEROES,fps=0}={}){
 const entries=new Map(),active=new Map()
 const reduced=typeof matchMedia==='function'?matchMedia('(prefers-reduced-motion: reduce)'):null
 let stopped=false,generation=0
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(changes=>{
  for(const x of changes){const e=entries.get(x.target);if(e){e.visible=x.isIntersecting&&x.intersectionRatio>=.12;if(e.visible)loadPoster(e)}}
  reconcile()
 },{root:root||null,threshold:[0,.12,.25,1]}):null
 const inView=e=>!stopped&&page?.open===true&&!document.hidden&&!reduced?.matches&&e.visible&&e.host.isConnected
 function stop(e){
  const job=active.get(e.host);if(!job)return
  active.delete(e.host);job.cancelled=true
  clearInterval(job.frameTimer)
  try{job.animation?.destroy()}catch{}
  job.stage.remove();e.host.classList.remove('mc-hero-playing')
 }
 function loadPoster(e){if(!e.posterRequested){e.posterRequested=true;e.image.src=heroPoster(e.id);if(e.image.complete&&e.image.naturalWidth>0)e.host.classList.add('mc-hero-poster-ready')}}
 function reconcile(){
  if(stopped)return
  for(const e of entries.values())if(active.has(e.host)&&!inView(e))stop(e)
  if(document.hidden||reduced?.matches||page?.open!==true)return
  for(const e of entries.values()){
   if(active.size>=Math.max(1,Math.min(MAX_ACTIVE_HEROES,Number(limit)||MAX_ACTIVE_HEROES)))break
   if(!inView(e)||active.has(e.host)||e.failed)continue
   start(e)
  }
 }
 function start(e){
  const stamp=generation,stage=document.createElement('span');stage.className='mc-hero-stage';stage.setAttribute('aria-hidden','true')
  const job={stage,animation:null,cancelled:false};active.set(e.host,job);e.host.append(stage)
  const current=()=>!job.cancelled&&generation===stamp&&entries.get(e.host)===e&&active.get(e.host)===job&&inView(e)
  const fail=()=>{if(active.get(e.host)!==job)return;e.failed=true;stop(e);reconcile()}
  Promise.resolve().then(()=>current()?loaders[e.id]():null).then(mod=>{
   if(!current()){if(active.get(e.host)===job)stop(e);return}
   const value=mod?.default??mod
   // Exact compiled vector-only source; clone because Lottie mutates animationData.
   if(!value||value.w!==512||value.h!==512||value.fr!==60||value.ip!==0||value.op!==180||value.assets?.length||!value.layers?.length||value.layers.some(x=>x.ty!==4))return fail()
   const animation=player.loadAnimation({container:stage,renderer:'svg',loop:true,autoplay:!fps,animationData:JSON.parse(JSON.stringify(value)),rendererSettings:{preserveAspectRatio:'xMidYMid meet',progressiveLoad:false}})
   job.animation=animation
   if(fps){
    const start=performance.now()
    job.frameTimer=setInterval(()=>{
     if(current()&&animation.isLoaded)animation.goToAndStop(Math.floor((performance.now()-start)*value.fr/1000)%value.op,true)
    },Math.ceil(1000/Math.max(1,Math.min(fps,30))))
   }
   const loaded=()=>{if(current())e.host.classList.add('mc-hero-playing');else if(active.get(e.host)===job)stop(e)}
   animation.addEventListener('DOMLoaded',loaded)
   animation.addEventListener('data_failed',fail);animation.addEventListener('error',fail)
   // Some Lottie builds finish initialization synchronously.
   if(animation.isLoaded===true)loaded()
  }).catch(fail)
 }
 function attach(host,id){
  if(stopped||!host||!ids.has(id)||typeof loaders[id]!=='function'||entries.has(host))return false
  host.classList.add('mc-hero-art');host.dataset.heroId=id
  const image=document.createElement('img');image.className='mc-hero-poster';image.alt='';image.setAttribute('aria-hidden','true');image.loading=fps?'eager':'lazy';image.decoding='async';image.draggable=false
  const e={host,id,image,visible:false,failed:false}
  entries.set(host,e)
  image.onload=()=>{if(entries.get(host)===e)host.classList.add('mc-hero-poster-ready')}
  image.onerror=()=>{if(entries.get(host)===e)host.classList.remove('mc-hero-poster-ready')}
  host.append(image)
  if(observer)observer.observe(host)
  if(!observer||fps)loadPoster(e)
  return true
 }
 function reset(){
  generation++;observer?.disconnect()
  for(const e of entries.values()){stop(e);e.image.onload=e.image.onerror=null}
  entries.clear()
 }
 function destroy(){if(stopped)return;reset();stopped=true;document.removeEventListener('visibilitychange',reconcile);reduced?.removeEventListener?.('change',reconcile)}
 document.addEventListener('visibilitychange',reconcile);reduced?.addEventListener?.('change',reconcile)
 return {attach,reset,destroy,activeCount:()=>active.size}
}
