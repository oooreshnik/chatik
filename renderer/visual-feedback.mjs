// Visual feedback belongs only to a currently authorised raster result, never the app chrome or a remote page.
const LIMIT=12, MAX_SOURCE=2500000, MAX_PIXELS=25000000;
const clamp=n=>Math.max(0,Math.min(1,Number(n)||0));
const safePoint=p=>({x:clamp(p?.x),y:clamp(p?.y)});
const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n};
const button=(text,action)=>{const b=node('button','',text);b.type='button';b.onclick=action;return b};
export function scopeKey(s){return s&&['profileId','projectId','chatId','root','epoch'].every(k=>typeof s[k]==='string'&&s[k])?JSON.stringify([s.profileId,s.projectId,s.chatId,s.root,s.epoch]):''}
export function normalizeMark(kind,start,end,note=''){
 if(!['rect','arrow'].includes(kind))return null;
 const a=safePoint(start),b=safePoint(end);
 if(kind==='rect'&&(Math.abs(a.x-b.x)<.006||Math.abs(a.y-b.y)<.006)||kind==='arrow'&&Math.hypot(a.x-b.x,a.y-b.y)<.012)return null;
 return {kind,a,b,note:String(note).slice(0,500)};
}
export function cropBounds(marks){
 if(!marks.length)return {x:0,y:0,w:1,h:1};
 let x=Math.min(...marks.flatMap(m=>[m.a.x,m.b.x])),y=Math.min(...marks.flatMap(m=>[m.a.y,m.b.y])),r=Math.max(...marks.flatMap(m=>[m.a.x,m.b.x])),b=Math.max(...marks.flatMap(m=>[m.a.y,m.b.y]));
 // Give every region surrounding visual context and keep a useful minimum.
 const px=Math.max(.055,(.15-(r-x))/2),py=Math.max(.055,(.15-(b-y))/2);
 x=clamp(x-px);y=clamp(y-py);r=clamp(r+px);b=clamp(b+py);
 return {x,y,w:r-x,h:b-y};
}
export function decodeRaster(data){
 const m=typeof data==='string'&&/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(data);
 if(!m||m[2].length>Math.ceil(MAX_SOURCE/3)*4+4)throw Error('Нужен локальный PNG, JPEG или WebP до 2,5 МБ.');
 const raw=Uint8Array.from(atob(m[2]),c=>c.charCodeAt(0));
 if(!raw.byteLength||raw.byteLength>MAX_SOURCE)throw Error('Изображение слишком большое.');
 return {raw,mime:m[1]};
}
export async function rasterHash(data){const {raw}=decodeRaster(data);return [...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(x=>x.toString(16).padStart(2,'0')).join('')}
const svg=(tag,attrs={})=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n};
function points(m,w,h,ox=0,oy=0){return {ax:(m.a.x-ox)*w,ay:(m.a.y-oy)*h,bx:(m.b.x-ox)*w,by:(m.b.y-oy)*h}}
function drawMark(ctx,m,n,w,h,ox,oy){
 const {ax,ay,bx,by}=points(m,w,h,ox,oy),sz=Math.max(9,Math.min(19,w/80));
 ctx.save();ctx.strokeStyle='#ffcb53';ctx.lineWidth=Math.max(3,sz/4);ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();
 if(m.kind==='rect')ctx.rect(Math.min(ax,bx),Math.min(ay,by),Math.abs(ax-bx),Math.abs(ay-by));
 else{ctx.moveTo(ax,ay);ctx.lineTo(bx,by);const t=Math.atan2(by-ay,bx-ax),a=sz*1.25;ctx.moveTo(bx-a*Math.cos(t-.52),by-a*Math.sin(t-.52));ctx.lineTo(bx,by);ctx.lineTo(bx-a*Math.cos(t+.52),by-a*Math.sin(t+.52))}
 ctx.stroke();ctx.fillStyle='#ffcb53';ctx.beginPath();ctx.arc(ax,ay,sz,0,Math.PI*2);ctx.fill();ctx.fillStyle='#162326';ctx.font='bold '+sz+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(n),ax,ay);ctx.restore();
}
export async function cropPng(data,marks){
 const {raw,mime}=decodeRaster(data),bitmap=await createImageBitmap(new Blob([raw],{type:mime}));
 try{
  if(!bitmap.width||!bitmap.height||bitmap.width>8192||bitmap.height>8192||bitmap.width*bitmap.height>MAX_PIXELS)throw Error('Слишком большое разрешение.');
  const b=cropBounds(marks),x=Math.floor(b.x*bitmap.width),y=Math.floor(b.y*bitmap.height),sw=Math.max(1,Math.min(bitmap.width-x,Math.ceil(b.w*bitmap.width))),sh=Math.max(1,Math.min(bitmap.height-y,Math.ceil(b.h*bitmap.height)));
  const scale=Math.min(1,1600/sw,1200/sh),c=document.createElement('canvas');c.width=Math.max(1,Math.round(sw*scale));c.height=Math.max(1,Math.round(sh*scale));const ctx=c.getContext('2d');
  if(!ctx)throw Error('Не удалось создать изображение.');
  ctx.drawImage(bitmap,x,y,sw,sh,0,0,c.width,c.height);
  marks.forEach((m,i)=>drawMark(ctx,m,i+1,bitmap.width*c.width/sw,bitmap.height*c.height/sh,x/bitmap.width,y/bitmap.height));
  const blob=await new Promise(r=>c.toBlob(r,'image/png'));if(!blob||blob.size>5000000)throw Error('Фрагмент превышает 5 МБ.');
  return await blob.arrayBuffer();
 }finally{bitmap.close()}
}
export function feedbackDraft(rel,hash,marks){
 const fmt=p=>Math.round(p.x*1000)/10+'%, '+Math.round(p.y*1000)/10+'%';
 return 'Визуальная правка результата: '+rel+'\nВерсия исходного изображения (SHA-256): '+hash+'\nКоординаты отмечены относительно полного изображения (x, y от левого верхнего угла). Во вложении — фрагмент с номерами, не новая версия исходника.\n'+marks.map((m,i)=>(i+1)+'. '+(m.kind==='rect'?'Область':'Стрелка')+' '+fmt(m.a)+' → '+fmt(m.b)+' — '+(m.note.trim()||'Уточни желаемую правку со мной.')).join('\n')+'\nНе меняй исходные файлы до явного выполнения поручения. Сверь указанную версию результата.';
}
export function mountVisualFeedback({port,toolbar,scope,canDraft,commit,readRaster,notify=()=>{}}){
 let source=null,active=false,marks=[],selected=-1,kind='rect',start=null,hover=null,kbd={x:.5,y:.5},seq=0,busy=false;
 const launch=button('Правка кликом',()=>open());launch.className='vf-launch';launch.hidden=true;launch.title='Отметить область на открытом результате';
 toolbar.append(launch);
 const panel=node('section','vf-panel');panel.hidden=true;panel.setAttribute('aria-label','Визуальная правка результата');
 const bar=node('div','vf-bar'),identity=node('div','vf-identity'),title=node('strong','','Правка кликом'),fileLabel=node('small','vf-file'),hint=node('small','vf-hint','Проведи рамку или стрелку по изображению. Стрелки клавиатуры — курсор, Enter — начало/конец.');
 identity.append(title,fileLabel);bar.append(identity);
 const close=button('×',()=>closePanel());close.title='Закрыть визуальную правку';close.setAttribute('aria-label',close.title);bar.append(close);
 const tools=node('div','vf-tools'),rect=button('Рамка',()=>choose('rect')),arrow=button('Стрелка',()=>choose('arrow')),undo=button('Убрать',()=>removeSelected());rect.setAttribute('aria-pressed','true');arrow.setAttribute('aria-pressed','false');
 tools.append(rect,arrow,undo);
 const viewport=node('div','vf-viewport'),surface=node('div','vf-surface');surface.tabIndex=0;surface.setAttribute('role','application');surface.setAttribute('aria-label','Отметки результата. Стрелки перемещают курсор, Enter начинает или завершает отметку, Escape отменяет.');
 const img=node('img','vf-image');img.alt='Открытый локальный результат';img.draggable=false;
 const overlay=svg('svg',{class:'vf-overlay',viewBox:'0 0 1000 1000',preserveAspectRatio:'none','aria-hidden':'true'});surface.append(img,overlay);viewport.append(surface);
 const controls=node('div','vf-controls'),list=node('div','vf-mark-list'),note=node('textarea','vf-note');note.maxLength=500;note.placeholder='Что изменить в выбранной области?';note.setAttribute('aria-label','Комментарий к выбранной отметке');
 const status=node('div','vf-message');status.setAttribute('role','status');
 const submit=button('В черновик с фрагментом',()=>submitDraft());submit.className='vf-commit';controls.append(list,note,status,submit);
 panel.append(bar,tools,hint,viewport,controls);port.append(panel);
 const resize=new ResizeObserver(()=>fit());resize.observe(viewport);
 function choose(k){kind=k;start=null;hover=null;rect.setAttribute('aria-pressed',String(k==='rect'));arrow.setAttribute('aria-pressed',String(k==='arrow'));render();surface.focus()}
 const current=()=>source&&scopeKey(source.scope)===scopeKey(scope());
 function fit(){if(!active||!img.naturalWidth)return;const w=viewport.clientWidth-12,h=viewport.clientHeight-12;if(w<1||h<1)return;const f=Math.min(w/img.naturalWidth,h/img.naturalHeight,1);surface.style.width=Math.floor(img.naturalWidth*f)+'px';surface.style.height=Math.floor(img.naturalHeight*f)+'px'}
 img.onload=fit;
 function sync(){if(source&&!current()){clear();return false}if(source)launch.disabled=!canDraft();return !!source}
 function clear(){++seq;active=false;source=null;marks=[];selected=-1;start=hover=null;panel.hidden=true;launch.hidden=true;img.removeAttribute('src');overlay.replaceChildren();busy=false}
 function closePanel(focus=true){active=false;panel.hidden=true;marks=[];selected=-1;start=hover=null;img.removeAttribute('src');if(focus)launch.focus()}
 async function setSource({rel,data}){
  clear();const capture=scope(),key=scopeKey(capture);if(!key||!(/\.(png|jpe?g|webp)$/i.test(rel)))return;
  const n=seq;
  try{const hash=await rasterHash(data);if(n!==seq||key!==scopeKey(scope()))return;source={rel,data,hash,scope:capture};launch.hidden=false;sync()}catch{}
 }
 function open(){if(!sync()||!canDraft())return;active=true;marks=[];selected=-1;img.src=source.data;fileLabel.textContent=source.rel+' · '+source.hash.slice(0,10);fileLabel.title=source.rel+' · SHA-256 '+source.hash;panel.hidden=false;status.textContent='';render();fit();surface.focus()}
 const coord=e=>{const r=surface.getBoundingClientRect();return safePoint({x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height})};
 function add(a,b){if(marks.length>=LIMIT){status.textContent='До 12 отметок.';return}const m=normalizeMark(kind,a,b);if(!m)return;marks.push(m);selected=marks.length-1;status.textContent='';render();note.focus()}
 surface.onpointerdown=e=>{if(e.button!==0||busy||!sync())return;e.preventDefault();surface.setPointerCapture(e.pointerId);start=coord(e);hover=start;render()};
 surface.onpointermove=e=>{if(start){hover=coord(e);renderOverlay()}};
 surface.onpointerup=e=>{if(!start)return;const a=start;start=hover=null;add(a,coord(e));render()};
 surface.onpointercancel=()=>{start=hover=null;render()};
 surface.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter','Escape'].includes(e.key))return;e.preventDefault();
  if(e.key==='Escape'){start=hover=null;render();return}
  if(e.key==='Enter'){if(start){const a=start;start=hover=null;add(a,kbd)}else{start={...kbd};hover={...kbd}}render();return}
  const step=e.shiftKey?.005:.025;kbd=safePoint({x:kbd.x+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),y:kbd.y+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0)});if(start)hover=kbd;renderOverlay();
 }
 function removeSelected(){if(selected<0||busy)return;marks.splice(selected,1);selected=Math.min(selected,marks.length-1);render();surface.focus()}
 note.oninput=()=>{if(selected>=0)marks[selected].note=note.value.slice(0,500)};
 function renderOverlay(){
  overlay.replaceChildren();
  const draw=(m,i,selected)=>{const {ax,ay,bx,by}=points(m,1000,1000),stroke=selected?'#70f7dd':'#ffce65',common={fill:'none',stroke,'stroke-width':selected?3:2.5,'vector-effect':'non-scaling-stroke','stroke-linecap':'round','stroke-linejoin':'round'};
   if(m.kind==='rect')overlay.append(svg('rect',{x:Math.min(ax,bx),y:Math.min(ay,by),width:Math.abs(ax-bx),height:Math.abs(ay-by),...common}));
   else{const t=Math.atan2(by-ay,bx-ax),l=32;overlay.append(svg('path',{d:'M'+ax+' '+ay+' L'+bx+' '+by+' M'+(bx-l*Math.cos(t-.55))+' '+(by-l*Math.sin(t-.55))+' L'+bx+' '+by+' L'+(bx-l*Math.cos(t+.55))+' '+(by-l*Math.sin(t+.55)),...common}))}
   if(i>=0){overlay.append(svg('circle',{cx:ax,cy:ay,r:18,fill:stroke}));const n=svg('text',{x:ax,y:ay+6,fill:'#081f24','text-anchor':'middle','font-size':20,'font-weight':800});n.textContent=String(i+1);overlay.append(n)}
  };
  marks.forEach((m,i)=>draw(m,i,i===selected));
  if(start&&hover)draw({kind,a:start,b:hover},-1,true);
  if(document.activeElement===surface)overlay.append(svg('circle',{cx:kbd.x*1000,cy:kbd.y*1000,r:10,fill:'none',stroke:'#fff','stroke-width':2,'vector-effect':'non-scaling-stroke'}))
 }
 surface.onfocus=surface.onblur=renderOverlay;
 function render(){renderOverlay();list.replaceChildren(...marks.map((m,i)=>{const b=button(String(i+1)+' · '+(m.kind==='rect'?'Рамка':'Стрелка'),()=>{selected=i;render();note.focus()});b.setAttribute('aria-pressed',String(i===selected));return b}));if(selected>=0){note.value=marks[selected].note;note.disabled=busy}else{note.value='';note.disabled=true}undo.disabled=busy||selected<0;submit.disabled=busy||!marks.length||!canDraft();rect.disabled=arrow.disabled=busy}
 async function submitDraft(){
  if(busy||!marks.length||!canDraft()||!current())return;const capture=source,items=marks.map(m=>({...m,a:{...m.a},b:{...m.b}})),generation=seq;busy=true;render();status.textContent='Проверяю версию и готовлю фрагмент…';
  const still=()=>generation===seq&&source===capture&&current()&&canDraft();
  try{
   const fresh=await readRaster(capture.rel,capture.scope);if(!still())return;
   if(await rasterHash(fresh)!==capture.hash){if(still())status.textContent='Исходник изменился. Обнови предпросмотр и поставь отметки заново.';return}
   const bytes=await cropPng(capture.data,items);if(!still())return;
   const result=await commit({scope:capture.scope,rel:capture.rel,hash:capture.hash,bytes,draft:feedbackDraft(capture.rel,capture.hash,items)});
   if(generation!==seq||source!==capture||!current())return;if(result===false)throw Error('Черновик не изменён.');notify('Отметки и фрагмент добавлены в черновик. Отправка только вручную.');closePanel(false);
  }catch(e){if(still())status.textContent=String(e?.message||'Не удалось подготовить черновик.').slice(0,180)}finally{if(generation===seq){busy=false;render()}}
 }
 return {setSource,clear,sync};
}
