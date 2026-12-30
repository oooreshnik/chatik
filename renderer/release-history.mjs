import './release-history.css'
import {releaseHistory} from './release-history-data.mjs'
const statuses={tested:'Проверенная сборка',candidate:'Кандидат',archive:'Архив',documented:'Историческая запись'}
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
export function mountReleaseHistory({button,version}={}){
 if(!button)return null
 const dialog=el('dialog','rh-dialog'),head=el('header','rh-head'),eyebrow=el('span','rh-eyebrow','ЧАТИК / ИСТОРИЯ ПРОДУКТА'),heading=el('h2','rh-title','История обновлений'),close=el('button','rh-close','Закрыть ×')
 dialog.setAttribute('aria-label','История обновлений Чатика');close.type='button';close.onclick=()=>dialog.close()
 const titleBox=el('div');titleBox.append(eyebrow,heading);head.append(titleBox,close)
 const body=el('div','rh-body'),hero=el('section','rh-hero'),heroLabel=el('small','rh-kicker','ТЕКУЩАЯ ВЕРСИЯ'),current=el('strong','rh-current'),desc=el('p','','От первого NestDesk до Чатика. Живая история команды и проверяемые этапы развития продукта.')
 const totals=el('div','rh-total',releaseHistory.entries.length+' версий в архиве');hero.append(heroLabel,current,desc,totals)
 const tabs=el('nav','rh-tabs');tabs.setAttribute('aria-label','Разделы истории');const timeline=el('button','','Все обновления'),roadmap=el('button','','Дорожная карта')
 timeline.type=roadmap.type='button';tabs.append(timeline,roadmap)
 const tools=el('div','rh-tools'),search=el('input','rh-search');search.type='search';search.placeholder='Найти версию или функцию…';search.setAttribute('aria-label','Поиск обновлений')
 const select=el('select','rh-select');select.setAttribute('aria-label','Статус версии');for(const [v,t] of [['all','Все статусы'],...Object.entries(statuses)]){const o=el('option','',t);o.value=v;select.append(o)}
 const count=el('span','rh-count');count.setAttribute('role','status');tools.append(search,select,count)
 const section=el('section','rh-timeline'),plans=el('section','rh-roadmap');plans.hidden=true
 plans.append(el('h3','','Направления дальнейшей разработки'),el('p','rh-muted','Планы не являются обещанием сроков или готовых функций. Статус обновляется только после проверки.'))
 for(const [i,p] of releaseHistory.roadmap.entries()){const card=el('article','rh-plan');card.append(el('span','rh-plan-no',String(i+1).padStart(2,'0')),el('h4','',p.title),el('p','',p.detail),el('span','rh-tag rh-planned','В плане'));plans.append(card)}
 function render(){
  const q=search.value.trim().toLocaleLowerCase('ru'),s=select.value||'all'
  const entries=releaseHistory.entries.filter(e=>(s==='all'||e.status===s)&&(!q||[e.version,e.title,e.source,e.note,...e.items].join(' ').toLocaleLowerCase('ru').includes(q)))
  section.replaceChildren();count.textContent=entries.length+' / '+releaseHistory.entries.length
  for(const entry of entries){
   const card=el('article','rh-entry');card.dataset.version=entry.version
   const top=el('div','rh-entry-top'),v=el('span','rh-version',entry.version),tag=el('span','rh-tag rh-'+entry.status,statuses[entry.status]||'Архив')
   top.append(v,tag);if(entry.date){const time=el('time','rh-date',entry.date.split('-').reverse().join('.'));time.dateTime=entry.date;top.append(time)}
   card.append(top,el('h3','',entry.title))
   const list=el('ul');for(const item of entry.items)list.append(el('li','',item));card.append(list)
   if(entry.note)card.append(el('p','rh-note',entry.note));card.append(el('small','rh-source','Источник: '+entry.source));section.append(card)
  }
  if(!entries.length)section.append(el('p','rh-empty','Ничего не найдено. Измените запрос или статус.'))
 }
 function switchTab(plan){timeline.setAttribute('aria-pressed',String(!plan));roadmap.setAttribute('aria-pressed',String(plan));tools.hidden=section.hidden=plan;plans.hidden=!plan}
 timeline.onclick=()=>switchTab(false);roadmap.onclick=()=>switchTab(true);search.oninput=render;select.onchange=render
 const disclaimer=el('footer','rh-disclaimer','История основана на сохранённых документах и архивных сборках. Локальная проверка не означает публичный релиз, реальный вход, оплату или полную стабильность. Неподтверждённые промежутки не выдуманы.')
 body.append(hero,tabs,tools,section,plans,disclaimer);dialog.append(head,body);document.body.append(dialog)
 const open=()=>{const v=typeof version==='function'?version():version;current.textContent=String(v||button.textContent.trim()||'1.9.3.5').replace(/^Чатик\s*/,'');search.value='';select.value='all';render();switchTab(false);if(!dialog.open)dialog.showModal();body.scrollTop=0;close.focus()}
 button.onclick=open;button.setAttribute('aria-label','История обновлений Чатика');button.title='История обновлений и дорожная карта';dialog.addEventListener('close',()=>button.focus());switchTab(false)
 return {open,close:()=>dialog.close(),dialog}
}
