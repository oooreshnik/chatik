// Independent decorative effects. One deterministic field / clock is shared
// by the startup screen, gate and work surfaces. No account data or network.
import './ambience.css'

export const PITCH=8
const coarseStep=4
const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v))
const lerp=(a,b,t)=>a+(b-a)*t
const smooth=x=>x*x*(3-2*x)
export const motionMode=value=>['still','winter'].includes(value)?value:'live'
// Frequencies in radians per second. Interpolate the actual wave amplitudes
// so that changing a tool mid-frame cannot jump the phase of a crest.
export function rasterWave(x,y,t,read,write,reply){
 const crest=n=>{const s=clamp(1-Math.abs(n));return s*s}
 return read*crest(Math.sin(y*.011-t*.86+x*.0016))
  +write*crest(Math.sin(x*.008-t*.91+y*.005))
  +reply*crest(Math.sin(y*.008+t*1.04+Math.sin(x*.009)))
}
function hash(x,y,seed){
 let h=Math.imul(x,0x27d4eb2d)^Math.imul(y,0x165667b1)^seed
 h=Math.imul(h^(h>>>16),0x7feb352d);h=Math.imul(h^(h>>>15),0x846ca68b)
 return ((h^(h>>>16))>>>0)/4294967295
}
function noise(x,y,seed){
 const ix=Math.floor(x),iy=Math.floor(y),fx=smooth(x-ix),fy=smooth(y-iy)
 return lerp(lerp(hash(ix,iy,seed),hash(ix+1,iy,seed),fx),
             lerp(hash(ix,iy+1,seed),hash(ix+1,iy+1,seed),fx),fy)
}
export function sampleRasterAlpha(x,y,t){
 // Broad islands travel slowly in different directions. Their edges dissolve
 // into smaller neighboring islands while physical LED positions never move.
 const v=.57*noise((x+t*17)/157,(y-t*11)/157,104729)
        +.28*noise((x+t*8)/76,(y+t*13)/76,65537)
        +.15*noise((x-t*12)/39,(y+t*6)/39,79649)
 return smooth(clamp((v-.35)/.34))
}

// Chat-scoped decorative states. Unknown provider status never implies a fake step.
// Tint follows the tool. Overall brightness follows the selected turn in CSS.
const palettes=Object.freeze({
 idle:[100,209,204,0,0,0],running:[34,137,255,.13,.06,.02],
 thinking:[54,147,242,.12,.06,.025],reading:[75,172,226,.13,.06,.025],
 editing:[37,186,174,.17,.07,.035],tool:[81,147,237,.15,.07,.03],
 approval:[219,171,91,.15,.08,.012],waiting:[168,170,213,.10,.10,.01],
 responding:[61,187,209,.17,.055,.025],checking:[83,181,196,.12,.065,.018],
 completed:[48,184,147,.15,.045,.02],cancelled:[119,151,179,.07,.07,0],
 error:[201,126,97,.14,.08,0],preparing:[73,147,226,.10,.07,.01]
})
const waitingStates=new Set(['approval','waiting','permission','awaiting-approval','awaiting_confirmation','ask'])
const terminalStates=new Set(['completed','cancelled','error'])
export const ambienceStatus=status=>Object.hasOwn(palettes,status)&&status!=='idle'?status:waitingStates.has(status)?'approval':'running'
const palette=status=>palettes[status]||palettes.idle
// Pure interpolation in seconds. No second animation loop or timer.
export function createAmbienceTransition(){
 const vector=status=>[...palette(status),Number(['reading','checking'].includes(status)),Number(['editing','tool','running'].includes(status)),Number(status==='responding')]
 let from=vector('idle'),to=[...from],started=0,duration=.6,target='idle'
 const sample=t=>{const f=duration===0?1:smooth(clamp((t-started)/duration));return from.map((v,i)=>lerp(v,to[i],f))}
 return {set(status,t,snap=false){status=Object.hasOwn(palettes,status)?status:'idle';if(status===target&&!snap)return
   from=sample(t);to=vector(status);started=t;duration=snap?0:.6;target=status},
  sample,get target(){return target}}
}

