// Scoped existing image only: one decode, RAF transforms, bounded focal zoom.
export function imageInspector(modal,img){
 if(!img||img.dataset.inspector)return
 img.dataset.inspector='true'
 const viewport=document.createElement('div'),tools=document.createElement('div'),label=document.createElement('output')
 viewport.className='inspect-stage';viewport.tabIndex=0;viewport.setAttribute('aria-label','Изображение. Колесо и жест двумя пальцами для масштаба, стрелки для перемещения.')
 tools.className='inspect-buttons';label.setAttribute('aria-label','Текущий масштаб изображения')
 img.before(tools,viewport);viewport.append(img);img.draggable=false
 let scale=1,fit=1,x=0,y=0,frame=0,observer=null,fitMode=true,ready=false
 const pointers=new Map()
 const finite=v=>Number.isFinite(v)?v:0
 function clamp(){
  const limit=(v,size,area)=>Math.sign(finite(v))*Math.min(Math.abs(finite(v)),Math.max(0,(size*scale-area)/2))
  x=limit(x,img.naturalWidth,viewport.clientWidth);y=limit(y,img.naturalHeight,viewport.clientHeight)
 }
 function draw(){
  if(!ready||!modal.open)return
  clamp()
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(!ready||!modal.open)return;img.style.transform='translate3d('+x+'px,'+y+'px,0) scale('+scale+')';label.textContent=Math.round(scale*100)+' %';viewport.dataset.zoomed=String(scale>fit+0.001)})
 }
 function measure(){
  if(!img.naturalWidth||!img.naturalHeight||!viewport.clientWidth||!viewport.clientHeight)return false
  const previous=scale;fit=Math.min(1,viewport.clientWidth/img.naturalWidth,viewport.clientHeight/img.naturalHeight)
  if(fitMode){x=y=0;scale=fit}else{scale=Math.min(maxScale(),Math.max(fit,scale));if(previous>0&&scale!==previous){x*=scale/previous;y*=scale/previous}}
  ready=true;draw();return true
 }
 const maxScale=()=>Math.max(1,Math.min(12,32768/Math.max(1,img.naturalWidth,img.naturalHeight)))
 function reset(){fitMode=true;x=y=0;measure()}
 function zoom(s,px=0,py=0){
  if(!ready)return
  const next=Math.min(maxScale(),Math.max(fit,s)),ratio=next/scale
  if(!Number.isFinite(ratio))return
  x=px-(px-x)*ratio;y=py-(py-y)*ratio;scale=next;fitMode=next<=fit+0.0001
  if(fitMode){x=y=0;scale=fit}draw()
 }
 function local(px,py){const r=viewport.getBoundingClientRect();return [px-r.left-r.width/2,py-r.top-r.height/2]}
 function button(text,title,fn){const b=document.createElement('button');b.type='button';b.textContent=text;b.title=title;b.setAttribute('aria-label',title);b.onclick=fn;tools.append(b)}
 button('−','Уменьшить',()=>zoom(scale/1.3));tools.append(label);button('+','Увеличить',()=>zoom(scale*1.3));button('1:1','Исходный размер',()=>zoom(1));button('Вписать','Сбросить масштаб',reset)
 viewport.onwheel=e=>{if(!ready)return;e.preventDefault();const [px,py]=local(e.clientX,e.clientY),delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?viewport.clientHeight:1);zoom(scale*Math.exp(-Math.max(-240,Math.min(240,delta))*.0025),px,py)}
 viewport.ondblclick=e=>{if(!ready)return;const [px,py]=local(e.clientX,e.clientY);if(fitMode)zoom(fit<.999?1:Math.min(2,maxScale()),px,py);else reset()}
 function pair(){const a=[...pointers.values()];if(a.length!==2)return null;return {x:(a[0].x+a[1].x)/2,y:(a[0].y+a[1].y)/2,d:Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)}}
 viewport.onpointerdown=e=>{if(!ready||e.button!==0||pointers.size>=2)return;try{viewport.setPointerCapture(e.pointerId)}catch{return}pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});viewport.dataset.dragging='true';viewport.focus({preventScroll:true})}
 viewport.onpointermove=e=>{
  const before=pointers.get(e.pointerId);if(!before||!ready||!viewport.hasPointerCapture(e.pointerId))return
  const previous=pair();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});const current=pair()
  if(previous&&current&&previous.d>2&&current.d>2){x+=current.x-previous.x;y+=current.y-previous.y;const [px,py]=local(current.x,current.y);zoom(scale*current.d/previous.d,px,py)}
  else if(pointers.size===1){x+=e.clientX-before.x;y+=e.clientY-before.y;draw()}
 }
 const finishPointer=e=>{pointers.delete(e.pointerId);try{if(viewport.hasPointerCapture(e.pointerId))viewport.releasePointerCapture(e.pointerId)}catch{};if(!pointers.size)delete viewport.dataset.dragging}
 viewport.onpointerup=finishPointer;viewport.onpointercancel=finishPointer;viewport.onlostpointercapture=finishPointer
 modal.addEventListener('keydown',e=>{
  if(!modal.open||!ready||e.ctrlKey||e.altKey||e.metaKey||!viewport.contains(e.target)&&!tools.contains(e.target))return
  const actions={'+':()=>zoom(scale*1.3),'=':()=>zoom(scale*1.3),'-':()=>zoom(scale/1.3),'0':reset,'1':()=>zoom(1),ArrowRight:()=>{x-=32;draw()},ArrowLeft:()=>{x+=32;draw()},ArrowDown:()=>{y-=32;draw()},ArrowUp:()=>{y+=32;draw()}}
  if(Object.hasOwn(actions,e.key)){e.preventDefault();e.stopPropagation();actions[e.key]()}
 })
 function begin(){if(!modal.open||!img.naturalWidth)return;reset();observer?.disconnect();if(typeof ResizeObserver==='function'){observer=new ResizeObserver(()=>measure());observer.observe(viewport)}}
 img.addEventListener('load',begin)
 // Cached image may complete before dialog.showModal(); do not reset on resize.
 const opened=new MutationObserver(()=>{if(modal.open&&!ready)begin()});opened.observe(modal,{attributes:true,attributeFilter:['open']})
 modal.addEventListener('close',()=>{for(const id of pointers.keys())try{if(viewport.hasPointerCapture(id))viewport.releasePointerCapture(id)}catch{};pointers.clear();delete viewport.dataset.dragging;observer?.disconnect();observer=null;ready=false;fitMode=true;if(frame)cancelAnimationFrame(frame);frame=0;img.style.transform='';img.removeAttribute('src')})
}
