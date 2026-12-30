import lottie from './node_modules/lottie-web/build/player/lottie_light.js'
import scene from './robot.json'
import './avatar.css'
const labels={wait:'Жду ответ',think:'Думаю',write:'Пишу код',text:'Отвечаю',read:'Читаю файл',search:'Ищу',shell:'Выполняю команду',ask:'Жду разрешения',done:'Готово',error:'Ошибка',stop:'Остановлено'}
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const K=k=>({a:0,k})
function keys(rows){return {a:1,k:rows.map(([t,...s])=>({t,s,i:{x:[.58],y:[1]},o:{x:[.29],y:[0]}}))}}
const light=[.48,1,.9],ink=[.01,.14,.19]
function stroke(v,c=light,w=7){
 const z=v.map(()=>[0,0])
 return [{ty:'sh',ks:K({v:v.map(p=>p.slice()),i:z,o:v.map(()=>[0,0]),c:false})},{ty:'st',c:K(c),o:K(100),w:K(w),lc:2,lj:2}]
}
function group(it){return {ty:'gr',it:[...it,{ty:'tr',p:K([0,0]),a:K([0,0]),r:K(0),s:K([100,100]),o:K(100)}]}}
const circle=(x,y,r,c)=>group([{ty:'el',p:K([x,y]),s:K([r*2,r*2])},{ty:'fl',c:K(c),o:K(100),r:1}])
const marks={
 write:[[[-7,-9],[-17,0],[-7,9]],[[7,-9],[17,0],[7,9]]],
 read:[[[-10,-13],[10,-13],[10,13],[-10,13],[-10,-13]],[[-4,-4],[4,-4]],[[-4,4],[1,4]]],
 search:[[[-3,-13],[4,-10],[6,-3],[3,4],[-4,6],[-11,3],[-13,-4],[-10,-11],[-3,-13]],[[4,4],[14,14]]],
 shell:[[[-14,-10],[-4,0],[-14,10]],[[2,10],[14,10]]],
 done:[[[-14,0],[-4,10],[15,-11]]],error:[[[-10,-10],[10,10]],[[10,-10],[-10,10]]],
 ask:[[[0,-14],[0,2]],[[0,11],[0,12]]],stop:[[[-6,-10],[-6,10]],[[6,-10],[6,10]]],
 text:[[[-12,-7],[12,-7]],[[-12,6],[4,6]]]
}
export function clip(state){
 const layers=structuredClone(scene.layers.filter(x=>['Look up','Spring','Helmet','Eyes'].includes(x.nm)))
 const root=layers.find(x=>x.nm==='Look up')
 delete root.parent
 const happy=state==='done',sad=state==='error'||state==='stop',fast=['write','shell','text'].includes(state)
 const angle=sad?10:state==='search'?-13:state==='ask'?12:-6
 const y=sad?151:happy?149:159
 root.ks.a=K([937,161,0])
 root.ks.p=keys([[0,119,y,0],[6,119,y+5,0],[14,119,y-(happy?18:7),0],[23,119,y+2,0],[32,119,y,0],[57,119,y-5,0],[90,119,y,0]])
 root.ks.r=keys([[0,0],[7,3],[16,angle],[27,angle*.5],[49,angle],[74,-2],[90,0]])
 root.ks.s=keys([[0,100,100,100],[6,104,94,100],[14,97,106,100],[21,102,98,100],[30,100,100,100]])
 const antenna=layers.find(x=>x.nm==='Spring')
 antenna.ks.r=keys([[0,0],[8,-8],[16,14],[23,-9],[31,4],[43,0],[90,0]])
 for(const l of layers.filter(x=>x.nm==='Eyes')){
  const [x,b]=l.ks.a.k
  const dx=state==='search'||state==='read'?11:fast?-5:4,dy=fast||sad?5:-5
  l.ks.p=keys([[0,x,b,0],[12,x+dx,b+dy,0],[32,x+dx,b+dy,0],[38,x-dx,b+dy,0],[64,x-dx,b+dy,0],[72,x,b,0],[90,x,b,0]])
  l.ks.s=keys([[0,100,100,100],[24,100,100,100],[27,110,8,100],[30,100,100,100],[90,100,100,100]])
 }
 const color=state==='error'?[1,.49,.35]:state==='ask'?[1,.81,.36]:light
 const badge=(id,x,y,shapes,s)=>({nm:'Status',ty:4,ind:500+id,ip:0,op:90,st:0,sr:1,ks:{a:K([0,0,0]),p:K([x,y,0]),r:K(0),o:K(100),s:keys(s.map(([t,a])=>[t,a,a,100]))},shapes})
 if(state==='think'){
  for(let i=0;i<3;i++)layers.unshift(badge(i,157+i*22,80-i*6,[circle(0,0,8+i,color),circle(0,0,11+i,ink)],[[0,75],[12+i*7,125],[24+i*7,75],[90,75]]))
 }else{
  layers.unshift(badge(1,182,201,[...marks[state].map(v=>group(stroke(v,ink,6))),circle(0,0,27,color),circle(0,0,31,ink)],[[0,90],[10,120],[18,96],[26,100],[90,90]]))
 }
 return {...scene,__complete:false,w:240,h:240,op:90,layers}
}
export const toolState=value=>({Read:'read',Write:'write',Edit:'write',MultiEdit:'write',Bash:'shell',Grep:'search',Glob:'search',WebFetch:'search',WebSearch:'search'})[String(value).split(/\s/)[0]]||'think'
export function avatar(host){
 const box=document.createElement('span'),art=document.createElement('span'),label=document.createElement('span')
 box.className='chatikActor';art.setAttribute('aria-hidden','true');label.setAttribute('role','status')
 box.append(art,label);host.prepend(box)
 let player,state,visible=false,finished=false
 function sync(){if(!player)return
  if(reduced.matches)player.goToAndStop(16,true)
  else if(visible&&!document.hidden)player.play()
  else player.pause()
 }
 const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()})
 observer.observe(box);document.addEventListener('visibilitychange',sync);reduced.addEventListener('change',sync)
 function dispose(){observer.disconnect();document.removeEventListener('visibilitychange',sync);reduced.removeEventListener('change',sync);player?.destroy();player=null;box.remove()}
 function show(next){
  if(state===next||finished)return
  state=next;label.textContent=labels[state];box.dataset.state=state
  finished=['done','error','stop'].includes(state)
  player?.destroy()
  player=lottie.loadAnimation({container:art,renderer:'svg',animationData:clip(state==='wait'?'think':state),autoplay:false,loop:!finished})
  sync()
  if(finished)setTimeout(dispose,3100)
 }
 return {show,dispose}
}


