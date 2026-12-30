import catalog from '../main/theme-palettes.js'
import {animateProfileMascot} from './profile-mascot-motion.mjs'
import './profile-appearance.css'
// Isolated 1.8.7 draft. Shared contract: closed enums and explicit theme selection.
export const MASCOTS=Object.freeze([
 {id:'orbit',name:'Орбита',caption:'Круглый шлем, кольцо и спутник',accent:'mint'},
 {id:'forge',name:'Фордж',caption:'Гранёный корпус, очки и боковые модули',accent:'amber'},
 {id:'spark',name:'Искра',caption:'Мягкий трапециевидный корпус, звезда и антенна',accent:'violet'}
])
export const ACCENTS=Object.freeze([
 {id:'mint',name:'Мята',color:'#58f3cd',light:'#007664'},
 {id:'ice',name:'Лёд',color:'#94bfff',light:'#245eab'},
 {id:'amber',name:'Янтарь',color:'#ffc184',light:'#a34c1b'},
 {id:'violet',name:'Аметист',color:'#daabff',light:'#7450b0'},
 {id:'rose',name:'Розовый',color:'#ff91b9',light:'#a93769'}
])
export const THEMES=Object.freeze(catalog.palettes.map(p=>Object.freeze({...p,name:p.label})))
const ids=items=>new Set(items.map(x=>x.id))
const mascots=ids(MASCOTS),accents=ids(ACCENTS),themes=ids(THEMES)
export const DEFAULT_IDENTITY=Object.freeze({version:1,mascot:'orbit',accent:'mint',theme:'dark'})
export function validateName(value){
 if(typeof value!=='string'||!value.trim()||value.trim().length>60||/[\x00-\x1f\x7f]/.test(value))throw Error('Название профиля: от 1 до 60 символов.')
 return value.trim()
}
export function normalizeIdentity(value,{legacy=false}={}){
 if(value==null&&legacy)return null // null means preserve all existing 1.8.6 visuals, not a migration
 if(!value||typeof value!=='object'||Array.isArray(value)||value.version!==1||
   !mascots.has(value.mascot)||!accents.has(value.accent)||!themes.has(value.theme)||
   Object.keys(value).some(k=>!['version','mascot','accent','theme'].includes(k)))throw Error('Некорректный образ профиля.')
 return {version:1,mascot:value.mascot,accent:value.accent,theme:value.theme}
}
export function themePrefs(value){
 const identity=normalizeIdentity(value)
 return catalog.themePreference(identity.theme)
}
export function profileTokens(identity){
 const v=normalizeIdentity(identity),t=THEMES.find(x=>x.id===v.theme),a=ACCENTS.find(x=>x.id===v.accent)
 return {...t,accent:t.tone==='light'?a.light:a.color}
}
const art={
 orbit:`<g stroke-linecap="round" stroke-linejoin="round"><ellipse transform="rotate(-23 60 59)" cx="60" cy="59" rx="53" ry="25" stroke="var(--bot)" stroke-width="2.5" opacity=".8"/><circle cx="96" cy="31" r="5" fill="#ff956e" stroke="#fff1d2" stroke-width="1.5"/><path d="M56 19V11M64 19V7" stroke="var(--bot)" stroke-width="3"/><circle cx="64" cy="8" r="4" fill="#ff956e"/><circle cx="60" cy="58" r="39" fill="#08313a" stroke="var(--bot)" stroke-width="4"/><path d="M30 46q30-18 60 0v19q-30 20-60 0z" fill="#081b28" stroke="var(--bot)" stroke-width="2"/><path d="M42 54v7m36-7v7" stroke="#effffb" stroke-width="6"/><path d="M52 72q8 6 16 0" stroke="var(--bot)" stroke-width="2.5"/><path d="M45 99h30" stroke="var(--bot)" stroke-width="5"/><path d="M19 54v12m82-12v12" stroke="var(--bot)" stroke-width="6"/></g>`,
 forge:`<g stroke-linecap="round" stroke-linejoin="round"><path d="M42 15h36l21 20v47L78 101H42L21 82V35z" fill="#302b24" stroke="var(--bot)" stroke-width="4"/><path d="M14 41h13v30H14l-6-8V49zM93 41h13l6 8v14l-6 8H93z" fill="#283541" stroke="var(--bot)" stroke-width="3"/><path d="M36 28h48M38 90h44" stroke="var(--bot)" stroke-width="3"/><path d="M31 43h26v26H31zM63 43h26v26H63z" fill="#061b27" stroke="var(--bot)" stroke-width="3"/><path d="M57 55h6M40 56h9m22 0h9" stroke="#fff0d6" stroke-width="4"/><path d="M52 80h16" stroke="var(--bot)" stroke-width="3"/><path d="M60 15V4M53 4h14" stroke="var(--bot)" stroke-width="3"/><circle cx="60" cy="104" r="3" fill="#fff0d6"/></g>`,
 spark:`<g stroke-linecap="round" stroke-linejoin="round"><path d="M29 26q31-13 62 0l11 44q6 29-20 31H38Q12 99 18 70z" fill="#382943" stroke="var(--bot)" stroke-width="4"/><path d="M36 43q24-9 48 0l6 16q2 15-13 18H43q-15-3-13-18z" fill="#151a31" stroke="var(--bot)" stroke-width="2.5"/><path d="M42 56q5-6 10 0m16 0q5-6 10 0" stroke="#fff4ff" stroke-width="3.5"/><path d="M53 67q7 9 14 0" stroke="var(--bot)" stroke-width="2.5"/><path d="M60 20V9" stroke="var(--bot)" stroke-width="3"/><path d="m60 1 4 7 8 2-6 6 1 8-7-4-7 4 1-8-6-6 8-2z" fill="#ffdc8a" stroke="#fff5da" stroke-width="1.3"/><path d="M22 78l-8 9m84-9 8 9" stroke="var(--bot)" stroke-width="5"/><path d="m91 17 4 8 8 4-8 3-4 9-4-9-8-3 8-4z" fill="var(--bot)" stroke="#fff4ff" stroke-width="1.2"/><circle cx="43" cy="91" r="3" fill="var(--bot)"/><circle cx="60" cy="91" r="3" fill="var(--bot)"/><circle cx="77" cy="91" r="3" fill="var(--bot)"/></g>`
}
export function mascotMark(identity,{size=48}={}){
 const v=normalizeIdentity(identity),t=profileTokens(v)
 const span=document.createElement('span');span.className='pi-mascot';span.style.setProperty('--bot',t.accent);span.style.setProperty('--mark-size',Math.max(20,Math.min(180,Number(size)||48))+'px')
 // Only bundled, static markup is used; names or renderer input never enter markup.
 span.innerHTML='<svg viewBox="0 0 120 112" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" fill="none">'+art[v.mascot]+'</svg>'
 return span
}
function el(tag,cls='',text=''){const e=document.createElement(tag);e.className=cls;e.textContent=text;return e}
function button(text,cls,action){const b=el('button',cls,text);b.type='button';b.onclick=action;return b}
export function mountProfileIdentity({call,notify=()=>{},onSaved=()=>{},onClosed=()=>{},getState}){
 let modal,token=0
 async function openEditor({profile=null}={}){
  const revision=++token
  if(modal?.isConnected){modal.close();modal.remove()}
  const state=await getState()
  if(revision!==token)return
  if(!state?.manage||state.plan!=='pro')throw Error('Изменение профилей доступно в основном окне Чатик Pro.')
  if(!profile&&state.profiles.length>=state.limit)throw Error('Лимит профилей достигнут.')
  const editing=profile!=null,persisted=editing?state.profiles.find(p=>p.id===profile.id):null
  if(editing&&!persisted)throw Error('Профиль не найден.')
  let draft={...(normalizeIdentity(persisted?.identity,{legacy:true})||DEFAULT_IDENTITY)}
  modal=el('dialog','pi-dialog');modal.setAttribute('aria-labelledby','piTitle')
  const head=el('header','pi-head'),heading=el('div');heading.append(el('small','pi-kicker','ЧАТИК PRO  /  РАБОЧИЕ ПРОФИЛИ'),el('h2','',editing?'Настроить профиль':'Новый рабочий профиль'));heading.lastChild.id='piTitle'
  const close=button('×','pi-close',()=>modal.close());close.setAttribute('aria-label','Закрыть');head.append(heading,close)
  const form=el('form','pi-form'),controls=el('div','pi-controls'),label=el('label','pi-field','Название профиля'),name=el('input');name.id='piName';name.maxLength=60;name.required=true;name.value=persisted?.name||'';name.placeholder='Например, Игровая студия';label.append(name);controls.append(label)
  const mascotGroup=el('fieldset','pi-choices'),legend=el('legend','','01 / Образ Чатика');mascotGroup.append(legend)
  const mascotButtons=el('div','pi-mascot-choices');mascotGroup.append(mascotButtons);controls.append(mascotGroup)
  const accentGroup=el('fieldset','pi-choices');accentGroup.append(el('legend','','02 / Акцент'),el('div','pi-swatches'));controls.append(accentGroup)
  const themeGroup=el('fieldset','pi-choices');themeGroup.append(el('legend','','03 / Тема'),el('div','pi-theme-choices'));controls.append(themeGroup)
  const preview=el('aside','pi-preview'),pretitle=el('div','pi-preview-title','ПРЕДПРОСМОТР'),prebody=el('div','pi-preview-body'),status=el('p','pi-note','Внешний вид не влияет на аккаунт, лимиты и права доступа.');preview.append(pretitle,prebody,status)
  const actions=el('footer','pi-actions'),error=el('p','pi-error');error.setAttribute('role','alert');error.hidden=true
  const cancel=button('Отмена','pi-cancel',()=>modal.close()),save=el('button','pi-primary',editing?'Сохранить профиль':'Создать профиль');save.type='submit';actions.append(error,cancel,save)
  const motions=[]
  let saving=false
  const buttons=[]
  function choice(group,kind,id,title,detail,mark){
   const b=button('','pi-choice',()=>{draft={...draft,[kind]:id};paint()});b.dataset.kind=kind;b.dataset.value=id;b.setAttribute('aria-label',title+(detail?' — '+detail:''));b.setAttribute('aria-pressed','false')
   if(mark)b.append(mark)
   b.append(el('strong','',title));if(detail)b.append(el('small','',detail));group.append(b);buttons.push(b)
  }
  for(const item of MASCOTS){
   const identity={...draft,mascot:item.id,accent:item.accent},mark=mascotMark(identity,{size:78})
   choice(mascotButtons,'mascot',item.id,item.name,item.caption,mark)
   motions.push(()=>animateProfileMascot(mark,item.id,profileTokens(identity).accent))
  }
  for(const item of ACCENTS){const mark=el('span','pi-color-dot');mark.style.background=item.color;choice(accentGroup.lastChild,'accent',item.id,item.name,'',mark)}
  for(const item of THEMES){const mark=el('span','pi-theme-chip');mark.style.setProperty('--sample-bg',item.base);mark.style.setProperty('--sample-card',item.card);mark.style.setProperty('--sample-line',item.line);choice(themeGroup.lastChild,'theme',item.id,item.name,'',mark)}
  const paint=()=>{
   const p=profileTokens(draft)
   preview.style.setProperty('--pv-base',p.base);preview.style.setProperty('--pv-card',p.card);preview.style.setProperty('--pv-ink',p.ink);preview.style.setProperty('--pv-muted',p.muted);preview.style.setProperty('--pv-line',p.line);preview.style.setProperty('--pv-accent',p.accent)
   const profileName=name.value.trim()||'Название профиля'
   prebody.replaceChildren()
   const frame=el('div','pi-window'),bar=el('div','pi-windowbar');bar.append(mascotMark(draft,{size:35}),el('strong','','Чатик'),el('small','pi-windowname',profileName))
   const hero=el('div','pi-hero');hero.append(mascotMark(draft,{size:146}),el('h3','',profileName),el('p','','Что создадим вместе?'))
   const mini=el('div','pi-preview-chat');mini.append(mascotMark(draft,{size:38}),el('span','','Чатик · готов к работе'))
   const composer=el('div','pi-preview-composer','Напишите задачу…');composer.append(el('span','','↑'))
   frame.append(bar,hero,mini,composer);prebody.append(frame)
   for(const b of buttons)b.setAttribute('aria-pressed',String(draft[b.dataset.kind]===b.dataset.value))
   save.disabled=saving||!name.value.trim()
  }
  name.oninput=paint
  form.onsubmit=async e=>{
   e.preventDefault();if(saving)return
   error.hidden=true;saving=true;paint()
   try{
    const payload={name:validateName(name.value),identity:normalizeIdentity(draft)}
    const result=await call(editing?'identity:update':'create',editing?{id:persisted.id,...payload}:payload)
    if(!result?.id)throw Error('Профиль не сохранён.')
    modal.close();notify(editing?'Образ профиля сохранён.':'Профиль создан.');onSaved(result)
   }catch(e){error.textContent=e.message||String(e);error.hidden=false}
   finally{saving=false;paint()}
  }
  form.append(controls,preview,actions);modal.append(head,form);document.body.append(modal)
  const m=modal;let stops=[];modal.addEventListener('close',()=>{for(const stop of stops)stop();m.remove();onClosed()},{once:true});paint();modal.showModal();stops=motions.map(start=>start());name.focus()
 }
 return {openEditor}
}

