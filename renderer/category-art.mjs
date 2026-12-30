import lottie from '../chatik-assets/node_modules/lottie-web/build/player/lottie_light.js'

// Two-tone paths in a shared 64 px coordinate system. Negative space stays transparent.
const drawings={
 general:[[[12,16],[42,16],[42,50],[12,50],[12,16]],[[20,27],[32,27]],[[20,36],[28,36]],[[40,10],[44,18],[53,22],[44,26],[40,34],[36,26],[27,22],[36,18],[40,10]]],
 development:[[[21,20],[9,32],[21,44]],[[43,20],[55,32],[43,44]],[[37,13],[27,51]]],
 design:[[[14,44],[14,20],[36,12],[50,26],[42,48],[18,50]],[[14,50],[30,34]],[[30,34],[28,28],[33,24],[39,30],[35,35],[30,34]]],
 media:[[[9,16],[55,16],[55,48],[9,48],[9,16]],[[9,24],[55,24]],[[26,30],[38,36],[26,42],[26,30]]],
 education:[[[8,25],[32,13],[56,25],[32,37],[8,25]],[[55,26],[55,42]],[[17,31],[17,43],[32,50],[47,43],[47,31]]],
 business:[[[11,48],[11,15]],[[11,48],[54,48]],[[20,38],[31,26],[39,32],[52,17]],[[41,17],[52,17],[52,28]]],
 life:[[[12,51],[15,26],[26,14],[42,11],[53,11],[51,30],[44,42],[33,48],[12,51]],[[12,51],[40,24]],[[26,37],[26,28]]]
}
const constant=k=>({a:0,k})
export function categoryArt(id){
 const paths=drawings[id]
 if(!Array.isArray(paths))return null
 const host=document.createElement('span')
 host.className='mc-symbol'
 host.setAttribute('aria-hidden','true')
 const layers=paths.map((v,index)=>{
  // Lottie converts incoming and outgoing handles to absolute coordinates in place.
  const handles=()=>v.map(()=>[0,0])
  return {ty:4,ind:index+1,ip:0,op:19,st:0,sr:1,
   ks:{o:constant(100),p:constant([32,32,0]),a:constant([32,32,0]),s:constant([100,100,100]),
    r:{a:1,k:[0,-9,4,0].map((r,i)=>({t:i*6,s:[r],i:{x:[.6],y:[1]},o:{x:[.4],y:[0]}}))}},
   shapes:[{ty:'sh',ks:constant({v,i:handles(),o:handles(),c:false})},
    {ty:'st',c:constant(index===paths.length-1?[1,.72,.26,1]:[.22,.91,.84,1]),w:constant(4),o:constant(100),lc:2,lj:2}]}
 })
 const anim=lottie.loadAnimation({container:host,renderer:'svg',loop:false,autoplay:false,
  animationData:{v:'5.12.2',fr:48,ip:0,op:19,w:64,h:64,assets:[],layers}})
 return {host,destroy:()=>anim.destroy(),play:()=>{
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&anim.isPaused)anim.goToAndPlay(0,true)
 }}
}
