import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeActiveProjects,groupActiveProjects,activeProjectLabel,elapsedLabel,mountActiveProjects} from '../renderer/active-projects.mjs';
class Element{
 constructor(tag,doc){this.tagName=tag;this.ownerDocument=doc;this.children=[];this.parentElement=null;this.dataset={};this.attributes={};this.handlers={};this.hidden=false;this.disabled=false;this._text='';this.classes=new Set();this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x)}}
 set textContent(x){this._text=String(x);this.children=[]}get textContent(){return this._text+this.children.map(x=>x.textContent).join('')}
 append(...children){for(const x of children){x.parentElement=this;this.children.push(x)}}
 replaceChildren(...children){this.children=[];this._text='';this.append(...children)}
 insertAdjacentElement(_where,x){x.parentElement=this.parentElement;const a=this.parentElement.children;a.splice(a.indexOf(this)+1,0,x)}
 setAttribute(k,v){this.attributes[k]=String(v)} getAttribute(k){return this.attributes[k]}
 addEventListener(k,f){this.handlers[k]=f}removeEventListener(k){delete this.handlers[k]}
 remove(){const p=this.parentElement;if(p)p.children=p.children.filter(x=>x!==this);this.parentElement=null}
 focus(){this.ownerDocument.activeElement=this}
}
function fixture(openChat=async()=>true){
 const doc={activeElement:null,createElement:t=>new Element(t,doc)},env=doc.createElement('div'),local=doc.createElement('button'),more=doc.createElement('button'),host=doc.createElement('div');
 local.textContent='На этом ПК';const room=()=>44;local.onclick=room;more.textContent='· · ·';env.append(local,more);host.id='projectActivityPanel';
 let time=1000000,timers=new Map(),seq=0;const notices=[];
 const mod=mountActiveProjects({host,localStatus:local,openChat,notify:s=>notices.push(s),now:()=>time,setTimer:f=>{timers.set(++seq,f);return seq},clearTimer:id=>timers.delete(id)});
 const next=()=>{time+=1000;for(const f of timers.values())f()};
 const find=(cls,x=host)=>[...(x.className===cls?[x]:[]),...x.children.flatMap(n=>find(cls,n))];
 return {doc,env,local,more,host,mod,room,notices,next,find,trigger:env.children[1],timers};
}
const row=(projectId,chatId,turnId,extra={})=>({projectId,projectName:'Project '+projectId,chatId,chatTitle:'Chat '+chatId,turnId,provider:'codex',status:'running',startedAt:995000,updatedAt:999000,...extra});
const state={known:true,rows:[row('p1','c1','t1',{action:'testing'}),row('p1','c2','t2'),row('p2','c3','t3',{action:'editing'})]};
test('real distinct project count and existing controls preserved',async()=>{
 const calls=[],f=fixture(async t=>{calls.push(t);return true});
 f.mod.update(state);assert.equal(f.local.onclick,f.room);assert.equal(f.env.children[2],f.more);assert.equal(f.trigger.textContent,'· 2 проекта работают');
 f.trigger.onclick();assert.equal(f.host.hidden,false);assert.equal(f.trigger.getAttribute('aria-expanded'),'true');
 assert.equal(f.find('project-active-group').length,2);assert.equal(f.find('project-active-chat').length,3);
 assert(f.host.textContent.includes('Проверяет'));assert(f.host.textContent.includes('Вносит правки'));assert(f.host.textContent.includes('00:05'));
 f.next();assert(f.host.textContent.includes('00:06'));
 await f.find('project-active-chat')[2].onclick();assert.deepEqual(calls,[{projectId:'p2',chatId:'c3',turnId:'t3'}]);assert.equal(f.host.hidden,true);assert.equal(f.timers.size,0);
});
test('unknown, empty and conflicting snapshot never invent count',()=>{
 assert.equal(normalizeActiveProjects(null).known,false);assert.equal(normalizeActiveProjects({known:true,rows:[row('p1','c1','t1'),row('p2','c1','t1')]}).known,false);
 assert.equal(normalizeActiveProjects({known:true,rows:[row(''),row('p2','c2','t2')]}).known,false);
 assert.equal(groupActiveProjects(normalizeActiveProjects({known:true,rows:[row('p1','c1','t1'),row('p1','c1','t1')]})).length,1);
 const f=fixture();f.mod.update({known:false,rows:state.rows});assert.equal(f.trigger.textContent,'· Статус неизвестен');f.trigger.onclick();assert(f.host.textContent.includes('не подтверждён'));
 f.mod.update({known:true,rows:[]});assert.equal(f.trigger.textContent,'· Нет активных проектов');assert(f.host.textContent.includes('Нет подтверждённых'));
});
test('scope clear invalidates pending result, hides old metadata, preserves other control',async()=>{
 let resolve;const f=fixture(()=>new Promise(r=>resolve=r));f.mod.update(state);f.trigger.onclick();const pending=f.find('project-active-chat')[0].onclick();
 f.mod.clear();assert.equal(f.trigger.hidden,true);assert.equal(f.host.textContent,'');assert.equal(f.timers.size,0);
 f.mod.update({known:true,rows:[row('new','newChat','newTurn')]});resolve(false);await pending;
 assert.equal(f.trigger.textContent,'· 1 проект работает');assert.deepEqual(f.notices,[]);assert.equal(f.local.onclick,f.room);
});
test('stale row click refuses navigation; explicit denied open is honest',async()=>{
 const calls=[],f=fixture(t=>{calls.push(t);return false});f.mod.update(state);f.trigger.onclick();const old=f.find('project-active-chat')[2];
 f.mod.update({known:true,rows:[row('p1','c1','t1')]});await old.onclick();assert.equal(calls.length,0);assert(f.notices.includes('Задача уже недоступна.'));
 await f.find('project-active-chat')[0].onclick();assert(calls.length===1);assert(f.notices.some(s=>s.includes('недоступен')));
});
test('scope and keyboard, hidden local status never displays',()=>{
 const f=fixture();f.mod.update(state);f.trigger.onclick();let prevented=false;
 f.host.handlers.keydown({key:'Escape',preventDefault:()=>{prevented=true},stopPropagation(){}});
 assert(prevented);assert.equal(f.doc.activeElement,f.trigger);assert.equal(f.host.hidden,true);
 f.local.hidden=true;f.mod.update(state);assert.equal(f.trigger.hidden,true);f.mod.destroy();assert.equal(f.env.children.length,2);
});
test('Russian declension elapsed and unknown statuses',()=>{
 assert.equal(activeProjectLabel(1),'1 проект работает');assert.equal(activeProjectLabel(12),'12 проектов работают');assert.equal(activeProjectLabel(24),'24 проекта работают');assert.equal(elapsedLabel(1000,3662000),'1:01:01');assert.equal(elapsedLabel(null,1),'Время неизвестно');assert.equal(elapsedLabel(2000,1000),'Время неизвестно');
 const r=normalizeActiveProjects({known:true,rows:[row('p','c','t',{status:'__proto__',action:'raw private payload',provider:'constructor',projectName:'<script>\\u202e',startedAt:'fake'})]}).rows[0];
 assert.equal(r.status,'Состояние неизвестно');assert.equal(r.action,'');assert.equal(r.provider,'');assert.equal(r.startedAt,null);
});

