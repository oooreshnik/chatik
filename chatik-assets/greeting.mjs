import {flight} from './flight.mjs'
import './greeting.css'

export function greeting(){
 const $=id=>document.getElementById(id)
 const gate=$('gate'),robot=$('helloRobot'),art=$('giftArt'),field=$('activation'),toggle=$('showKey')
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 const captions={
  idle:['Привет, я ','ЧатикGPT!','Что создадим вместе?'],
  hide:['Я не ','подглядываю!','Вводи ключ, я закрыл глаза.'],
  open:['Я снова ','здесь!','Ключ сейчас виден на экране.'],
  tap:['Лови ','звезду!','Загадай желание.'],
  checking:['Секунду…','','Проверяю подписку'],
  success:['Ура, ','получилось!','Открываю рабочее пространство'],
  error:['Я ','рядом','Попробуем ещё раз?']
 }
 let rig,mode='',timer,checking=false,lastTap=-Infinity
 try{
  rig=flight(robot,art,$('giftFlare'),reduced)
  // Same frame, same geometry. Swap within one task, before the next paint.
  $('launchPoster')?.remove()
 }
 catch(err){
  console.warn('Чатик: не удалось запустить анимацию',err)
  art.replaceChildren()
 }
 const launch=()=>rig?.launch()
 function set(next){
  clearTimeout(timer)
  if(mode===next&&next!=='tap')return
  mode=next;gate.dataset.gift=next
  const [a,b,c]=captions[next],span=document.createElement('span')
  span.textContent=b
  $('giftTitle').replaceChildren(a,span);$('giftNote').textContent=c
  rig?.set(next)
 }
 function update(){
  if(checking)return
  const active=field.value.length>0||document.activeElement===field
  set(active?(field.type==='password'?'hide':'open'):'idle')
 }
 function reveal(yes){
  field.type=yes?'text':'password'
  toggle.setAttribute('aria-pressed',String(yes));toggle.setAttribute('aria-label',yes?'Скрыть ключ':'Показать ключ')
 }
 toggle.onclick=()=>{
  if(checking)return
  const start=field.selectionStart,end=field.selectionEnd
  reveal(field.type==='password')
  field.focus();field.setSelectionRange(start,end);update()
 }
 field.addEventListener('focus',update)
 field.addEventListener('blur',()=>{if(!field.value&&!checking&&mode!=='tap')update()})
 field.addEventListener('input',update)
 robot.onclick=()=>{
  const now=performance.now()
  if(now-lastTap<850)return
  if(!gate.contains(robot)){launch();lastTap=now;return}
  if(checking)return
  captions.tap=now-lastTap<3400?['Ещё ','выше!','К звёздам и обратно.']:['Лови ','звезду!','Загадай желание.']
  lastTap=now
  if(field.value)reveal(false)
  set('tap')
  timer=setTimeout(update,1650)
 }
 set('idle')
 return {
  launch,
  check(){checking=true;field.readOnly=true;reveal(false);set('checking')},
  fail(){checking=false;field.readOnly=false;set('error')},
  async done(){set('success');if(!document.hidden&&!reduced.matches)await new Promise(r=>setTimeout(r,950))},
  reset(){checking=false;field.readOnly=false;reveal(false);update()}
 }
}