// Exact chat/root scope, idempotent terminal events, no late events after lock.
// Legacy global mode is retained until workspace explicitly selects a chat.
export function createActivityTracker(changed=()=>{},now=Date.now){
 const turns=new Map(),finished=new Set();let locked=false,last='',selection,terminal=null
 function scopeOf(v){return typeof v?.chatId==='string'&&v.chatId&&typeof v?.root==='string'&&v.root?{chatId:v.chatId,root:v.root}:null}
 const equal=(a,b)=>a===b||!!(a&&b&&a.chatId===b.chatId&&a.root===b.root)
 function selected(r){return selection===undefined||selection===null&&r.local||!!(selection&&equal(selection,r.scope))}
 function snapshot(){
  const visible=[...turns.values()].filter(selected)
  const waiting=visible.length>0&&visible.every(r=>waitingStates.has(r.status))
  const state=visible.length?((waiting?'approval':visible.at(-1).status)||'running')
    :terminal&&terminal.until>now()?terminal.status:'idle'
  return {count:visible.length,waiting,state,scoped:selection!==undefined}
 }
 function update(){
  if(terminal&&terminal.until<=now())terminal=null
  const v=snapshot(),sig=[v.count,v.waiting,v.state,v.scoped].join(':')
  if(sig!==last){last=sig;changed(v.count,v.waiting,v.state,v)}
 }
 function set(id,phase,status='running',scope=null,local=false){
  if(locked||typeof id!=='string'||!id)return
  const r=turns.get(id)
  if(phase==='start'){
   if(r||finished.has(id))return
   const next={scope,local,status:ambienceStatus(status)}
   turns.set(id,next)
   if(selected(next))terminal=null
  }else if(!r||!equal(r.scope,scope)||r.local!==local)return
  else if(phase==='status')r.status=ambienceStatus(status)
  else if(phase==='end'){
   turns.delete(id);finished.add(id);if(finished.size>256)finished.delete(finished.values().next().value)
   if(selection&&selected(r)&&terminalStates.has(status))terminal={status,until:now()+1300}
  }
  update()
 }
 return {set:(id,phase,status)=>set(id,phase,status,null,true),
  selectChat(v){const next=scopeOf(v);if(selection!==undefined&&equal(selection,next))return
   selection=next;terminal=null;update()},
  refresh:update,snapshot,
  event(e){
   if(e?.kind==='locked'){locked=true;turns.clear();terminal=null;update();return}
   if(e?.kind==='agent-work')set(e.turnId,e.phase,e.status,scopeOf(e),false)
  },clear(){turns.clear();terminal=null;update()},
  get count(){return turns.size},get waiting(){return snapshot().waiting}}
}

let signal=null,localCounter=0
// Room and lab requests have existing isolated provider commands, not the
// normal workspace turn broadcast. Pair their actual IPC request in finally.
export async function withAgentAmbience(kind,fn){
 const id='local:'+kind+':'+(++localCounter)
 signal?.set(id,'start')
 try{return await fn()}finally{signal?.set(id,'end')}
}