export function mountProfileAppearance(host,{identity,onChange=()=>{}}={}){
 let draft={...(normalizeIdentity(identity,{legacy:true})||DEFAULT_IDENTITY)},players=[],disposed=false,playing=false
 const box=el('div','pa-appearance'),mascots=el('div','pa-mascots'),palette=el('div','pa-palettes'),sample=el('div','pa-sample')
 const choices=[],marks=[]
 box.append(el('strong','pa-title','\u041c\u0430\u0441\u043a\u043e\u0442 \u043f\u0440\u043e\u0444\u0438\u043b\u044f'),mascots,el('strong','pa-title','\u0422\u0435\u043c\u0430 \u0438\u043d\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0430'),palette,sample)
 host.append(box)
 function select(kind,id){
  draft={...draft,[kind]:id}
  if(kind==='mascot')draft.accent=MASCOTS.find(x=>x.id===id).accent
  paint();onChange({...draft})
 }
 for(const item of MASCOTS){
  const v={...draft,mascot:item.id,accent:item.accent},mark=mascotMark(v,{size:76})
  const b=button('','pa-choice',()=>select('mascot',item.id));b.append(mark,el('strong','',item.name),el('small','',item.caption))
  b.dataset.kind='mascot';b.dataset.value=item.id;b.setAttribute('aria-pressed','false');mascots.append(b);choices.push(b);marks.push({mark,item,v})
 }
 for(const item of THEMES){
  const b=button('','pa-choice pa-palette',()=>select('theme',item.id)),swatch=el('span','pa-colors')
  for(const c of [item.base,item.card,item.accent]){const dot=el('i');dot.style.background=c;swatch.append(dot)}
  b.append(swatch,el('span','',item.name));b.dataset.kind='theme';b.dataset.value=item.id;b.setAttribute('aria-pressed','false');palette.append(b);choices.push(b)
 }
 function paint(){
  for(const b of choices)b.setAttribute('aria-pressed',String(draft[b.dataset.kind]===b.dataset.value))
  const p=profileTokens(draft);sample.style.background=p.base;sample.style.color=p.ink;sample.style.borderColor=p.line
  const mark=mascotMark(draft,{size:34}),title=el('strong','','\u0427\u0430\u0442\u0438\u043a'),chip=el('span','pa-sample-chip','\u041f\u0440\u0435\u0434\u043f\u0440\u043e\u0441\u043c\u043e\u0442\u0440');chip.style.color=p.accent;chip.style.background=p.card;sample.replaceChildren(mark,title,chip)
 }
 function setActive(active){
  if(disposed||playing===active)return
  playing=active
  if(active)players=marks.map(({mark,item,v})=>animateProfileMascot(mark,item.id,profileTokens(v).accent))
  else{for(const stop of players)stop();players=[]}
 }
 paint()
 return {value:()=>({...draft}),setActive,dispose(){setActive(false);disposed=true;box.remove()}}
}
