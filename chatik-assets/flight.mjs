import lottie from './node_modules/lottie-web/build/player/lottie_light.js'
import scene from './launch.json'

const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(v,hi))
const ease=t=>t*t*(3-2*t)
const mix=(from,to,t)=>from+(to-from)*t
const shift=(x,y)=>'translate('+x.toFixed(2)+' '+y.toFixed(2)+')'
const rotate=(a,x=0,y=0)=>'rotate('+a.toFixed(2)+' '+x+' '+y+')'
const scale=(x,y=x)=>'scale('+x.toFixed(4)+' '+y.toFixed(4)+')'
const pulse=t=>t<=0||t>=1?0:Math.sin(t*Math.PI)
const mask=(node,show)=>{node.style.opacity=show?'1':'0'}

// Lottie owns the loop. Each additive gesture sits outside its animated
// group, so position, velocity and blink phase survive a change of state.
export function flight(button,art,fx,reduced,owner=null){
 const anim=lottie.loadAnimation({container:art,renderer:'svg',animationData:structuredClone(scene),
  loop:false,autoplay:false,rendererSettings:{focusable:false,progressiveLoad:false}})
 // The player normally rasterises the outer SVG onto a separate layer.
 const svg=art.querySelector('svg')
 svg.style.transform='none'
 // Give the antenna and its halo room above the artboard at the top of a jump.
 svg.querySelector(':scope > g[clip-path]')?.removeAttribute('clip-path')
 anim.setSubframe(true)
 anim.goToAndStop(0,true)
 const part=name=>art.querySelector('.ch-'+name)
 function wrap(name){
  const node=part(name),group=document.createElementNS('http://www.w3.org/2000/svg','g')
  node.before(group);group.append(node)
  return value=>{if(group.getAttribute('transform')!==value)group.setAttribute('transform',value)}
 }
 const hero=wrap('hero'),head=wrap('head'),eyes=wrap('gaze'),smile=wrap('smile')
 const world=wrap('cosmos'),star=wrap('wishingStar'),pool=wrap('pool'),antenna=wrap('aerial')
 const gaze=part('gaze'),mouth=part('smile'),joy=part('joy')
 let mode='idle',visible=true,raf=0,elapsed=0,last=null,reaction=-2000,miss=-2000
 let leanIn=0,ponder=0,talk=0,hold=0
 let targetX=0,targetY=0,x=0,y=0,cover=0,flying=false,laughing=false
 const talents=[['code',132,42],['draw',32,257],['play',425,376]].map(([name,cx,cy])=>({
  node:part(name),place:wrap(name),cx,cy
 }))
 function flash(fly){
  if(!flying&&fly===1)return
  talents.forEach(({node,place,cx,cy},i)=>{
   const u=clamp((fly-.085-i*.055)/.77)
   const size=ease(clamp(u*3.8))*ease(clamp((1-u)*3.1))*(1+.13*pulse((u-.14)/.32))
   mask(node,size>0)
   if(size>0)place(shift(cx,cy+18*(1-u)-11*pulse(u))+rotate((i===1?-1:1)*(22*u-14))+scale(size)+shift(-cx,-cy))
  })
 }
 const hands=[-1,1].map(side=>{
  const label=side<0?'Left':'Right',name=side<0?'waving':'holding'
  const back=part('arm'+label),front=part('front'+label)
  return {side,pose:part(name),place:wrap(name),back,front,paths:front.querySelectorAll('path')}
 })
 let wasCovered=false
 function handsPose(t,toss){
  // Drive elbows along two short arcs with wrist and shoulder as anchors.
  // Read only Lottie's local matrix, never the DOM layout in the frame loop.
  if(t===0&&!wasCovered&&!toss)return
  for(const {side,pose,place,back,front,paths} of hands){
   const left=side<0
   const lift=toss*(1-t)
   const m=pose.transform.baseVal.getItem(0).matrix
   const angle=Math.atan2(m.b,m.a)*180/Math.PI
   const px=mix(m.e+lift*(left?-13:12),left?-50:38,t)
   const py=mix(m.f-lift*(left?58:21),left?-24:-20,t)-pulse(t)*13
   const a=mix(angle-lift*(left?17:22),left?16:-19,t)
   const s=1+t*(left?.08:.2)+(left?.27:0)*lift
   place(shift(px,py)+rotate(a)+scale(s)+rotate(-angle)+shift(-m.e,-m.f))
   mask(front,t>0||lift>0)
   mask(back,t===0&&!lift)
   if(t>0||lift>0){
    const xt=px-Math.sin(a*Math.PI/180)*20*s,yt=py+Math.cos(a*Math.PI/180)*20*s
    const c1=mix(left?-91:82,side*90,t),c2=mix(left?-133-lift*22:126,side*124,t)
    const d='M'+(side*51)+' 78 C'+c1+' '+(left?112:120)+' '+c2+' '+mix((left?95:125)-lift*(left?33:18),34,t)+' '+xt+' '+yt
    for(const path of paths)path.setAttribute('d',d)
   }
  }
  wasCovered=t>0||!!toss
 }
 function paint(dt){
  const still=reduced.matches
  const to=mode==='hide'?1:0
  cover=still?to:clamp(cover+(to?1:-1)*dt/365)
  const t=ease(cover)
  const follow=still?0:1-Math.exp(-dt/105)
  x=still?0:mix(x,targetX*(1-t),follow)
  y=still?0:mix(y,targetY*(1-t),follow)
  hold=still?(mode==='hold'?1:0):mix(hold,mode==='hold'?1:0,1-Math.exp(-dt/100))
  const fly=still?1:clamp((elapsed-reaction)/960)
  const wind=pulse(fly/.13),jump=pulse((fly-.115)/.68)
  const toss=pulse((fly-.16)/.78),after=pulse((fly-.765)/.235)
  const arrive=still?1:clamp(elapsed/700)
  const wobble=Math.sin(fly*6*Math.PI)*jump
  const fail=still?1:clamp((elapsed-miss)/480)
  const shake=5*pulse(fail)*Math.sin(fail*6*Math.PI)
  const stretch=1-wind*.066+jump*.034-after*.025
  const zoom=1+.025*pulse((arrive-.1)/.8)
  anim.goToAndStop(still?0:elapsed*scene.fr/1000%scene.op,true)
  const lean=x*2+wind*3-jump*6+wobble*1.6-hold*4
  const altitude=8*pulse(arrive/.72)+wind*13-jump*28+after*6+y*2-18*hold
  hero(shift(290+x*5+shake,220+altitude)+rotate(lean)+scale(zoom/stretch,zoom*stretch)+shift(-290,-220))
  // Voice poses follow the session. No simulated amplitude or audio analyser.
  const blend=still?0:1-Math.exp(-dt/145)
  leanIn=mix(leanIn,mode==='listen'?1:0,blend)
  ponder=mix(ponder,mode==='think'?1:0,blend)
  talk=mix(talk,mode==='speak'?1:0,blend)
  head(shift(x*4,y*3+t*4-ponder*6+talk*2*Math.sin(elapsed*.011))+rotate(x*2.7-wobble*3+y*1.6-leanIn*4+ponder*6)+scale(1+.036*leanIn))
  antenna(rotate(wobble*10-x*4,9,-105))
  eyes(shift(x*12+jump*4+ponder*7,y*9-jump*2-ponder*8))
  smile(shift(x*5,y*3)+scale(1+.08*talk,1+talk*(.25+.22*Math.sin(elapsed*.022))))
  const happy=mode==='success'||fly>.12&&fly<.81
  if(happy!==laughing){
   laughing=happy
   mask(joy,happy);mask(gaze,!happy);mask(mouth,!happy)
  }
  if(t>.86)mask(gaze,false)
  else if(wasCovered&&!happy)mask(gaze,true)
  world(shift(-x*7,-y*5))
  star(shift(514-x*4+toss*12,212-y*6-toss*106+wind*8)+rotate(360*ease(clamp((fly-.16)/.78)))+
    scale(1+.15*toss-.06*wind)+shift(-514,-212))
  pool(shift(300,425)+scale(1-jump*.22+wind*.07-hold*.16)+shift(-300,-425))
  handsPose(t,Math.max(jump,hold*.68))
  flash(fly)
  flying=fly<1
 }
 function tick(now){
  const dt=last===null?0:clamp(now-last,0,55)
  last=now;elapsed+=dt
  paint(dt)
  raf=requestAnimationFrame(tick)
 }
 function sync(){
  cancelAnimationFrame(raf);last=null
  if(!visible||document.hidden)return
  if(reduced.matches)paint(0)
  else raf=requestAnimationFrame(tick)
 }
 function point(e){
  if(!visible||reduced.matches||e.pointerType==='touch')return
  const rect=button.getBoundingClientRect()
  if(!rect.width)return
  targetX=clamp((e.clientX-rect.x-rect.width*.48)/rect.width*2.65,-1,1)
  targetY=clamp((e.clientY-rect.y-rect.height*.40)/rect.height*2.65,-1,1)
 }
 function center(){targetX=targetY=0}
 function burst(){
  if(!visible||reduced.matches||document.hidden)return
  fx.replaceChildren()
  for(let n=0;n<10;n++){
   const dot=document.createElement('span')
   const a=n*2.4,r=75+n%5*13
   const dx=Math.cos(a)*r,dy=Math.sin(a)*r
   dot.style.cssText='background:'+['#ffe69c','#73ffec','#ff9461'][n%3]
   fx.append(dot)
   const run=dot.animate([
    {transform:'scale(0)',opacity:0},
    {transform:'translate('+dx*.68+'px,'+dy*.68+'px) rotate(45deg)',opacity:1,offset:.49},
    {transform:'translate('+dx+'px,'+(dy+29)+'px) rotate(95deg) scale(.1)',opacity:0}
   ],{duration:520+n*12,delay:260+n*13,fill:'both',easing:'ease-out'})
   run.onfinish=()=>dot.remove()
  }
 }
 function launch(){
  if(reduced.matches||flying)return
  reaction=elapsed;flying=true;burst()
 }
 paint(0)
 // The robot changes parents when the login form becomes active. Its old
 // intersection can be reported after the move. Use the actual owners.
 const screens=owner?[owner]:['startup','gate'].map(id=>document.getElementById(id))
 const isVisible=()=>owner?owner.open&&owner.dataset.phase!=='fallback'&&!owner.hasAttribute('data-covered'):screens.some(node=>!node.hidden)
 visible=isVisible()
 const watch=new MutationObserver(()=>{
  const shown=isVisible()
  if(visible===shown)return
  visible=shown;sync()
 })
 for(const screen of screens)watch.observe(screen,{attributes:true,attributeFilter:owner?['open','data-mini','data-phase','data-covered']:['hidden']})
 document.addEventListener('visibilitychange',sync)
 document.addEventListener('pointermove',point,{passive:true})
 document.documentElement.addEventListener('pointerleave',center)
 window.addEventListener('blur',center)
 reduced.addEventListener('change',sync)
 sync()
 return {launch,set(next){
  mode=next
  if(next==='error')miss=elapsed
  if(next==='tap'||next==='success')launch()
  if(reduced.matches)paint(0)
 }}
}
