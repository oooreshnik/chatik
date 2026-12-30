import catalog from '../main/mode-catalog.js'
import core from '../main/workshops.js'
import {createModeHeroes,heroPoster} from './mode-heroes.mjs'
import {localCheck} from './workshop-tools.mjs'
import {recommendations,composeBrief} from './combined-brief.mjs'
const node=(tag,cls='',text='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;return el}
const btn=(label,action,cls='')=>{const b=node('button',cls,label);b.type='button';b.onclick=action;return b}
const templates={
 route:['Пересадки по одной на строку','Промежуточные города'],flow:['Этапы воронки','По одному в строке'],timeline:['Монтажная шкала · секунды','3 Вступление\n12 Основная часть'],lesson:['Этапы · минуты','5 Разминка\n15 Практика'],
 editor:['Исходный текст','Вставьте фрагмент для работы'],budget:['Доходы и расходы','5000 -1200 -300'],data:['Ряд чисел','14 35 40 56'],scenes:['Сцены по порядку','Одна сцена на строку'],board:['Список дел','Поставьте + перед выполненным делом'],compare:['Матрица выбора','Вариант А; 5; 4\nВариант Б; 3; 5'],sources:['Список источников','По одному URL в строке']
}
export function mountWorkshop({host,context,call,insert,notify,site}){
 const histories=new Map()
 let key='',player=null,wasBusy=false,epoch=0
 function clear(){key='';epoch++;player?.destroy();player=null;host.replaceChildren();host.hidden=true}
 function sync(){
  const ctx=context(),w=core.registry[ctx.id]
  if(!ctx.active||!w||!ctx.chat){if(key)clear();return}
  const scope=JSON.stringify([ctx.profile,ctx.root,ctx.chat,w.id])
  if(key===scope){
   if(ctx.busy&&!wasBusy)host.firstElementChild.open=false
   wasBusy=ctx.busy;host.querySelector('.ws-apply').disabled=ctx.busy;const chip=host.querySelector('.ws-chip');if(chip)chip.textContent=ctx.busy?'В работе':'Мастерская'
   return
  }
  clear();key=scope;wasBusy=ctx.busy
  const serial=epoch,current=()=>{const now=context();return serial===epoch&&now.active&&now.profile===ctx.profile&&now.chat===ctx.chat&&now.root===ctx.root&&now.id===w.id}
  const mode=catalog.getMode(w.id)
  const auto=['game','web-dev','mobile-dev'].includes(w.id)
  const v=histories.get(key)||{choices:{},option:auto?'Авто':w.options[0],rate:w.surface==='tempo'?120:60,length:w.surface==='tempo'?8:4,paper:'#123742',ink:'#91ffe3'}
  histories.delete(key);histories.set(key,v)
  if(histories.size>24)histories.delete(histories.keys().next().value)
  const panel=node('details','ws-panel'),summary=node('summary'),title=node('strong','',mode.label),marker=node('span','ws-chip',ctx.busy?'В работе':'Мастерская')
  const row=node('div','ws-row'),left=node('div','ws-intro'),art=node('div','mc-detail-icon'),right=node('div','ws-tools')
  const result=node('div','ws-check'),form=node('div','ws-fields'),options=node('div','ws-options'),actions=node('div','ws-actions')
  const poster=heroPoster(w.id);if(poster){const thumb=node('img','ws-header-art');thumb.alt='';thumb.decoding='async';thumb.draggable=false;thumb.setAttribute('aria-hidden','true');thumb.src=poster;summary.append(thumb)}
  summary.append(marker,title,node('span','ws-arrow','⌄'))
  panel.append(summary,row);panel.open=ctx.empty&&!ctx.busy&&w.id!=='game'&&w.id!=='neurooffice'
  host.append(panel);host.hidden=false;host.style.setProperty('--mc-mode-accent',mode.style.accent)
  row.append(left,right);left.append(art,node('h3','',w.output),node('p','',mode.purpose))
  const steps=node('ol');for(const s of w.steps)steps.append(node('li','',s));left.append(steps)
  function animate(){
   player?.destroy();player=null;art.replaceChildren()
   if(panel.open&&current()){
    if(context().busy&&poster){const still=node('img','ws-static-hero');still.alt='';still.src=poster;still.draggable=false;art.append(still);art.classList.add('mc-hero-art')}
    else{player=createModeHeroes({root:null,page:panel,limit:1});player.attach(art,w.id)}
   }
  }
  panel.ontoggle=animate
  if(auto){
   const advanced=node('details','ws-advanced')
   const tech=node('summary')
   advanced.append(tech,options);right.append(advanced)
  }else right.append(options)
  right.append(form)
  const paint=()=>{
   result.replaceChildren()
   if(auto)options.previousElementSibling.textContent='Технологии · '+v.option
   for(const b of options.children)b.setAttribute('aria-pressed',String(b.textContent===v.option))
   if(w.surface==='frame'){result.style.setProperty('--ratio',v.option.replace(':',' / '))}
   if(w.surface==='palette'){result.style.color=v.ink;result.style.background=v.paper}
   try{
    const list=localCheck(w,v)
    for(const text of list)result.append(node('span','',text))
   }catch(e){result.textContent=e.message}
  }
  for(const name of auto?['Авто',...w.options]:w.options)options.append(btn(name,()=>{v.option=name;paint()}))
  const labels=new Map()
  function field(id,label,type='text',placeholder=''){
   const wrap=node('label',type==='area'?'ws-wide':''),el=node(type==='area'?'textarea':'input')
   if(type!=='area')el.type=type
   el.value=v[id]??'';el.placeholder=placeholder;el.maxLength=type==='area'?4000:150
   el.autocomplete='off';el.name=id;el.oninput=()=>{v[id]=el.value;paint()}
   wrap.append(node('span','',label),el);form.append(wrap);labels.set(id,label)
  }
  field('first',w.fields[0]);field('second',w.fields[1])
  if(w.surface==='route'){field('depart','Вылет','date');field('back','Возвращение','date');field('people','Путешественники');field('amounts','Цены в одной валюте')}
  if(w.surface==='motion'||w.surface==='tempo'){field('rate',w.surface==='tempo'?'Темп · BPM':'Кадров в секунду','number');field('length',w.surface==='tempo'?'Такты':'Секунды','number')}
  if(w.surface==='palette'){field('ink','Текст','color');field('paper','Фон','color')}
  if(w.id==='automation'){field('keys','Обязательные поля','text','id, status');field('data','Пробный вход · JSON','area','{"id": 1, "status": "new"}')}
  else if(templates[w.surface]){const [label,hint]=templates[w.surface];field('data',label,'area',hint)}
  if(w.surface==='mobile'){field('device','Устройство или эмулятор');field('flavor','Вариант сборки','text','debug / release')}
  const project=node('div','ws-inspection')
  const label=id=>catalog.getMode(id).label
  const suggestions=recommendations(w.id)
  if(suggestions.length){
   const group=node('fieldset','ws-partners')
   group.append(node('legend','','Добавить задачу в этот чат'))
   for(const [id,text] of suggestions){
    const choice=v.choices[id]??={enabled:false,text}
    const line=node('label'),check=node('input'),description=node('textarea')
    check.type='checkbox';check.checked=choice.enabled
    description.hidden=!choice.enabled;description.maxLength=800;description.value=choice.text
    description.setAttribute('aria-label','Задача · '+label(id))
    description.oninput=()=>{choice.text=description.value}
    const reason=node('small','',text);reason.hidden=choice.enabled
    check.onchange=()=>{choice.enabled=check.checked;description.hidden=!choice.enabled;reason.hidden=choice.enabled}
    line.append(check,node('strong','',label(id)),reason)
    group.append(line,description)
   }
   right.append(group)
  }
  if(['project','mobile','scenes','motion','flow','timeline'].includes(w.surface)){
   const scan=btn('Проверить проект',async()=>{
    if(!current())return
    scan.disabled=true
    try{
     const entries=await call('tree',{rel:''})
     if(!current())return
     const known=entries.filter(x=>!x.dir&&/^(index\.html|package\.json|pubspec\.yaml|gradlew(?:\.bat)?|project\.godot|.*\.(?:uproject|xcodeproj|blend|mp4|wav|aep|tsx|py|sln|kt|html))$/i.test(x.name)).slice(0,8)
     project.textContent=known.length?'В корне проекта · '+known.map(x=>x.name).join(' · '):'Маркеры проекта в корне не найдены'
     if(ctx.local){
      const inventory=await call('download-center:state')
      if(!current())return
      const found=(inventory.catalog||[]).filter(i=>i.status==='detected').map(i=>i.name)
      project.append(node('div','',found.length?'Обнаружены · '+found.join(', '):'В центре загрузок нет подтверждённых инструментов'))
     }
    }catch{if(current())project.append(node('div','','Проверка окружения недоступна'))}finally{scan.disabled=false}
   })
   actions.append(scan)
  }
  if(w.id==='web-dev')actions.append(btn('Предпросмотр сайта',()=>{if(current())site()}))
  const apply=btn('Вставить в чат',()=>{
   if(!current()||context().busy)return
   const values=[...labels].filter(([id])=>String(v[id]??'').trim()).map(([id,label])=>label+' — '+v[id])
   const option=v.option==='Авто'?'Выбери технологии и при необходимости движок по задаче и доступному окружению.':v.option
   const brief=[mode.label+' · '+option,...values,'Ожидаемый результат — '+w.output+'.','Проверить: '+w.tests.join(', ')+'.'].join('\n')
   try{if(!insert(composeBrief(brief,w.id,v.choices,label)))return}catch(e){notify(e.message);return}
   panel.open=false
  },'ws-apply')
  apply.disabled=ctx.busy;actions.append(apply)
  result.setAttribute('aria-live','polite');result.dataset.surface=w.surface
  right.append(result,project,node('small','ws-accept','Критерии готовности · '+w.tests.join(' · ')),actions)
  paint();animate()
 }
 return {sync,reset(){clear();histories.clear()}}
}
