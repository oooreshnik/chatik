import lottie from '../chatik-assets/node_modules/lottie-web/build/player/lottie_light.js'
import orbit from './profile-orbit.json'
import forge from './profile-forge.json'
import spark from './profile-spark.json'
export const motions=Object.freeze({orbit,forge,spark})
export function mascotAnimation(id,color){
 const base=motions[id];if(!base||!/^#[0-9a-f]{6}$/i.test(color))throw Error('Invalid mascot')
 const data=JSON.parse(JSON.stringify(base)),rgba=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255).concat(1)
 for(const layer of data.layers)for(const group of layer.shapes)for(const shape of group.it)if(shape.nm==='Accent'&&(shape.ty==='fl'||shape.ty==='st'))shape.c.k=rgba.slice()
 return data
}
export function animateProfileMascot(mark,id,color){
 if(!mark||!mark.isConnected||typeof matchMedia!=='function'||matchMedia('(prefers-reduced-motion: reduce)').matches)return ()=>{}
 const svg=mark.querySelector('svg'),stage=document.createElement('span')
 stage.className='pa-motion-player';stage.setAttribute('aria-hidden','true');stage.style.cssText='display:block;width:100%;height:100%;position:absolute;inset:0'
 mark.style.position='relative';mark.append(stage)
 let animation,disposed=false
 const restore=()=>{if(disposed)return;disposed=true;document.removeEventListener('visibilitychange',visibility);try{animation?.destroy()}catch{}stage.remove();if(svg)svg.style.removeProperty('visibility')}
 function visibility(){if(!animation||disposed)return;document.hidden?animation.pause():animation.play()}
 try{
  animation=lottie.loadAnimation({container:stage,renderer:'svg',loop:true,autoplay:!document.hidden,animationData:mascotAnimation(id,color),rendererSettings:{preserveAspectRatio:'xMidYMid meet'}})
  animation.addEventListener('DOMLoaded',()=>{if(!disposed&&svg)svg.style.visibility='hidden'})
  animation.addEventListener('data_failed',restore);animation.addEventListener('error',restore)
  document.addEventListener('visibilitychange',visibility)
 }catch{restore()}
 return restore
}
