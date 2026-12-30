import test from 'node:test';
import assert from 'node:assert/strict';
import {createLimitTracker,POLL_INTERVAL} from '../renderer/codex-limits.mjs';
import {formatResetTime,compactCodexModel,mountCompactCodexReset} from '../renderer/compact-codex-reset.mjs';
const T=Date.UTC(2026,1,1,12),M=60000,H=60*M;
function tracker(rows){const t=createLimitTracker();t.accept(rows,T,t.token());return t}
const sample=()=>tracker([{windowMins:300,percent:52,until:T+83*M},{windowMins:10080,percent:90,until:T+5*H}]);
test('five-hour percentage and reset from same authoritative row, not weekly minimum',()=>{
 const t=sample(),m=compactCodexModel({signed:true,view:t.view(T)},T);
 assert.equal(m.period,'five');assert.equal(m.percent,'48%');assert.equal(m.reset,'1 ч 23 мин');assert(m.label.includes('5 часов'));assert(!m.label.includes('10%'));
});
test('weekly exhaustion remains explicit even when five-hour percent is displayed',()=>{
 const t=tracker([{label:'5 часов',percent:52,until:T+H},{label:'7 дней',percent:100,until:T+H}]);
 const m=compactCodexModel({signed:true,view:t.view(T)},T);
 assert.equal(m.percent,'48%');assert.equal(m.reset,'1 ч');assert.equal(m.critical,true);assert.equal(m.weeklyExhausted,true);assert(m.label.includes('недельный лимит исчерпан'));
});
test('fallback only fresh weekly; unknown/missing reset never invented',()=>{
 const t=tracker([{label:'5 часов',percent:52,until:T-1},{label:'7 дней',percent:75,until:T+H}]);
 const m=compactCodexModel({signed:true,view:t.view(T)},T);assert.equal(m.period,'week');assert.equal(m.percent,'25%');assert.equal(m.reset,null);assert(m.label.includes('7 дней'));
 const empty=tracker([{label:'5 часов',percent:52,until:0}]);assert.equal(compactCodexModel({signed:true,view:empty.view(T)},T).reset,null);
 assert.equal(compactCodexModel({signed:false,view:t.view(T)},T).percent,'—');
 assert.equal(compactCodexModel({signed:true,view:t.view(T+2*POLL_INTERVAL+1)},T+2*POLL_INTERVAL+1).percent,'—');
 t.fail('failed',t.token());assert.equal(compactCodexModel({signed:true,view:t.view(T)},T).period,'unknown');
});
test('countdown local expiry switches to real weekly fallback and never negative',()=>{
 const t=tracker([{windowMins:300,percent:52,until:T+90*1000},{windowMins:10080,percent:80,until:T+H}]);
 const v=t.view(T);assert.equal(compactCodexModel({signed:true,view:v},T+45*1000).reset,'1 мин');
 const m=compactCodexModel({signed:true,view:v},T+90*1000);assert.equal(m.period,'week');assert.equal(m.reset,null);assert.equal(m.percent,'20%');
 assert.equal(formatResetTime(T,T),null);assert.equal(formatResetTime(T-1,T),null);assert.equal(formatResetTime(NaN,T),null);
 assert.equal(formatResetTime(T+H,T),'1 ч');
});
class E{
 constructor(doc){this.ownerDocument=doc;this.children=[];this.dataset={};this.a={};this._text='';this.title=''}
 set textContent(x){this._text=String(x);this.children=[]}get textContent(){return this._text+this.children.map(x=>x.textContent).join('')}
 append(...x){this.children.push(...x)}replaceChildren(...x){this.children=x;this._text=''}
 setAttribute(k,v){this.a[k]=v}getAttribute(k){return this.a[k]??null}removeAttribute(k){delete this.a[k]}
}
test('DOM controller local tick, truthful expiry, accessibility, clear on provider/identity switch',()=>{
 const doc={createElement:()=>new E(doc)},host=new E(doc),button=new E(doc);button.title='Лимиты';button.setAttribute('aria-label','Лимиты');
 let now=T,seq=0,timers=new Map();
 const c=mountCompactCodexReset({host,button,now:()=>now,setTimer:f=>{timers.set(++seq,f);return seq},clearTimer:id=>timers.delete(id)});
 const tick=()=>{for(const f of [...timers.values()])f()};
 const t=tracker([{label:'5 часов',percent:52,until:T+61*1000},{label:'7 дней',percent:100,until:T+H}]);
 c.update({signed:true,view:t.view(T)});
 assert.equal(host.textContent,'48%◷(2 мин)');assert.equal(host.dataset.codexCritical,'true');assert(button.getAttribute('aria-label').includes('5 часов'));
 assert.equal(timers.size,1);now+=2000;tick();assert(host.textContent.includes('(1 мин)'));
 c.update({signed:true,view:t.view(T)});assert.equal(timers.size,1);
 now=T+61000;tick();assert.equal(host.textContent,'0%');assert.equal(host.dataset.codexWindow,'week');assert(button.title.includes('7 дней'));
 c.clear();assert.equal(timers.size,0);assert.equal(host.textContent,'');assert.equal(button.title,'Лимиты');assert.equal(button.getAttribute('aria-label'),'Лимиты');
 c.update({signed:false,view:t.view(T)});assert.equal(host.textContent,'—');assert.equal(timers.size,0);
 c.destroy();assert.equal(host.textContent,'');
});

