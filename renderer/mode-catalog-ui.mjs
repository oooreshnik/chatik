import {categoryArt} from './category-art.mjs'
import {createModeHeroes} from './mode-heroes.mjs'
// 1.9.3.6 visual catalog. Future workspaces are descriptive cards, never an execution path.
import catalog from '../main/mode-catalog.js'
const REAL=new Set(catalog.MODES.map(m=>m.id))
const KEY=/^[a-zA-Z0-9._:-]{1,100}$/
const ct=(s,n=180)=>typeof s==='string'?s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n):''
const el=(tag,cls='',text='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n}
const btn=(text,action,cls='')=>{const b=el('button',cls,text);b.type='button';b.onclick=action;return b}
const paths={
 code:'M8 6 2 12l6 6m8-12 6 6-6 6M14 4l-4 16',braces:'M9 3H7a2 2 0 0 0-2 2v3a4 4 0 0 1-3 4 4 4 0 0 1 3 4v3a2 2 0 0 0 2 2h2m6-18h2a2 2 0 0 1 2 2v3a4 4 0 0 0 3 4 4 4 0 0 0-3 4v3a2 2 0 0 1-2 2h-2',
 game:'M6 8h12c2 0 3 1 3 3l1 5c0 3-3 4-5 2l-2-2H9l-2 2c-2 2-5 1-5-2l1-5c0-2 1-3 3-3zm2 3v4m-2-2h4m6-1h.01m3 2h.01',
 gamepad:'M6 8h12c2 0 3 1 3 3l1 5c0 3-3 4-5 2l-2-2H9l-2 2c-2 2-5 1-5-2l1-5c0-2 1-3 3-3zm2 3v4m-2-2h4m6-1h.01m3 2h.01',
 presentation:'M3 4h18v13H3zm9 13v4m-4 0h8M7 13l4-4 3 2 3-4',
 slides:'M3 4h18v13H3zm9 13v4m-4 0h8M7 13l4-4 3 2 3-4',
 film:'M3 4h18v16H3zm4 0v16m10-16v16M3 9h4m-4 6h4m10-6h4m-4 6h4',
 video:'M3 5h12v14H3zm12 5 6-4v12l-6-4',
 music:'M9 18V5l12-2v13M9 9l12-2M9 18a3 3 0 1 1-3-3h3m12 1a3 3 0 1 1-3-3h3',
 audio:'M3 12h2l2-7 4 14 3-12 3 10 2-5h2',
 palette:'M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 1-4c-2-1-1-3 1-3h2a3 3 0 0 0 3-3c0-4-4-8-9-8zM7 11h.01M10 6h.01M15 7h.01',
 pen:'m4 20 4-1L20 7l-4-4L4 15zm10-15 4 4M4 20l5-1',
 chart:'M4 4v16h16M8 16v-5m5 5V7m5 9v-9',
 data:'M4 6c0-4 16-4 16 0v12c0 4-16 4-16 0zm0 0c0 4 16 4 16 0M4 12c0 4 16 4 16 0',
 folder:'M3 6h7l2 3h9v12H3z',
 globe:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 0c5 5 5 13 0 18m0-18c-5 5-5 13 0 18M3 12h18',
 web:'M3 4h18v16H3zm0 5h18M6 6h.01m3 0h.01',
 book:'M3 4h7a2 2 0 0 1 2 2v14a3 3 0 0 0-3-2H3zm18 0h-7a2 2 0 0 0-2 2v14a3 3 0 0 1 3-2h6z',
 document:'M5 3h9l5 5v13H5zm9 0v5h5M8 12h8m-8 4h8',
 shield:'M12 3 3 6v6c0 5 4 8 9 10 5-2 9-5 9-10V6zm-4 9 3 3 5-6',
 robot:'M6 7h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3zm6-4v4M7 12h.01m10 0h.01m-8 4h6',
 terminal:'M3 5h18v14H3zm4 4 3 3-3 3m6 0h4',
 layers:'m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5M3 16l9 5 9-5',
 image:'M3 4h18v16H3zm3 12 4-4 3 3 2-2 3 3M8 8h.01',
 cube:'m12 3 9 5v9l-9 5-9-5V8zm-9 5 9 5 9-5m-9 5v9',
 camera:'M4 7h4l2-3h4l2 3h4v13H4zm8 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
 sparkles:'m12 3 2 6 6 3-6 2-2 7-2-7-7-2 7-3z',
 search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12 6 6',
 globe2:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 0c5 5 5 13 0 18m0-18c-5 5-5 13 0 18M3 12h18',
 settings:'M5 4v16m7-16v16m7-16v16M2 9h6m1 6h6m1-5h6',
 users:'M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 11v-3a7 7 0 0 1 14 0v3m2-18a4 4 0 0 1 0 8m1 2a5 5 0 0 1 3 5v3',
 star:'m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.1L12 17.2l-5.6 2.9 1.1-6.1L3 9.6l6.2-.9z',
 arrow:'M18 12H5m7-7-7 7 7 7',close:'m6 6 12 12M18 6 6 18',chevron:'m9 6 6 6-6 6'
}
const aliases={code2:'code',gamepad2:'game',penline:'pen',smartphone:'mobile',workflow:'workflow',box:'cube',wandsparkles:'magic',clapperboard:'clapper',scissors:'scissors',music2:'music',audiolines:'audio',bookopen:'book',graduationcap:'cap',listchecks:'checklist',languages:'languages',briefcase:'briefcase',megaphone:'megaphone',chartnoaxescombined:'chart',building2:'building',calendardays:'calendar',wallet:'wallet',heartpulse:'heart',map:'map'};
Object.assign(paths,{mobile:'M7 3h10v18H7zm4 15h2',workflow:'M4 3h6v6H4zm10 12h6v6h-6zM7 9v9h7m3-9V6h-7',magic:'m3 18 12-12 3 3L6 21zM17 3v3m-2-2h4M20 13v4m-2-2h4',clapper:'M3 9h18v12H3zm0 0L2 5l17-4 1 4zM7 4l3 4m3-5 3 4',scissors:'M5 5a3 3 0 1 0 6 0 3 3 0 0 0-6 0zm0 14a3 3 0 1 0 6 0 3 3 0 0 0-6 0zm6-12 10 14M11 17 21 3',cap:'m2 9 10-5 10 5-10 5zm4 2v6c4 4 8 4 12 0v-6m4-2v8',checklist:'M9 5h12M9 12h12M9 19h12M3 5l1 1 2-3m-3 9 1 1 2-3m-3 9 1 1 2-3',languages:'M3 4h12M9 2v2M5 7c1 6 5 9 9 10M13 7c-1 6-5 9-9 10m12 4 4-10 4 10m-7-3h6',briefcase:'M3 7h18v14H3zm5 0V4h8v3M3 13h18m-11 0v2h4v-2',megaphone:'M3 10v5h5l11 6V4L8 10zm5 5 3 6m8-11 3-2m-3 8 3 2',building:'M4 21V5h10v16M14 9h6v12M8 9h2m-2 4h2m-2 4h2m7-4h1m-1 4h1',calendar:'M3 5h18v16H3zm4-3v6m10-6v6M3 10h18m4 5h3m4 0h3',wallet:'M3 6h17v15H3zm0 0V4l14-2v4m-1 7h6v5h-6z',heart:'M12 21S2 15 2 8a5 5 0 0 1 10-2 5 5 0 0 1 10 2c0 3-2 5-4 7m-13-3h4l2-4 3 8 2-4h4',map:'m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zm6-2v16m6-14v16'});
function icon(name){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.65');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');p.setAttribute('d',paths[aliases[String(name).toLowerCase()]||String(name).toLowerCase()]||paths.layers);svg.append(p);return svg}
const real=m=>m?.kind==='integrated'&&m.selectable===true&&REAL.has(m.id)
const planned=m=>!real(m)
function safeColor(value){return typeof value==='string'&&/^#[a-fA-F0-9]{6}$/.test(value)?value:null}
export function normalizeModeCatalog(data){
 if(!data||data.version!==1||!Array.isArray(data.categories)||!Array.isArray(data.modes))return null
 const categories=[],cats=new Set(),modes=[],ids=new Set()
 for(const c of data.categories.slice(0,20)){if(!c||typeof c.id!=='string'||!KEY.test(c.id)||cats.has(c.id)||!ct(c.label))continue;cats.add(c.id);categories.push({id:c.id,label:ct(c.label,80),description:ct(c.description,180)})}
 for(const m of data.modes.slice(0,80)){
  if(!m||typeof m.id!=='string'||!KEY.test(m.id)||ids.has(m.id)||!cats.has(m.category)||!ct(m.label))continue
  ids.add(m.id)
  modes.push({id:m.id,label:ct(m.label,90),purpose:ct(m.purpose,220),category:m.category,kind:real(m)?'integrated':'planned',selectable:real(m),availability:real(m)&&['integrated','needs-tools','contextual'].includes(m.availability)?m.availability:'planned',
   requirements:(Array.isArray(m.requirements)?m.requirements:[]).slice(0,12).filter(x=>x&&ct(x.label)).map(x=>({label:ct(x.label,90),required:x.required===true})),
   examples:(Array.isArray(m.examples)?m.examples:[]).slice(0,6).filter(x=>x&&ct(x.title)).map(x=>({title:ct(x.title,90),prompt:ct(x.prompt,350)})),
   availabilityNote:ct(m.availabilityNote,220),style:{accent:safeColor(m.style?.accent),icon:ct(m.style?.icon,45)},mascot:ct(m.mascot,50),keywords:(Array.isArray(m.keywords)?m.keywords:[]).slice(0,20).map(x=>ct(x,60))})
 }
 return {categories,modes,version:1}
}
const status=m=>!real(m)?'В разработке':m.availability==='needs-tools'?'Интерфейс готов':'Доступно'
const scopeKey=id=>typeof id==='string'&&KEY.test(id)?'chatik:mode-catalog:favorites:'+id:null
export function mountModeCatalog({button,getCatalog,getCurrent=()=>'',onSelect=()=>false,profileId=()=>'',allowed=()=>true,notify=()=>{}}){
 if(!button)return {open(){},close(){},clear(){},refresh(){}}
 const page=el('dialog','mc-page');page.setAttribute('aria-labelledby','modeCatalogTitle')
 const head=el('header','mc-head'),back=btn('К чату',()=>close(),'mc-back');back.prepend(icon('arrow'))
 const heading=el('div','mc-heading'),kicker=el('span','mc-kicker','Чатик'),title=el('h2','','Рабочие пространства');title.id='modeCatalogTitle';heading.append(kicker,title)
 const count=el('span','mc-count'),smart=el('span','mc-smart','Локальная подсказка режима');smart.prepend(icon('sparkles'))
 head.append(back,heading,count,smart)
 const toolbar=el('section','mc-toolbar'),searchWrap=el('label','mc-search'),search=el('input');search.type='search';search.placeholder='Найти рабочее пространство';search.setAttribute('aria-label','Поиск рабочего пространства');searchWrap.append(icon('search'),search)
 const filters=el('div','mc-filters');filters.setAttribute('role','group');filters.setAttribute('aria-label','Показать режимы');toolbar.append(searchWrap,filters)
 const categoryBar=el('nav','mc-categories');categoryBar.setAttribute('aria-label','Категории рабочих пространств')
 const categorySelect=el('select','mc-category-select')
 categorySelect.setAttribute('aria-label','Категория рабочих пространств')
 categorySelect.onchange=()=>setCategory(categorySelect.value)
 count.setAttribute('role','status')
 const body=el('main','mc-body'),grid=el('section','mc-results'),detail=el('section','mc-detail');detail.hidden=true
 body.append(grid,detail);page.append(head,toolbar,categoryBar,body);document.body.append(page)
 const heroes=createModeHeroes({root:body,page})
 button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','modeCatalogPage');button.setAttribute('aria-expanded','false');page.id='modeCatalogPage'
 let catalog=null,category='all',filter='all',favorites=new Set(),favoriteKey=null,epoch=0,detailId=null,pending=false
 function readFavorites(){const key=scopeKey(profileId());if(key===favoriteKey)return;favoriteKey=key;favorites=new Set();if(!key)return;try{const v=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(v))favorites=new Set(v.filter(x=>typeof x==='string'&&KEY.test(x)).slice(0,80))}catch{}}
 function toggleFavorite(id){
  if(favoriteKey!==scopeKey(profileId())||!catalog?.modes.some(m=>m.id===id))return
  const index=[...grid.querySelectorAll('.mc-favorite')].findIndex(b=>b.dataset.favoriteId===id)
  favorites.has(id)?favorites.delete(id):favorites.add(id)
  try{localStorage.setItem(favoriteKey,JSON.stringify([...favorites]))}catch{notify('Не удалось сохранить избранное на устройстве.')}
  render()
  const stars=grid.querySelectorAll('.mc-favorite')
  const next=stars[index]||stars[stars.length-1]||grid.querySelector('.mc-reset')||search
  next.focus()
 }
 function setFilter(v){filter=v;detailId=null;render();body.scrollTop=0}
 function setCategory(v){category=v;detailId=null;render();body.scrollTop=0}
 for(const [id,label] of [['all','Все'],['favorites','Избранное']]){
  const b=btn(label,()=>setFilter(id),'mc-filter');b.value=id
  if(id==='favorites')b.prepend(icon('star'))
  filters.append(b)
 }
 function buildCategories(){
  categoryBar.replaceChildren();categorySelect.replaceChildren()
  if(!catalog)return
  if(!catalog.categories.some(c=>c.id===category))category='all'
  categoryBar.append(categorySelect)
  for(const c of [{id:'all',label:'Все категории'},...catalog.categories]){
   const b=btn(c.label,()=>setCategory(c.id),'mc-category');b.value=c.id;categoryBar.append(b)
   categorySelect.add(new Option(c.label,c.id))
  }
 }
 function renderControls(){
  for(const b of filters.children)b.setAttribute('aria-pressed',String(filter===b.value))
  for(const b of categoryBar.querySelectorAll('button'))b.setAttribute('aria-pressed',String(category===b.value))
  categorySelect.value=category
 }
 function matches(m){
  if(category!=='all'&&m.category!==category)return false
  if(filter==='ready'&&!real(m)||filter==='planned'&&!planned(m)||filter==='favorites'&&!favorites.has(m.id))return false
  const q=search.value.toLocaleLowerCase('ru').trim()
  return !q||[m.label,m.purpose,...m.keywords,...m.examples.map(x=>x.title)].join(' ').toLocaleLowerCase('ru').includes(q)
 }
 function accent(target,m){if(m.style.accent)target.style.setProperty('--mc-mode-accent',m.style.accent);target.dataset.mode=m.id;target.dataset.category=m.category}
 function card(m){
  const card=el('article','mc-card');accent(card,m)
  const current=real(m)&&getCurrent()===m.id;card.dataset.selected=String(current);card.dataset.kind=real(m)?'integrated':'planned'
  const openButton=btn('',()=>choose(m),'mc-card-select');openButton.setAttribute('aria-label',(real(m)?'Открыть ':'Подробнее о ')+m.label)
  const top=el('div','mc-card-top'),glyph=el('span','mc-card-icon');glyph.append(icon(m.style.icon));heroes.attach(glyph,m.id)
  const badge=el('span','mc-status',current?'Текущий режим':status(m));top.append(glyph)
  const name=el('h3','mc-card-name',m.label),purpose=el('p','mc-card-purpose',m.purpose||'Описание появится позднее.')
  const foot=el('div','mc-card-foot'),example=el('span','mc-example',m.examples[0]?.title||(!real(m)?'Планируемое пространство':'Рабочий режим')),link=el('span','mc-card-link',real(m)?(current?'К чату':'Открыть'):'Подробнее');link.append(icon('chevron'));foot.append(example,link)
  openButton.append(top,name,purpose,badge,foot)
  const favorite=btn('',()=>toggleFavorite(m.id),'mc-favorite');favorite.append(icon('star'));favorite.setAttribute('aria-label',(favorites.has(m.id)?'Убрать из избранного: ':'В избранное: ')+m.label);favorite.setAttribute('aria-pressed',String(favorites.has(m.id)));favorite.disabled=!favoriteKey;favorite.dataset.favoriteId=m.id
  card.append(openButton,favorite)
  return card
 }
 const icons=new Map()
 function releaseIcons(){for(const item of icons.values())item?.destroy();icons.clear()}
 function message(symbol,title,text,label,action){
  const box=el('div','mc-empty'),heading=el('h3','',title)
  heading.setAttribute('role','status')
  box.append(icon(symbol),heading,el('p','',text),btn(label,action,'mc-reset'))
  grid.append(box)
 }
 function resetFilters(){
  search.value='';category='all';setFilter('all');search.focus()
 }
 function loading(){
  grid.hidden=false;detail.hidden=true;grid.replaceChildren()
  count.textContent='Загружаем каталог…'
  body.setAttribute('aria-busy','true')
  const list=el('div','mc-grid')
  list.setAttribute('aria-hidden','true')
  for(let i=0;i<3;i++)list.append(el('div','mc-placeholder'))
  grid.append(list)
 }
 function render(){
  if(!page.open)return
  readFavorites();renderControls()
  if(!catalog&&body.getAttribute('aria-busy')==='true')return
  heroes.reset();grid.replaceChildren();detail.replaceChildren();detail.hidden=true;grid.hidden=false
  if(!catalog){
   count.textContent=''
   message('layers','Не удалось открыть каталог','Повторите попытку или вернитесь к чату.','Повторить',()=>{search.focus();void refresh()})
   return
  }
  const shown=catalog.modes.filter(matches)
  count.textContent='Показано '+shown.length+' из '+catalog.modes.length
  if(detailId){const m=catalog.modes.find(x=>x.id===detailId);if(m&&!real(m)){drawDetail(m);return}detailId=null}
  if(!shown.length){
   if(filter==='favorites'&&!catalog.modes.some(m=>favorites.has(m.id)))
    message('star','В избранном пока пусто','Нажмите звезду на карточке, чтобы добавить рабочее пространство.','Показать все',resetFilters)
   else message('search','Совпадений нет','Измените запрос или выберите другую категорию.','Сбросить фильтры',resetFilters)
   return
  }
  for(const cat of catalog.categories){
   const rows=shown.filter(m=>m.category===cat.id);if(!rows.length)continue
   const section=el('section','mc-group'),heading=el('header','mc-group-head');heading.append(el('h3','',cat.label),el('span','mc-group-count',String(rows.length)))
   if(!icons.has(cat.id))icons.set(cat.id,categoryArt(cat.id))
   const art=icons.get(cat.id)
   if(art){heading.prepend(art.host);heading.onpointerenter=art.play}
   const list=el('div','mc-grid');for(const mode of rows)list.append(card(mode));section.append(heading,list);grid.append(section)
  }
 }
 function drawDetail(m){
  grid.hidden=true;detail.hidden=false;accent(detail,m)
  const returnBtn=btn('К каталогу',()=>{detailId=null;render();body.scrollTop=0;search.focus()},'mc-back');returnBtn.prepend(icon('arrow'))
  const hero=el('div','mc-detail-hero'),glyph=el('span','mc-detail-icon');glyph.append(icon(m.style.icon));heroes.attach(glyph,m.id);const title=el('div');title.append(el('span','mc-status','В разработке'),el('h3','',m.label),el('p','',m.purpose||'Планируемое рабочее пространство.'));hero.append(glyph,title)
  detail.append(returnBtn,hero,el('p','mc-detail-note',m.availabilityNote||'Сейчас это карточка будущего пространства. Подключение инструментов, навыков, автоматический выбор режима и рабочий процесс появятся после отдельной разработки.'))
  if(m.requirements.length){const block=el('section','mc-detail-block');block.append(el('h4','','Планируемые инструменты'));const list=el('ul');for(const x of m.requirements)list.append(el('li','',x.label+(x.required?' — предусмотрено':' — опционально')));block.append(list);detail.append(block)}
  if(m.examples.length){const block=el('section','mc-detail-block');block.append(el('h4','','Примеры будущих задач'));for(const x of m.examples){const row=el('div','mc-detail-example');row.append(el('strong','',x.title));if(x.prompt)row.append(el('p','',x.prompt));block.append(row)}detail.append(block)}
  body.scrollTop=0;returnBtn.focus()
 }
 async function choose(m){
  if(pending||!allowed()||!page.open)return
  if(!real(m)){detailId=m.id;render();return}
  // Existing integrated IDs only. Close before existing mode-selection confirmation.
  if(getCurrent()===m.id){close();return}
  const selectedProfile=profileId();pending=true;close()
  try{if(allowed()&&profileId()===selectedProfile)await onSelect(m.id,m)}catch{notify('Не удалось открыть рабочее пространство.')}
  finally{pending=false}
 }
 async function refresh(){
  if(!page.open||!allowed()){close();return}
  const stamp=++epoch,scope=profileId()
  if(!catalog)loading()
  let data
  try{data=normalizeModeCatalog(await getCatalog())}catch{data=null}
  if(stamp!==epoch||!page.open)return
  if(!allowed()||profileId()!==scope){close();return}
  body.removeAttribute('aria-busy')
  catalog=data?.modes.length?data:null
  buildCategories();render()
 }
 let opener
 function open(){
  if(!allowed()||page.open)return
  opener=document.activeElement
  category='all';filter='all';detailId=null;search.value='';catalog=null;readFavorites()
  buildCategories();renderControls();page.showModal();button.setAttribute('aria-expanded','true');body.scrollTop=0;search.focus();void refresh()
 }
 function close(){releaseIcons();heroes.reset();if(page.open)page.close()}
 function clear(){heroes.destroy();++epoch;catalog=null;detailId=null;favorites.clear();favoriteKey=null;close();grid.replaceChildren();detail.replaceChildren();if(button.onclick===open)button.onclick=null;page.remove()}
 button.onclick=open
 search.oninput=()=>{detailId=null;render();body.scrollTop=0}
 search.setAttribute('aria-keyshortcuts','Control+F Meta+F')
 page.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.code==='KeyF'){
   e.preventDefault();search.focus();search.select()
  }else if(e.target===search&&e.key==='ArrowDown'&&!detailId){
   const first=grid.querySelector('.mc-card-select:enabled')
   if(first){e.preventDefault();first.focus()}
  }
 })
 page.addEventListener('close',()=>{
  if(page.open)return
  releaseIcons();heroes.reset();++epoch;button.setAttribute('aria-expanded','false')
  const target=opener?.isConnected&&opener!==document.body?opener:button
  if(target.isConnected&&!target.hidden)target.focus({preventScroll:true})
 })
 page.addEventListener('cancel',e=>{if(detailId){e.preventDefault();detailId=null;render();search.focus()}})
 return {open,refresh,close,clear,page}
}
