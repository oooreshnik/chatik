import assert from 'node:assert/strict'
import {webcrypto} from 'node:crypto'
globalThis.crypto??=webcrypto
class Node{
 constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.attributes={};this.value='';this._text='';this.handlers={}}
 set textContent(x){this._text=String(x);this.children=[]}get textContent(){return this._text+this.children.map(n=>n.textContent).join(' ')}
 append(...n){this.children.push(...n);for(const x of n)x.parentElement=this}
 replaceChildren(...n){this.children=[];this._text='';this.append(...n)}
 setAttribute(k,v){this.attributes[k]=v}
 addEventListener(k,f){this.handlers[k]=f}
 showModal(){this.open=true}close(){this.open=false;this.handlers.close?.()}
}
const body=new Node('body')
globalThis.document={body,createElement:t=>new Node(t)}
const {mountCloudChat}=await import('../renderer/cloud-chat.mjs')
const calls=[],button=new Node('button');let scope='a',available=false,linked=false,state='running'
const chat={chatId:'c',projectId:'p',title:'Тест'},job=()=>({jobId:'j',chatId:'c',projectId:'p',state,createdAt:Date.now()})
const api=async(op,a)=>{calls.push([op,a]);switch(op){
case 'cloud:link-status':return {linked}
case 'cloud:link':linked=true;return {linked:true}
case 'cloud:unlink':linked=false;return {linked:false,revoked:true}
case 'cloud:capabilities':return {available,modes:[{id:'lite',available},{id:'pro',available:false}]}
case 'cloud:projects':return{projects:[{projectId:'p',name:'Проект'}]}
case 'cloud:chats':return{chats:[chat]}
case 'cloud:messages':return{messages:[{role:'assistant',text:'<script>not executable</script>'}]}
case 'cloud:jobs':return{jobs:[job()]}
case 'cloud:job':return{job:job()}
case 'cloud:events':return{events:[{seq:1,kind:'log',text:'actual mock event'}],nextCursor:1}
case 'cloud:artifacts':return{artifacts:[{artifactId:'x',name:'result.txt',size:8}]}
case 'cloud:create-job':return{job:job()}
case 'cloud:create-chat':return{chat}
case 'cloud:cancel-job':state='cancel-requested';return{job:job()}
case 'cloud:download-artifact':return{saved:true}
default:throw Error(op)
}}
const ui=mountCloudChat({button,call:api,accountScope:()=>scope})
const all=n=>[n,...n.children.flatMap(all)],find=(p)=>all(body).find(p),control=(label)=>find(n=>n.attributes['aria-label']===label),btn=t=>find(n=>n.tagName==='BUTTON'&&n.textContent===t),wait=()=>new Promise(r=>setImmediate(r)),check=(v,t)=>{assert(v,t);console.log('PASS '+t)}
const choose=async(label,val)=>{const n=control(label);n.value=val;n.onchange?.();await wait()}
button.onclick();await wait();check(body.textContent.includes('аккаунт не связан')&&control('Облачное поручение').disabled,'unlinked server truthfully unavailable');check(calls.length===1,'no project calls before capability')
available=true;const code=control('Одноразовый код связи');code.value='x'.repeat(43);code.oninput();btn('Связать аккаунт').onclick();await wait();await wait();check(calls.some(([op,a])=>op==='cloud:link'&&a.code.length===43)&&code.value==='','explicit one-time linking clears code');check(body.textContent.includes('Связь с облачным сервером подтверждена'),'server mock capabilities explicit')
await choose('Облачный проект','p');await choose('Облачный чат','c')
check(body.textContent.includes('<script>not executable</script>'),'text content rendered inert')
const p=control('Облачное поручение');p.value='task';p.oninput();check(!btn('Запустить облачную задачу').disabled,'only verified mode allows task')
btn('Запустить облачную задачу').onclick();await wait();check(calls.some(([op,a])=>op==='cloud:create-job'&&a.projectId==='p'&&a.chatId==='c'&&a.mode==='lite'&&a.requestId),'scoped task request')
check(body.textContent.includes('actual mock event'),'real backend event displayed');btn('Запросить отмену').onclick();await wait();check(body.textContent.includes('Запрошена отмена'),'cancel request not invented completed')
btn('Скачать…').onclick();await wait();check(body.textContent.includes('Файл сохранён.'),'native download acknowledgement')
ui.clear();check(!ui.dialog.open&&!body.textContent.includes('actual mock event'),'close clears private history')
scope='b';available=false;linked=false;button.onclick();await wait();check(!body.textContent.includes('actual mock event'),'account switch does not reuse history');ui.clear()
