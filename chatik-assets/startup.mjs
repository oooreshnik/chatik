import '../renderer/startup.css'

const pause=ms=>new Promise(r=>setTimeout(r,ms))
export function startup(welcome){
 const $=id=>document.getElementById(id)
 const splash=$('startup'),robot=$('helloRobot'),status=$('startupStatus')
 const gate=$('gate'),layout=document.querySelector('.layout')
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 let slowTimer,started
 // Both destinations stay inert until validation and boot have settled.
 function begin(){
  started=performance.now()
  document.documentElement.classList.add('startupPending')
  gate.inert=layout.inert=true
  splash.hidden=false
  splash.dataset.phase='checking'
  splash.setAttribute('aria-busy','true')
  status.textContent='Проверяю подписку…'
  if(robot.parentNode!==$('startupSlot'))$('startupSlot').append(robot)
  welcome.reset()
  clearTimeout(slowTimer)
  slowTimer=setTimeout(()=>{
   status.textContent='Проверка занимает чуть больше времени…'
   splash.dataset.phase='slow'
  },5500)
 }
 function preparing(){
  clearTimeout(slowTimer)
  if(!splash.hidden)status.textContent='Открываю рабочее пространство…'
 }
 function arrive(before){
  $('greetSlot').append(robot)
  if(reduced.matches)return
  const to=robot.getBoundingClientRect()
  if(!to.width||!before.width)return
  const duration=620,easing='cubic-bezier(.23,.82,.22,1)'
  // Keep the same SVG, including orbit phase, even on a failed verification.
  const transform='translate('+(before.x-to.x)+'px,'+(before.y-to.y)+'px) scale('+(before.width/to.width)+')'
  robot.animate([{transform,transformOrigin:'0 0'},{transform:'none',transformOrigin:'0 0'}],{duration,easing})
  gate.querySelector('.gateBody').animate([{opacity:0,transform:'translateX(42px)'},{opacity:1,transform:'none'}],{duration:480,delay:125,fill:'backwards',easing})
  gate.querySelector('.giftCaption').animate([{opacity:0,transform:'translateY(12px)'},{opacity:1,transform:'none'}],{duration:370,delay:185,fill:'backwards',easing})
 }
 async function finish(entered){
  clearTimeout(slowTimer)
  const wait=reduced.matches?0:Math.max(0,660-(performance.now()-started))
  if(wait)await pause(wait)
  splash.setAttribute('aria-busy','false')
  if(entered){
   status.textContent='Готово к работе!'
   splash.dataset.phase='ready'
   welcome.launch()
   if(!reduced.matches)await pause(380)
  }
  const rect=robot.getBoundingClientRect()
  splash.hidden=true
  document.documentElement.classList.remove('startupPending')
  gate.inert=layout.inert=false
  if(!entered)arrive(rect)
 }
 return {begin,preparing,finish}
}
