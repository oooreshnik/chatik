import assert from 'node:assert/strict'
import {webcrypto} from 'node:crypto'
import {mountScheduled} from '../renderer/scheduled.mjs'

// Synthetic renderer/IPC boundary. No Electron profile, real account, filesystem
// project or network is touched. A real Windows/Electron smoke remains required.
process.env.TZ='Europe/Moscow'
globalThis.crypto??=webcrypto
class Node {
 constructor(tag){this.tagName=tag;this.attrs={};this.children=[];this.dataset={};this._text='';this.value='';this.open=false;this.hidden=false;this.disabled=false;this.validityMessage=''}
 set textContent(t){this._text=t;this.children=[]}
 get textContent(){return this._text+this.children.map(n=>n.textContent).join(' ')}
 setAttribute(k,v){this.attrs[k]=String(v);if(k==='value')this.value=String(v);if(k==='hidden')this.hidden=true}
 append(...ns){this.children.push(...ns);for(const n of ns)n.parent=this}
 prepend(n){this.children.unshift(n);n.parent=this}
 before(n){const a=this.parent.children;a.splice(a.indexOf(this),0,n);n.parent=this.parent}
 after(n){const a=this.parent.children;a.splice(a.indexOf(this)+1,0,n);n.parent=this.parent}
 replaceChildren(...ns){this.children=[];this._text='';this.append(...ns)}
 showModal(){this.open=true}
 close(){this.open=false}
 addEventListener(){}
 click(){return this.onclick?.()}
 setCustomValidity(v){this.validityMessage=v}
}
const root=new Node('body'),voice=new Node('button');voice.setAttribute('id','voiceButton');root.append(voice)
const all=n=>[n,...n.children.flatMap(all)],find=(...p)=>all(root).find(...p),attr=(k,v)=>find(n=>n.attrs[k]===v)
globalThis.document={body:root,createElement:t=>new Node(t),getElementById:v=>attr('id',v)}
const mem=new Map;globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)}
const timer=globalThis.setInterval;globalThis.setInterval=(...a)=>timer(...a).unref()
let rows=[],calls=[],failList=false,allowed=true,canCreate=true,dropOnce=false
const ctx={profile:'primary',root:'C:/mock',projectId:'p1',projectName:'Test',chatId:'c1',chatTitle:'Test chat',model:'mock-model',effort:'high',agent:'codex',access:'write',draft:'Initial message',economy:true,skipWorkspaceContext:true}
const panel=mountScheduled({call:async(op,v={})=>{
 calls.push([op,structuredClone(v)])
 if(op==='scheduled:list'){if(failList)throw Error('Список недоступен');return rows}
 if(op==='scheduled:create'||op==='scheduled:edit'){
  const prior=rows.find(r=>r.requestId===v.requestId);if(prior)return prior
  const data={...v,id:v.id||'schedule-'+calls.length,revision:'r'+calls.length,profile:'primary',createdAt:Date.now(),status:'planned',resetAt:Date.now()+10000,message:'Ожидает'}
  rows=rows.filter(r=>r.id!==data.id);rows.push(data)
  if(dropOnce){dropOnce=false;throw Error('Ответ потерян после записи')}
  return data
 }
 throw Error(op)
},api:{event:()=>{}},context:()=>ctx,available:()=>allowed,canCreate:()=>canCreate,notify:()=>{},decide:async()=>true})
panel.sync()
const open=attr('id','scheduledButton'),dialog=attr('class','scheduled-dialog'),form=attr('class','scheduled-form'),list=attr('class','scheduled-list'),zone=attr('class','scheduled-zone'),readiness=attr('class','scheduled-readiness')
assert(open.textContent.includes('Отложить'));await open.click()
const when=attr('type','datetime-local'),trigger=attr('aria-label','Условие запуска'),offset=attr('type','number'),consent=attr('type','checkbox'),save=attr('class','scheduled-primary')
const submit=()=>form.onsubmit({preventDefault(){}}),createCount=()=>calls.filter(c=>c[0]==='scheduled:create').length
assert(dialog.open);assert(zone.textContent.includes('UTC+03:00'));assert(!when.hidden);assert.match(save.textContent,/Запланировать ·/);assert(dialog.children.indexOf(form)<dialog.children.indexOf(list))
console.log('PASS visible timer, timezone, form before history')
when.value='2020-01-01T10:00';when.oninput();assert(!readiness.hidden);assert(when.validityMessage);consent.checked=true;await submit();assert.equal(createCount(),0)
console.log('PASS invalid past date cannot create')
const d=new Date(Date.now()+43*60000),future=new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)
when.value=future;when.oninput();await submit();assert.equal(rows.length,1)
const created=calls.find(c=>c[0]==='scheduled:create')[1];assert.equal(created.dueAt,new Date(future).getTime());assert(created.consent&&created.receiptRequired&&created.requestId&&created.economy&&created.skipWorkspaceContext);assert.equal(created.projectId,'p1');assert.equal(created.chatId,'c1');assert.equal(created.trigger,'timer')
console.log('PASS valid date exact IPC payload and receipt')
const rowId=rows[0].id;await find(n=>n.tagName==='button'&&n.textContent==='Редактировать').click();assert(!consent.checked);trigger.value='quota';trigger.onchange();assert(when.hidden);assert(!offset.disabled);offset.value='8';offset.oninput();consent.checked=true;await submit()
const edited=calls.find(c=>c[0]==='scheduled:edit')[1];assert.equal(edited.trigger,'quota');assert.equal(edited.offsetMinutes,8);assert.equal(edited.id,rowId)
console.log('PASS quota edit preserves exact row and fresh consent')
trigger.value='queue';trigger.onchange();assert(when.hidden&&offset.disabled);consent.checked=true;failList=true;await submit();failList=false
const queued=calls.filter(c=>c[0]==='scheduled:create').at(-1)[1];assert.equal(queued.trigger,'queue');assert.equal(queued.offsetMinutes,0);assert(find(n=>n.attrs.role==='status'&&n.textContent.includes('Сообщение сохранено')));assert(find(n=>n.attrs.role==='status'&&n.textContent.includes('Список недоступен')))
console.log('PASS queue, separate submission/list failure statuses')
canCreate=false;panel.sync();assert(!readiness.hidden);let before=createCount();consent.checked=true;await submit();assert.equal(createCount(),before);canCreate=true
console.log('PASS unavailable mode blocks submission with visible reason')
ctx.chatId='foreign';panel.sync();assert(!readiness.hidden);before=createCount();consent.checked=true;await submit();assert.equal(createCount(),before);ctx.chatId='c1';panel.sync()
console.log('PASS changed chat cannot silently reuse confirmed draft')
// New task; do not generate a new request identifier after an unknown result.
trigger.value='queue';trigger.onchange();attr('aria-label','Условие запуска');consent.checked=true;dropOnce=true;before=rows.length;await submit();assert.equal(rows.length,before+1)
const first=calls.filter(c=>c[0]==='scheduled:create').at(-1)[1];assert(find(n=>n.attrs.role==='status'&&n.textContent.includes('Ответ потерян')));await submit();const replay=calls.filter(c=>c[0]==='scheduled:create').at(-1)[1];assert.equal(replay.requestId,first.requestId);assert.equal(rows.length,before+1)
console.log('PASS lost reply replays exact durable request without duplicate')
