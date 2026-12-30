import assert from 'node:assert/strict'
class N{constructor(t){this.tagName=t.toUpperCase();this.children=[];this.dataset={};this.attributes={};this.value='';this._text=''}set textContent(v){this._text=String(v);this.children=[]}get textContent(){return this._text+this.children.map(n=>n.textContent).join(' ')}append(...n){this.children.push(...n);for(const x of n)x.parentElement=this}setAttribute(k,v){this.attributes[k]=v}querySelector(t){return this.children.find(x=>x.tagName===t.toUpperCase())}showModal(){this.open=true}close(){this.open=false}}
const body=new N('body'),button=new N('button');button.append(new N('span'));globalThis.document={body,createElement:t=>new N(t)}
const {mountAlarm,nextTime}=await import('../renderer/alarm-view.mjs')
let clock=new Date(2027,0,3,8,0).getTime()
const calls=[],tone=[],notices=[];let current={status:'idle',dueAt:null},allow=true
const api=async(op,a)=>{calls.push([op,a]);if(op==='alarm:set')current={status:'armed',dueAt:new Date(a.localDateTime).valueOf(),localDateTime:a.localDateTime};if(op==='alarm:cancel')current={...current,status:'cancelled'};if(op==='alarm:dismiss')current={...current,status:'dismissed'};return current}
const ui=mountAlarm({button,call:api,allowed:()=>allow,notify:x=>notices.push(x),now:()=>clock,tone:()=>{tone.push('play');return()=>tone.push('stop')}})
const all=n=>[n,...n.children.flatMap(all)],find=p=>all(body).find(p),btn=t=>find(n=>n.tagName==='BUTTON'&&n.textContent===t),control=t=>find(n=>n.attributes['aria-label']===t),wait=()=>new Promise(r=>setImmediate(r)),check=(v,t)=>{assert(v,t);console.log('PASS '+t)}
await ui.sync();check(button.dataset.alarmState==='idle'&&tone.length===0,'real idle state no sound')
button.onclick();await wait();const date=control('Дата и время будильника');date.value='2027-01-03T08:30';date.oninput();await btn('Установить по дате').onclick();check(calls.at(-1)[0]==='alarm:set'&&calls.at(-1)[1].localDateTime===date.value&&button.textContent.includes('08:30'),'explicit date and actual returned time')
check(tone.length===0,'no sound for armed state')
clock=current.dueAt;const ringing={...current,status:'ringing',firedAt:clock};current=ringing;await ui.sync();ui.event(ringing);ui.event(ringing);check(tone.filter(x=>x==='play').length===1&&notices.length===1,'fresh sync recovery and duplicate live event rings once')
await btn('Выключить сигнал').onclick();check(tone.includes('stop')&&button.dataset.alarmState==='dismissed','dismiss real main state stops signal')
current={...current,status:'missed'};ui.event(current);check(tone.filter(x=>x==='play').length===1&&button.dataset.alarmState==='missed','missed alarm silent')
await btn('Закрыть отметку').onclick();check(button.dataset.alarmState==='dismissed','missed dismiss')
check(nextTime('08:00',new Date(2027,0,3,9,0).valueOf())==='2027-01-04T08:00','next occurrence tomorrow')
check(nextTime('11:00',new Date(2027,0,3,9,0).valueOf())==='2027-01-03T11:00','next occurrence today')
check(!nextTime('25:00'),'reject malformed HH:mm')
current={...ringing,dueAt:clock-180000,firedAt:clock-180000};await ui.sync();check(tone.filter(x=>x==='play').length===1,'stale ringing remains visible but silent')
allow=false;ui.clear();check(button.hidden&&!ui.dialog.open,'logout clears presentation')

allow=true;const oldTag='a'.repeat(64),newTag='b'.repeat(64);current={status:'idle',dueAt:null,scopeTag:newTag};
ui.event({status:'missed',dueAt:clock-1000,scopeTag:oldTag});check(button.dataset.alarmState!=='missed','late scoped event before sync ignored');
await ui.sync();check(button.dataset.alarmState==='idle','fresh authenticated scope displays idle');
ui.event({status:'missed',dueAt:clock-1000,scopeTag:oldTag});check(button.dataset.alarmState==='idle','foreign missed event ignored');
ui.event({status:'missed',dueAt:clock-1000,scopeTag:newTag});check(button.dataset.alarmState==='missed','same-account missed visible');
ui.clear();current={status:'idle',dueAt:null,scopeTag:oldTag};await ui.sync();
ui.event({status:'ringing',dueAt:clock,firedAt:clock,scopeTag:newTag});check(button.dataset.alarmState==='idle'&&tone.filter(x=>x==='play').length===1,'old-account delayed ring cannot play after switch');

