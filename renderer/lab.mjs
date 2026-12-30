import {diffLines} from 'diff'
import DOMPurify from 'dompurify'

import {withAgentAmbience} from './ambience.mjs'
export function mountLab({$,call,el,icon,notify,decide,review,root,busy,dirty,updated}){
 const modal=$('lab'),selected=new Set(),picked=new Set()
 let demo=false,ai=false,step=0,running=false,ver=0,files=[],id,items=[],lastKey,here,current,visual=false,after=true
 const op=(name,data)=>call('lab:'+name,{root:here,...data})
 function note(text='',fail=false){
  $('labNote').textContent=text
  $('labNote').classList.toggle('fail',fail)
 }
 function problem(e){note(String(e.message||e).split('Error: ').pop().replace(/^.*(?:ENOENT|EPERM|EACCES).*$/,'Файл недоступен. Проверьте проект.'),true)}
 function paint(){
  $('labLocal').classList.toggle('chosen',!ai);$('labAI').classList.toggle('chosen',ai)
  $('labLocal').setAttribute('aria-pressed',String(!ai));$('labAI').setAttribute('aria-pressed',String(ai))
  $('labAgent').hidden=!ai;$('labLiteral').hidden=ai
  $('labCount').textContent=selected.size+' / 6'
  $('labNext').textContent=running?'Обработка…':demo?'К своим файлам':step===3?'Готово':step===2?'Применить · '+picked.size:step===1?'Отправить в Claude':ai?'Посмотреть запрос':'Проверить правки'
  $('labNext').disabled=running||(step===0&&(!selected.size||!(ai?$('labTask').value.trim():$('labFind').value)))||(step===2&&!picked.size)
  if(demo&&!running)$('labNext').disabled=false
  $('labBack').hidden=!running&&(step===0||step===3||demo)
  $('labBack').textContent=running?'Остановить':'Назад'
  $('labClose').disabled=running
  $('labHistory').hidden=!lastKey||step!==0||running
  for(const [i,n] of ['labSetup','labPrompt','labReview','labDone'].entries()){$(n).hidden=step!==i;$(n).inert=running}
  modal.querySelectorAll('#labSteps span').forEach((n,i)=>n.classList.toggle('current',i===(step===0?0:step<3?1:2)))
 }
 function cancel(){
  ++ver;running=false;demo=false
  if(here)op('cancel').catch(()=>{})
  id=null;items=[];current=null;visual=false;picked.clear()
  $('labPayload').textContent='';$('labPatch').textContent='';$('labPicks').replaceChildren()
  $('labFrame').removeAttribute('srcdoc')
 }
 function leave(){
  cancel()
  if(modal.open)modal.close()
  selected.clear();files=[];$('labFiles').replaceChildren()
  for(const k of ['labFilter','labFind','labReplace','labTask'])$(k).value=''
  here=null
 }
 modal.oncancel=e=>{e.preventDefault();if(!running)leave()}
 $('labClose').onclick=leave
 $('labBack').onclick=()=>{cancel();step=0;paint();note()}
 $('labDemo').onclick=async()=>{
  if(running)return
  const seq=++ver
  running=true;paint();note('Готовлю пример…')
  try{
   const result=await op('demo')
   if(seq!==ver)return
   demo=true;compare(result)
   const check=$('labPicks').querySelector('input:not(:disabled)')
   check.checked=true;check.dispatchEvent(new Event('change'))
   $('labWidth').value='390'
   after=true;visual=true;showFile(current)
   note('Пример · кнопка выходит за край экрана. Сравните «Было» и «Станет».')
  }catch(e){if(seq===ver){demo=false;step=0;problem(e)}}
  finally{if(seq===ver){running=false;paint()}}
 }
 function fileRows(){
  const q=$('labFilter').value.toLowerCase(),rows=$('labFiles')
  rows.replaceChildren()
  const matches=files.filter(f=>f.toLowerCase().includes(q))
  if(!matches.length)rows.append(el('small','',files.length?'Нет совпадений':'Нет доступных файлов. Откройте проект с текстовыми исходниками.'))
  for(const rel of matches.slice(0,200)){
   const row=el('label','labRow'),check=el('input')
   check.type='checkbox';check.checked=selected.has(rel)
   check.onchange=()=>{
    if(check.checked&&selected.size>=6){check.checked=false;note('Выберите до шести файлов.',true);return}
    if(check.checked)selected.add(rel);else selected.delete(rel)
    note();paint()
   }
   row.title=rel;row.append(check,icon('FileCode2'),el('span','',rel));rows.append(row)
  }
  if(matches.length>200)rows.append(el('small','','Показаны первые 200. Уточните поиск.'))
 }
 $('labOpen').onclick=async()=>{
  if(busy())return notify('Сначала завершите задачи и очередь')
  if(dirty())return notify('Сначала сохраните изменения в редакторе')
  const seq=++ver
  here=root();ai=false;step=0;lastKey=null
  $('labRoot').textContent=here.split(/[\\/]/).pop()+' · NestDesk Core'
  $('labDemo').disabled=true;paint();note('Читаю список файлов…')
  modal.showModal()
  try{
   const data=await op('index')
   if(!modal.open||here!==root())return
   $('labDemo').disabled=false;files=data.files;lastKey=data.key
   fileRows();paint();if(step===0&&!running)note(data.partial?'Часть проекта вне индекса':'')
  }catch(e){if(seq===ver)problem(e)}
 }
 $('labFilter').oninput=fileRows
 for(const name of ['labTask','labFind'])$(name).oninput=paint
 $('labLocal').onclick=()=>{ai=false;note();paint()}
 $('labAI').onclick=()=>{ai=true;note();paint()}
 $('labUndo').onclick=$('labHistory').onclick=()=>{const key=lastKey;leave();review(key)}
 const isPage=r=>/\.html?$/i.test(r.rel)
 function fit(){
  const port=$('labStage'),frame=$('labFrame'),w=Number($('labWidth').value)
  if(!port.clientWidth)return
  const ratio=Math.min(1,(port.clientWidth-16)/w)
  frame.style.cssText='width:'+w+'px;height:'+Math.round((port.clientHeight-16)/ratio)+'px;transform:scale('+ratio+');left:'+Math.round((port.clientWidth-w*ratio)/2)+'px'
 }
 new ResizeObserver(fit).observe($('labStage'))
 $('labWidth').onchange=fit
 function page(){
  const entry=isPage(current)?current:items.find(isPage)
  if(!entry)return
  const text=x=>after&&picked.has(x.rel)?x.after:x.before
  const doc=new DOMParser().parseFromString(DOMPurify.sanitize(text(entry),{WHOLE_DOCUMENT:true,ADD_TAGS:['link'],FORBID_TAGS:['script','base','iframe','object','form','meta','video','audio','embed','img','svg','source']}),'text/html')
  for(const link of doc.querySelectorAll('link')){
   try{
    const url=new URL(link.getAttribute('href'),'https://preview.invalid/'+entry.rel)
    const css=items.find(r=>url.origin==='https://preview.invalid'&&r.rel===decodeURIComponent(url.pathname.slice(1))&&/\.css$/i.test(r.rel))
    if(css&&link.rel==='stylesheet')link.replaceWith(el('style','',text(css).replace(/<\/style/gi,'')))
   }catch{}
   link.remove()
  }
  doc.querySelectorAll('[href]').forEach(n=>n.removeAttribute('href'))
  $('labFrame').srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'">'+doc.documentElement.outerHTML
  $('labBefore').classList.toggle('chosen',!after);$('labAfter').classList.toggle('chosen',after)
  fit()
 }
 function showFile(row){
  current=row
  $('labPath').textContent=row.rel
  $('labPath').title=row.rel
  $('labVisual').hidden=!visual;$('labPatch').hidden=visual
  $('labDiff').classList.toggle('chosen',!visual);$('labPage').classList.toggle('chosen',visual)
  $('labPage').hidden=!items.some(isPage)
  for(const btn of $('labPicks').querySelectorAll('button'))btn.classList.toggle('chosen',btn.title===row.rel)
  if(visual)return page()
  const patch=$('labPatch');patch.replaceChildren()
  const parts=diffLines(row.before,row.after,{timeout:250})||[{removed:true,value:row.before},{added:true,value:row.after}]
  for(const part of parts){
   const prefix=part.added?'+ ':part.removed?'− ':'  '
   const value=part.value.replace(/\n$/,'').split('\n').map(s=>prefix+s).join('\n')+'\n'
   patch.append(el('span',part.added?'insert':part.removed?'remove':'',value))
  }
  patch.scrollTop=Math.max(0,(patch.querySelector('.insert,.remove')?.offsetTop||0)-90)
 }
 $('labBefore').onclick=()=>{after=false;page()}
 $('labAfter').onclick=()=>{after=true;page()}
 $('labDiff').onclick=()=>{visual=false;showFile(current)}
 $('labPage').onclick=()=>{visual=true;after=true;showFile(current)}
 function compare(result){
  step=2;items=result.items;visual=false
  const box=$('labPicks');box.replaceChildren();picked.clear()
  for(const row of items){
   const line=el('div','labRow'),check=el('input'),b=el('button','',row.rel)
   b.title=row.rel;check.type='checkbox';check.setAttribute('aria-label','Применить к '+row.rel)
   check.disabled=row.before===row.after
   if(check.disabled)b.append(el('small','','без правок'))
   check.onchange=()=>{
    if(check.checked)picked.add(row.rel);else picked.delete(row.rel)
    if(visual)page()
    paint()
   }
   b.onclick=()=>showFile(row)
   line.append(check,b);box.append(line)
  }
  showFile(items.find(x=>x.before!==x.after))
  note('Оригиналы пока не изменены.')
 }
 $('labNext').onclick=async()=>{
  if(running)return
  if(demo){cancel();step=0;paint();note();return}
  if(step===3)return leave()
  const seq=++ver
  try{
   if(step===2){
    if(dirty())throw Error('Сохраните изменения редактора и повторите проверку')
    if(!await decide('Применить изменения?',Array.from(picked).join('\n')+'\n\nПеред записью будет создана точка восстановления.','Сохранить','access')||seq!==ver)return
    running=true;paint();$('labBack').hidden=true
    const saved=await op('apply',{id,paths:[...picked]})
    lastKey=saved.key;step=3
    $('labOutcome').textContent='Обновлено файлов · '+saved.count+'. Точка восстановления доступна в «Последних правках».'
    note();await updated();return
   }
   running=true;paint();note('Готовлю копию…')
   if(step===0){
    const data=await op('prepare',{paths:[...selected],kind:ai?'claude':'literal',task:$('labTask').value,find:$('labFind').value,replace:$('labReplace').value})
    if(seq!==ver)return
    id=data.id
    if(ai){step=1;$('labPayload').textContent=data.prompt;note(data.prompt.length.toLocaleString('ru-RU')+' знаков');return}
   }
   note(ai?'Ожидаю ответ Claude Code…':'Проверяю замены…')
   const result=await (ai?withAgentAmbience('lab',()=>op('run',{id})):op('run',{id}))
   if(seq===ver)compare(result)
  }catch(e){
   if(seq!==ver)return
   if(step===1)step=0
   problem(e)
  }finally{if(seq===ver){running=false;paint()}}
 }
 return {busy:()=>running,lock:leave}
}
