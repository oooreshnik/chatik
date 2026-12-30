// Original vector props, authored in the existing 180-frame Lottie timeline.
const game=[[[-5,-10],[-14,-10],[-18,-6],[-22,10],[-18,14],[-9,7],[9,7],[18,14],[22,10],[18,-6],[14,-10],[-5,-10]],[[-13,-2],[-5,-2]],[[-9,-6],[-9,2]],[[7,0],[7,1]],[[12,-4],[12,-3]]]
const slides=[[[-19,-14],[19,-14],[19,10],[-19,10],[-19,-14]],[[0,10],[0,17]],[[-9,18],[9,18]],[[-11,3],[-4,-4],[2,1],[10,-7]]]
const pen=[[[-15,15],[-12,4],[9,-17],[17,-9],[-4,12],[-15,15]],[[4,-12],[12,-4]],[[0,16],[18,16]]]
const page=[[[-14,-17],[7,-17],[15,-9],[15,17],[-14,17],[-14,-17]],[[6,-16],[6,-8],[13,-8]],[[-7,-1],[7,-1]],[[-7,6],[3,6]]]
const code=[[[-12,-10],[-22,0],[-12,10]],[[12,-10],[22,0],[12,10]],[[5,-16],[-5,16]]]
const play=[[[-11,-15],[14,0],[-11,15],[-11,-15]]]
const K=k=>({a:0,k})
function property(rows){return {a:1,k:rows.map(([t,...s])=>({t,s,i:{x:[.57],y:[1]},o:{x:[.24],y:[0]}}))}}
export function orbit(scene){
 for(const layer of scene.layers.filter(l=>l.nm==='Syntax')){
  const [x,y]=layer.ks.a.k
  const right=x>900
  layer.cl=right?'orbitAmber':'orbitMint'
  layer.shapes=(right?[slides,pen,play]:[game,page,code]).map((symbol,i)=>{
   const start=i*60+(right?4:0)
   const phase=[[start-5,0,79,-20],[start+4,100,153,5],[start+10,100,138,0],[start+48,100,138,0],[start+55,0,79,18]]
   return {ty:'gr',it:[
    ...symbol.map(v=>({ty:'sh',ks:K({v,i:v.map(()=>[0,0]),o:v.map(()=>[0,0]),c:false})})),
    {ty:'st',c:K(right?[1,.7,.39]:[.48,1,.88]),o:K(100),w:K(4),lc:2,lj:2},
    {ty:'tr',p:K([x,y]),a:K([0,0]),o:property(phase.map(([t,o])=>[t,o])),r:property(phase.map(([t,,,r])=>[t,r])),s:property(phase.map(([t,,s])=>[t,s,s]))}
   ]}
  })
 }
 return scene
}
export function depart(){
 const art=document.querySelector('#welcome .horizon')
 if(!art?.offsetWidth||matchMedia('(prefers-reduced-motion: reduce)').matches)return
 const {x,y,width,height}=art.getBoundingClientRect()
 const ghost=art.cloneNode(true)
 ghost.className='farewell'
 Object.assign(ghost.style,{position:'fixed',pointerEvents:'none',left:x+'px',top:y+'px',width:width+'px',height:height+'px',zIndex:12})
 document.body.append(ghost)
 const input=document.querySelector('#inputArea'),from=input.getBoundingClientRect()
 requestAnimationFrame(()=>{
  const to=document.querySelector('#messages .assistant:last-child .chatikActor')?.getBoundingClientRect()
  const dx=to?to.x+18-x-width/2:0,dy=to?to.y+18-y-height/2:-80
  ghost.animate([{transform:'scale(1)'},{transform:'translateY(-9px) scale(1.045)',offset:.23},{transform:'translate('+dx+'px,'+dy+'px) scale(.16)',opacity:0}],{duration:420,easing:'cubic-bezier(.3,0,.2,1)',fill:'forwards'}).finished.then(()=>ghost.remove())
  const target=input.getBoundingClientRect()
  input.animate([{transform:'translateY('+(from.top-target.top)+'px)'},{transform:'none'}],{duration:320,easing:'cubic-bezier(.2,.8,.25,1)'})
  document.querySelector('#messages').animate([{opacity:0,transform:'translateY(12px)'},{opacity:1,transform:'none'}],{duration:260,delay:125,fill:'backwards'})
 })
}