let instance=null
export function mountAmbience({api}={}){
 if(instance)return instance
 const hosts=['startup','gate','code','rail'].map(id=>document.getElementById(id)).filter(Boolean)
 if(!hosts.length)return null
 const media=matchMedia('(prefers-reduced-motion: reduce)'),root=document.documentElement
 const preference='chatik.pixelMotion.v1'
 let mode='live',pulse=null
 try{mode=motionMode(localStorage.getItem(preference))}catch{}
 root.dataset.pixelMotion=mode
 const still=()=>media.matches||mode==='still'
 const layout=document.querySelector('.layout')
 const glow=document.createElement('div')
 glow.className='ambienceGlow';glow.setAttribute('aria-hidden','true')
 glow.dataset.active='false';glow.dataset.waiting='false'
 ;(layout||document.body).append(glow)
 let visualTarget='idle',visualScoped=false,visualChanged=()=>{}
 glow.dataset.state='idle';glow.dataset.scoped='false'
 const tracker=createActivityTracker((n,waiting,status,v)=>{
  glow.dataset.active=String(n>0);glow.dataset.waiting=String(waiting)
  glow.dataset.activeCount=String(n);glow.dataset.state=status
  glow.dataset.scoped=String(v.scoped);visualScoped=v.scoped
  if(layout)layout.dataset.ambience=n?(waiting?'waiting':'working'):'idle'
  visualTarget=status
  if(status==='completed'&&!still())pulse={x:innerWidth*.5,y:innerHeight*.72,start:time}
  visualChanged()
 })
 signal=tracker
 api?.event?.(e=>tracker.event(e))
 const surfaces=hosts.map(host=>{
  const canvas=document.createElement('canvas')
  canvas.className='ambienceRaster';canvas.setAttribute('aria-hidden','true');canvas.dataset.surface=host.id
  host.prepend(canvas)
  const ctx=canvas.getContext('2d',{alpha:true})
  return {host,canvas,ctx,visible:false,rect:null,pattern:null}
 })
 const field=document.createElement('canvas'),fieldCtx=field.getContext('2d',{alpha:true})
 const dot=document.createElement('canvas'),dotCtx=dot.getContext('2d',{alpha:true})
 if(!fieldCtx||!dotCtx||!surfaces.some(s=>s.ctx)){
  // CSS first-paint dots remain as a quiet fallback if Canvas is unavailable.
  return instance={tracker,selectChat:v=>tracker.selectChat(v),dispose(){tracker.clear();glow.remove()},state:()=>({running:false,frames:0,selected:tracker.snapshot()})}
 }
 let scale=1,pitch=8,cols=1,rows=1,nx=1,ny=1,values,pixels,raf=0,frames=0,time=0,last=null,lastDraw=0,dirty=true,disposed=false
 const targets=new Set(hosts),visual=createAmbienceTransition()
 let intro=false,flowTime=0,rate=1
 function measure(){
  dirty=false
  const w=Math.max(1,window.innerWidth),h=Math.max(1,window.innerHeight)
  // 4 megapixel ceiling prevents high-DPI multi-monitor memory/CPU spikes.
  const nextScale=Math.min(2,window.devicePixelRatio||1,Math.sqrt(4_000_000/(w*h)))
  const nextPitch=Math.max(3,Math.round(PITCH*nextScale))
  const nextCols=Math.ceil(w*nextScale/nextPitch)+2,nextRows=Math.ceil(h*nextScale/nextPitch)+2
  if(nextPitch!==pitch||nextCols!==cols||nextRows!==rows||!pixels){
   scale=nextScale;pitch=nextPitch;cols=nextCols;rows=nextRows
   nx=Math.ceil(cols/coarseStep)+1;ny=Math.ceil(rows/coarseStep)+1
   values=new Float32Array(nx*ny)
   field.width=cols;field.height=rows;pixels=fieldCtx.createImageData(cols,rows)
   for(let p=0;p<pixels.data.length;p+=4)pixels.data[p]=pixels.data[p+1]=pixels.data[p+2]=255
   dot.width=dot.height=pitch
   // A compact circular point, diameter ~1.15 CSS px at any DPI.
   const radius=Math.max(.56,scale*.64)
   const middle=Math.floor(pitch/2)+.5
   dotCtx.fillStyle='#fff';dotCtx.beginPath();dotCtx.arc(middle,middle,radius,0,Math.PI*2);dotCtx.fill()
   for(const s of surfaces)s.pattern=null
  }else scale=nextScale
  const covered=surfaces.some(s=>s.host.id==='startup'&&!s.host.hidden)
  for(const s of surfaces){
   const {host,canvas,ctx}=s
   if(covered&&host.id!=='startup'){s.visible=false;canvas.hidden=true;continue}
   const rect=host.getBoundingClientRect()
   s.visible=!!(ctx&&rect.width>0&&rect.height>0&&host.getClientRects().length&&!host.hidden)
   if(!s.visible){canvas.hidden=true;continue}
   canvas.hidden=false
   const left=rect.left+host.clientLeft,top=rect.top+host.clientTop
   const width=host.clientWidth,height=host.clientHeight
   // Absolute inside its opaque surface; account for container scroll, not
   // chat content scroll. The grid phase always uses viewport coordinates.
   canvas.style.left=host.scrollLeft+'px';canvas.style.top=host.scrollTop+'px'
   canvas.style.width=width+'px';canvas.style.height=height+'px'
   const bw=Math.max(1,Math.round(width*scale)),bh=Math.max(1,Math.round(height*scale))
   if(canvas.width!==bw||canvas.height!==bh){canvas.width=bw;canvas.height=bh;s.pattern=null}
   s.rect={left:Math.round(left*scale),top:Math.round(top*scale),width:bw,height:bh}
   if(!s.pattern)s.pattern=ctx.createPattern(dot,'repeat')
  }
  intro=surfaces.some(s=>s.visible&&(s.host.id==='startup'||s.host.id==='gate'))
 }
 function updateField(t,read,write,reply){
  const step=pitch/scale*coarseStep
  const age=pulse?time-pulse.start:2
  if(age>1.45)pulse=null
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
   const px=x*step,py=y*step
   let light=sampleRasterAlpha(px,py,t)
   if(intro){
    // A diagonal glint travels through the existing islands of light.
    const crest=Math.sin(px*.009+py*.005+Math.sin(py*.012+t*.5)-t*.94)
    light=.76*light+.54*clamp((crest-.58)/.42)
   }else if(read||write||reply)light+=.74*rasterWave(px,py,(t+time)*.5,read,write,reply)
   if(pulse){
    const distance=Math.hypot(px-pulse.x,py-pulse.y)
    light+=clamp(1-Math.abs(distance-age*255)/64)*(1-age/1.45)
   }
   values[y*nx+x]=clamp(light)
  }
  const out=pixels.data
  // Colour once per column at grid resolution, before scaling to the window.
  if(intro){
   for(let x=0;x<cols;x++){
    const hue=x/cols*5+.9*Math.sin(t*.62)
    const r=136+49*Math.sin(hue),g=220+35*Math.cos(hue),b=232-23*Math.cos(hue)
    for(let k=x*4;k<out.length;k+=cols*4){out[k]=r;out[k+1]=g;out[k+2]=b}
   }
  }
  for(let y=0;y<rows;y++){
   const j=Math.floor(y/coarseStep),fy=y/coarseStep-j
   for(let x=0;x<cols;x++){
    const i=Math.floor(x/coarseStep),fx=x/coarseStep-i,k=j*nx+i
    out[(y*cols+x)*4+3]=Math.round(255*lerp(lerp(values[k],values[k+1],fx),lerp(values[k+nx],values[k+nx+1],fx),fy))
   }
  }
  fieldCtx.putImageData(pixels,0,0)
 }
 function draw(){
  if(disposed)return
  if(dirty)measure()
  tracker.refresh()
  const quiet=still()
  visual.set(visualScoped&&!(quiet&&terminalStates.has(visualTarget))?visualTarget:'idle',time,quiet)
  const [r,g,b,mix,dim,wave,read,write,reply]=visual.sample(time),tint=[r,g,b]
  glow.style.setProperty('--ambience-accent',tint.map(Math.round).join(','))
  updateField(flowTime,quiet?0:read,quiet?0:write,quiet?0:reply)
  for(const s of surfaces){
   if(!s.visible||!s.pattern)continue
   const {ctx,rect,host}=s,{left,top,width,height}=rect
   ctx.globalCompositeOperation='copy';ctx.imageSmoothingEnabled=false
   ctx.drawImage(field,-left,-top,cols*pitch,rows*pitch)
   ctx.globalCompositeOperation='destination-in'
   ctx.save();ctx.translate(-left,-top);ctx.fillStyle=s.pattern;ctx.fillRect(left,top,width,height);ctx.restore()
   const light=document.body.dataset.theme==='light'
   const launch=host.id==='startup'||host.id==='gate'
   if(host.id==='code'&&visualScoped){
    const base=light?[60,87,110]:[195,238,237]
    // Gentle breathing only reduces the original raster alpha. With
    // reduced-motion, hue is a static low-contrast hint; no pulse remains.
    const breath=quiet?0:wave*(.5+.5*Math.sin(time*1.6))
    const colour=base.map((v,i)=>Math.round(lerp(v,tint[i],mix)))
    ctx.fillStyle='rgba('+colour.join(',')+','+clamp(1-dim-breath).toFixed(3)+')'
   }else ctx.fillStyle=light?'#3c576e':'#c3eeed'
   if(!launch){ctx.globalCompositeOperation='source-in';ctx.fillRect(0,0,width,height)}
   ctx.globalCompositeOperation='source-over'
   if((launch||host.id==='code')&&!quiet){
    // Sparse highlights follow fixed grid nodes. Snow shares this clock.
    const winter=!launch&&mode==='winter',count=Math.min(96,Math.ceil(width*height/(scale*scale*(launch?11000:14000))))
    const centre=Math.floor(pitch/2)+.5
    for(let i=0;i<count;i++){
     const a=hash(i,1,71),b=hash(i,2,47),speed=hash(i,3,33)
     const x=Math.floor((left+a*width)/pitch)*pitch+centre-left
     const y=winter?(height*b+time*scale*(9+speed*15))%height:Math.floor((top+b*height)/pitch)*pitch+centre-top
     const energy=.5+.5*Math.sin(flowTime*(.8+speed*.6)+a*47)
     if(launch){
      const shine=energy**4
      if(shine<.08)continue
      const arm=scale*(1+shine*(2+3*speed))
      ctx.globalAlpha=.12+.88*shine
      ctx.fillStyle=i%4===0?'#abafff':i%3===0?'#7bffed':'#e3fcff'
      ctx.fillRect(x-arm,y-scale*.5,2*arm,scale)
      ctx.fillRect(x-scale*.5,y-arm,scale,2*arm)
      continue
     }
     const size=scale*(winter?2.8:1.2+1.6*energy)
     ctx.globalAlpha=(winter?.62:.17+.74*energy*energy)*(1-.48*Math.sin(a*Math.PI))
     ctx.fillStyle=light?'#00786e':winter?'#f0fcff':'#55f9d5'
     ctx.fillRect(x-size/2,y-size/2,size,size)
    }
    ctx.globalAlpha=1
   }
  }
  frames++
 }
 function tick(now){
  raf=0
  if(disposed||document.hidden||still()){last=null;return}
  if(last===null)last=now
  // Exclude background time, cap stalled frame delta; no phase jump on resume.
  const dt=Math.min(.075,Math.max(0,(now-last)/1000));last=now
  // Integrate speed separately so pulses, status fades and snow keep real time.
  const target=intro?1.8:layout?.dataset.ambience==='working'?2.45:1
  rate=lerp(rate,target,1-Math.exp(-dt*5))
  time+=dt;flowTime+=dt*rate
  const fps=intro?18:visualTarget==='idle'&&!pulse&&mode!=='winter'?12:24
  if(dirty||now-lastDraw>=1000/fps){draw();lastDraw=now}
  if(!raf)raf=requestAnimationFrame(tick)
 }
 function reflow(){
  dirty=true
  if(disposed||document.hidden)return
  if(still()){if(raf)cancelAnimationFrame(raf);raf=0;last=null;draw()}
  else if(!raf)raf=requestAnimationFrame(tick)
 }
 function sync(){
  pulse=null
  glow.dataset.documentHidden=String(document.hidden)
  if(raf)cancelAnimationFrame(raf);raf=0;last=null;lastDraw=0
  if(disposed||document.hidden)return
  dirty=true;draw()
  if(!still()&&!raf)raf=requestAnimationFrame(tick)
 }
 // A state change is visible even in a static reduced-motion frame,
 // and no new rendering work is scheduled while hidden.
 visualChanged=()=>{if(still()){if(!document.hidden&&!disposed)queueMicrotask(()=>{if(!document.hidden&&!disposed)draw()})}else if(!disposed&&!document.hidden&&!raf)raf=requestAnimationFrame(tick)}
 const resize=new ResizeObserver(reflow)
 for(const h of hosts)resize.observe(h)
 // The outgoing screen and incoming screen share a phase. Draw the new
 // owner before the next paint instead of waiting for a later RAF, especially
 // when the renderer is briefly occluded by an activation transition.
 const changes=new MutationObserver(()=>{
  dirty=true
  if(disposed||document.hidden)return
  draw()
  if(!still()&&!raf)raf=requestAnimationFrame(tick)
 })
 for(const h of [...hosts,layout,document.body].filter(Boolean))changes.observe(h,{attributes:true,attributeFilter:['hidden','class','data-theme']})
 const onScroll=e=>{if(targets.has(e.target))reflow()}
 window.addEventListener('resize',reflow,{passive:true});document.addEventListener('scroll',onScroll,{passive:true,capture:true})
 document.addEventListener('visibilitychange',sync);media.addEventListener('change',sync)
 function changeMode(e){
  if(e.target.id!=='pixelMotion')return
  mode=motionMode(e.target.value);root.dataset.pixelMotion=mode
  try{localStorage.setItem(preference,mode)}catch{}
  sync()
 }
 function ripple(e){
  if(!still()&&e.button===0&&e.target.closest?.('#code,#brandVoiceOpen,#helloRobot')){
   pulse={x:e.clientX,y:e.clientY,start:time}
  }
 }
 document.addEventListener('change',changeMode)
 document.addEventListener('pointerdown',ripple,{passive:true})
 function dispose(){
  disposed=true;if(raf)cancelAnimationFrame(raf);raf=0
  document.removeEventListener('change',changeMode)
  document.removeEventListener('pointerdown',ripple)
  resize.disconnect();changes.disconnect();window.removeEventListener('resize',reflow);document.removeEventListener('scroll',onScroll,true);document.removeEventListener('visibilitychange',sync);media.removeEventListener('change',sync)
  tracker.clear();glow.remove();for(const s of surfaces)s.canvas.remove();root.classList.remove('ambienceReady')
  if(layout)delete layout.dataset.ambience
  if(signal===tracker)signal=null
  instance=null
 }
 window.addEventListener('pagehide',dispose,{once:true})
 // First paint has an immediate CSS fallback. Draw one nonempty field before
 // hiding it; the existing launch poster/Lottie never waits for this frame.
 sync();root.classList.add('ambienceReady')
 instance={tracker,selectChat:v=>tracker.selectChat(v),dispose,state:()=>({running:!!raf,frames,time,rate,flowTime,active:tracker.count,selected:tracker.snapshot(),visual:visual.sample(time),pitch:pitch/scale,screenCount:surfaces.filter(s=>s.visible).length})}
 return instance
}
