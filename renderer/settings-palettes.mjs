import catalog from '../main/theme-palettes.js'
import {createElement as glyph,Palette,SlidersHorizontal,AudioLines,FolderOpen,ShieldCheck,Info,Check,X} from 'lucide'
import lottie from '../chatik-assets/node_modules/lottie-web/build/player/lottie_light.js'
import {clip} from '../chatik-assets/avatar.mjs'
import './settings-palettes.css'
const {palettes,themeChoice,themePreference}=catalog
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}
const icons={appearance:Palette,models:SlidersHorizontal,voice:AudioLines,files:FolderOpen,account:ShieldCheck,about:Info}
const icon=k=>glyph(k,{width:17,height:17,'stroke-width':1.9,'aria-hidden':true})
// Existing preferences IPC remains sole persistence authority. UI builds finite
// visual choices from the exact registry; mounting does not change the theme.
export function mountSettingsPalettes({dialog,select,onSelect=()=>select.onchange?.(),getTheme=()=>({theme:'dark',themeVariant:'default'})}){
 if(!dialog||!select)throw Error('Settings palette host is missing')
 const page=dialog.querySelector('#settingsAppearance'),content=dialog.querySelector('.settings-content'),option=select.closest('.settings-option')
 if(!page||!content||!option)return {sync(){}}
 if(dialog.querySelector('.settings-palette-gallery'))return {sync(){}}
 const current=()=>{const v=getTheme()||{};return themeChoice(v.theme,v.themeVariant)}
 const choiceButtons=new Map(),group=el('div','settings-palette-gallery');group.setAttribute('role','radiogroup');group.setAttribute('aria-label','Цветовая тема интерфейса')
 select.replaceChildren(...palettes.map(p=>{const o=el('option','',p.label);o.value=p.id;return o}));select.hidden=true;select.tabIndex=-1;select.setAttribute('aria-hidden','true')
 const oldToggle=dialog.querySelector('#settingsTheme');if(oldToggle)oldToggle.hidden=true;
 option.classList.add('settings-palette-option')
 for(const [tone,title] of [['dark','Тёмные темы'],['light','Светлые темы']]){
  const block=el('section','settings-palette-group'),head=el('h4','',title),grid=el('div','settings-palette-grid');block.append(head,grid);group.append(block)
  for(const p of palettes.filter(x=>x.tone===tone)){
   const b=el('button','settings-palette-card');b.type='button';b.dataset.palette=p.id;b.setAttribute('role','radio');b.setAttribute('aria-label',p.label+' · '+p.description);b.setAttribute('aria-checked','false');
   for(const k of ['base','side','card','soft','line','ink','muted','accent','tint'])b.style.setProperty('--sw-'+k,p[k])
   const preview=el('span','settings-palette-preview');preview.setAttribute('aria-hidden','true')
   const rail=el('span','sw-rail');rail.append(el('span','sw-logo'),el('span','sw-line'),el('span','sw-line'),el('span','sw-line'))
   const main=el('span','sw-main');const bubble=el('span','sw-bubble');bubble.append(el('span','sw-text'),el('span','sw-text'));main.append(el('span','sw-heading'),bubble,el('span','sw-action'));preview.append(rail,main)
   const info=el('span','settings-palette-meta'),name=el('strong','',p.label),desc=el('small','',p.description),ok=el('span','settings-palette-check');ok.append(icon(Check));ok.setAttribute('aria-hidden','true');info.append(name,desc);b.append(preview,info,ok);b.onclick=()=>activate(p.id);choiceButtons.set(p.id,b);grid.append(b)
  }
 }
 option.after(group);
 const background=el('label','settings-option'),motion=el('select','')
 motion.id='pixelMotion'
 for(const [key,name] of [['live','Живой'],['still','Спокойный'],['winter','Новогодний']]){
  motion.add(new Option(name,key))
 }
 motion.value=document.documentElement.dataset.pixelMotion||'live'
 background.append(el('strong','','Пиксельный фон'),motion)
 group.before(background)
 let busy=false;
 for(const b of dialog.querySelectorAll('[data-settings-tab]')){
  const i=icons[b.dataset.settingsTab];if(i&&!b.querySelector('.settings-tab-icon')){const holder=el('span','settings-tab-icon');holder.append(icon(i));b.prepend(holder)}
 }
 const close=dialog.querySelector('#closeSettings');if(close&&!close.querySelector('svg'))close.append(icon(X))
 const mascot=el('div','settings-corner-mascot');mascot.setAttribute('aria-hidden','true');dialog.append(mascot);let animation=null
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),compact=matchMedia('(max-width:680px)');
 const showMascot=()=>{if(!dialog.open||compact.matches){animation?.pause();return}if(!animation){try{animation=lottie.loadAnimation({container:mascot,renderer:'svg',animationData:clip('done'),loop:false,autoplay:false});animation.addEventListener('DOMLoaded',()=>{if(reduced.matches)animation.goToAndStop(16,true);else if(dialog.open)animation.play()})}catch{mascot.hidden=true}}else if(reduced.matches)animation.goToAndStop(16,true);else animation.goToAndPlay(0,true)}
 new MutationObserver(showMascot).observe(dialog,{attributes:true,attributeFilter:['open']});
 reduced.addEventListener('change',showMascot);compact.addEventListener('change',showMascot)
 function sync(){
  const id=current(),p=palettes.find(x=>x.id===id);select.value=id;
  for(const [key,b] of choiceButtons){b.setAttribute('aria-checked',String(key===id));b.tabIndex=key===id?0:-1;b.disabled=busy}
  const label=dialog.querySelector('#settingsThemeValue');if(label&&p)label.textContent='Выбрана: '+p.label
 }
 async function activate(id){
  if(busy||id===current()||!themePreference(id))return
  busy=true;select.value=id;for(const b of choiceButtons.values())b.disabled=true
  try{await onSelect(id)}finally{busy=false;sync();choiceButtons.get(current())?.focus({preventScroll:true})}
 }
 group.addEventListener('keydown',e=>{
  if(!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
  const list=[...choiceButtons.values()],index=list.indexOf(document.activeElement);if(index<0||busy)return;e.preventDefault();
  const next=e.key==='Home'?0:e.key==='End'?list.length-1:(index+(e.key==='ArrowRight'||e.key==='ArrowDown'?1:-1)+list.length)%list.length;list[next].focus();activate(list[next].dataset.palette)
 });
 sync();if(dialog.open)showMascot();
 return {sync}
}
