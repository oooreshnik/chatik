
import assert from 'node:assert/strict'
import {webcrypto} from 'node:crypto'
globalThis.crypto??=webcrypto
class Node {
 constructor(tag){this.tagName=tag.toUpperCase();this.className='';this.children=[];this.dataset={};this.style={};this.attributes={};this.value='';this._text='';this.checked=false;this.hidden=false;this.disabled=false}
 set textContent(v){this._text=String(v);this.children=[]}
 get textContent(){return this._text+this.children.map(n=>n.textContent).join(' ')}
 get options(){return this.children.filter(n=>n.tagName==='OPTION')}
 get firstElementChild(){return this.children[0]??null}
 contains(n){return n!=null&&all(this).includes(n)}
 focus(){document.activeElement=this}
 get classList(){return {add:(...c)=>{this.className=[...new Set([...this.className.split(' ').filter(Boolean),...c])].join(' ')},contains:c=>this.className.split(' ').includes(c)}}
 removeAttribute(k){delete this.attributes[k]}
 append(...n){this.children.push(...n);for(const x of n)x.parentElement=this}
 replaceChildren(...n){this.children=[];this._text='';this.append(...n)}
 setAttribute(k,v){this.attributes[k]=v}
 getAttribute(k){return this.attributes[k]??null}
 querySelectorAll(q){return all(this).filter(n=>q==='input:checked'?n.tagName==='INPUT'&&n.checked:false)}
}
const all=n=>[n,...n.children.flatMap(all)],find=(n,p)=>all(n).find(p),cls=(n,c)=>n.className.split(' ').includes(c)
globalThis.document={createElement:tag=>new Node(tag),activeElement:null}
const {mountDispatcher}=await import('../renderer/command-dispatcher.mjs')
const host=new Node('main'),calls=[],now=Date.now()
const roster=[{id:'primary',name:'Основной',current:true,running:true,status:'active',live:{authorized:true,provider:'Codex',model:'Demo',state:'working',projectName:'Нейроофис',taskName:'Серия 7',startedAt:now-72000,lastSeen:now,quotas:[{label:'5 часов',remainingPercent:75,resetAt:now+60000}]}},{id:'p1',name:'Сценарист',running:true,status:'active'},{id:'p2',name:'Разработчик',running:true,status:'active'},{id:'p3',name:'Архив',running:false,status:'archived'}]
let targets=[{profileId:'p1',epoch:'e1',busy:false,projects:[{projectId:'a',name:'Нейроофис',chats:[{chatId:'a1',title:'Серия 7',access:'read',status:'idle',canStart:true}]}]},{profileId:'p2',epoch:'e2',busy:false,projects:[{projectId:'b',name:'Чатик',chats:[{chatId:'b1',title:'Лендинг',access:'write',status:'idle',canStart:true}]}]}]
const config={available:false,configurable:true,enabled:false,senders:[],profiles:roster,currentProfileId:'primary'};let seq=0,voiceReady=true,scheduleCtx=null,schedRows=[],schedFail=false
const call=async(op,data)=>{calls.push([op,structuredClone(data)]);if(op==='command-center:schedule-list')return {profileId:'primary',rows:schedRows};if(op==='command-center:schedule-create'){if(schedFail){schedFail=false;throw Error('Missing reply')}const row={...data,id:'s-'+(++seq),revision:'r1',profileId:'primary',status:'planned',projectName:'Current',chatTitle:'Current chat',promptPreview:data.prompt,eligibleAt:data.dueAt??null,editable:true};schedRows.push(row);return {ok:true,row}};if(op==='command-center:control-config')return config;if(op==='command-center:control-targets')return targets;if(op==='command-center:control-submit'||op==='command-center:control-confirm')return{commandId:'command-'+(++seq),state:'queued'};if(op==='command-center:control-status')return{commandId:data.commandId,state:'started'};if(op==='command-center:control-discard')return true;if(op==='command-center:control-configure'){config.enabled=data.enabled;config.senders=data.senders;return config}throw Error(op)}
const controller=mountDispatcher({host,call,notify:t=>calls.push(['notice',t]),allowed:()=>true,profileId:()=>'primary',profiles:async()=>({profiles:roster}),openProfile:id=>calls.push(['open-profile',id]),openVoice:()=>calls.push(['voice']),voiceAvailable:()=>voiceReady,scheduleContext:()=>scheduleCtx})
const wait=()=>new Promise(r=>setImmediate(r)),check=(v,msg)=>{assert(v,msg);console.log('PASS '+msg)}
const control=title=>find(host,n=>n.attributes['aria-label']===title),button=title=>find(host,n=>n.tagName==='BUTTON'&&n.textContent===title),card=id=>find(host,n=>n.dataset.profileId===id)
const rows=state=>all(host).filter(n=>cls(n,'ccd-queue-row')&&n.dataset.state===state)
const change=(label,value)=>{const n=control(label);assert(n);n.value=value;n.onchange?.()}
const setup=(p,project,chat,prompt)=>{change('Профиль',p);change('Проект',project);change('Чат',chat);change('Действие','start');const n=control('Текст поручения');n.value=prompt;n.oninput();assert(!button('+ Подготовить поручение').disabled);button('+ Подготовить поручение').onclick()}
controller.activate();await wait()
check(all(host).filter(n=>cls(n,'ccd-profile-card')).length===4,'exact roster')
check(host.textContent.includes('Голосовое окно доступно')&&!button('◉  Windsurf').disabled,'single voice action available state visible');voiceReady=false;await controller.refresh(true);check(host.textContent.includes('Голосовое окно сейчас недоступно')&&button('◉  Windsurf').disabled,'disabled voice capability visible not tooltip only');voiceReady=true;await controller.refresh(true)
check(card('primary').textContent.includes('75%'),'real quota')
check(card('p1').textContent.includes('Остаток квоты: Неизвестно'),'unknown quota explicit')
check(card('p1').dataset.status==='idle','available receiver status')
setup('p1','a','a1','Проверить сценарий');setup('p2','b','b1','Начать сайт')
check(rows('draft').length===2,'two independent explicit drafts')
check(!calls.some(x=>x[0]==='command-center:control-submit'),'no send before confirmation')
button('Проверить поручения').onclick();check(!button('Подтвердить и отправить (2)').hidden,'explicit review')
await button('Подтвердить и отправить (2)').onclick();await wait()
const submits=calls.filter(x=>x[0]==='command-center:control-submit').map(x=>x[1])
check(submits.length===2&&submits[0].targetProfileId==='p1'&&submits[0].access==='read'&&submits[0].prompt==='Проверить сценарий'&&submits[1].targetProfileId==='p2'&&submits[1].access==='write'&&submits[1].chatId==='b1','exact target and access payload')
check(!submits.some(x=>Object.hasOwn(x,'identity')||Object.hasOwn(x,'root')),'no account proof/path payload')
setup('p1','a','a1','stale');targets=targets.map(t=>t.profileId==='p1'?{...t,epoch:'new-e1'}:t);await controller.refresh(true)
button('Проверить поручения').onclick();await button('Подтвердить и отправить (1)').onclick();await wait()
check(rows('rejected').length===1&&calls.filter(x=>x[0]==='command-center:control-submit').length===2,'stale target not sent')
const p={proposalId:'voice1',expiresAt:Date.now()+10000,targetProfileId:'p2',profileName:'Разработчик',projectId:'b',projectName:'Чатик',chatId:'b1',chatTitle:'Лендинг',kind:'start',access:'write',prompt:'Голосовое поручение'}
check(controller.voiceProposal(p)&&rows('draft').length===1,'voice proposal visible without send')
check(!calls.some(x=>x[0]==='command-center:control-confirm'),'voice not auto-executed')
await button('Подтвердить и отправить (1)').onclick();await wait()
check(calls.find(x=>x[0]==='command-center:control-confirm')[1].proposalId==='voice1','exact voice proposal confirm')
controller.voiceProposal({...p,proposalId:'voice2',prompt:'Не отправлять'});controller.voiceClear(['voice2'])
check(!host.textContent.includes('Не отправлять'),'voice clear revokes unconfirmed card')
const p2Input=find(host,n=>n.tagName==='INPUT'&&n.value==='p2');p2Input.checked=true;p2Input.onchange();await controller.refresh(true)
check(find(host,n=>n.tagName==='INPUT'&&n.value==='p2').checked,'permission checkbox survives polling')
await button('Сохранить разрешение').onclick();await wait()
check(calls.find(x=>x[0]==='command-center:control-configure')[1].senders[0]==='p2','explicit receiver opt-in scoped to sender')
roster[0].live.lastSeen=Date.now()-60000;await controller.refresh(true)
check(card('primary').dataset.status==='unknown'&&!card('primary').textContent.includes('75%'),'expired heartbeat hides task/quota, not fake current status')
targets=targets.map(t=>t.profileId==='p2'?{...t,busy:true,projects:[{projectId:'b',name:'Чатик',chats:[{chatId:'b1',title:'Лендинг',access:'write',status:'editing',turnId:'turn-b',canStart:false,canStop:true,canSteer:true}]}]}:t)
await controller.refresh(true);change('Профиль','p2');change('Проект','b');change('Чат','b1')
check(control('Действие').options.some(x=>x.value==='stop')&&control('Действие').options.some(x=>x.value==='steer')&&!control('Действие').options.some(x=>x.value==='start'),'only verified active-turn operations offered')
change('Действие','stop');button('+ Подготовить поручение').onclick();button('Проверить поручения').onclick();await button('Подтвердить и отправить (1)').onclick();await wait()
const stop=calls.filter(x=>x[0]==='command-center:control-submit').at(-1)[1]
check(stop.kind==='stop'&&stop.turnId==='turn-b'&&stop.chatId==='b1'&&stop.access==='read'&&!Object.hasOwn(stop,'prompt'),'stop has exact turn, read authority and no prompt')
targets=targets.map(t=>t.profileId==='p2'?{...t,projects:[{projectId:'b',name:'Чатик',canCreate:true,createAccess:['read','write'],chats:[]}]}:t)
await controller.refresh(true);change('Профиль','p2');change('Проект','b');change('Действие','create-chat')
const title=control('Название нового чата');check(!title.parentElement.hidden&&control('Чат').disabled,'new chat explicit title and no existing chat picker')
check(button('+ Подготовить поручение').disabled,'new title required');title.value='Новый сценарий';title.oninput();change('Доступ','write')
check(!button('+ Подготовить поручение').disabled,'new chat no prompt allowed');button('+ Подготовить поручение').onclick()
let n=calls.filter(x=>x[0]==='command-center:control-submit').length
button('Проверить поручения').onclick();await button('Подтвердить и отправить (1)').onclick();await wait()
const createPayload=calls.filter(x=>x[0]==='command-center:control-submit').at(-1)[1]
check(calls.filter(x=>x[0]==='command-center:control-submit').length===n+1&&createPayload.kind==='create-chat'&&createPayload.chatId===null&&createPayload.title==='Новый сценарий'&&createPayload.access==='write'&&!Object.hasOwn(createPayload,'prompt'),'exact create payload only after explicit review')
check(controller.voiceProposal({...p,proposalId:'newvoice',kind:'create-chat',chatId:null,title:'Новый чат голосом',prompt:''}),'voice create proposal with optional prompt')
controller.clear();check(rows('draft').length===0,'clear removes unconfirmed local drafts')
console.log('ALL SYNTHETIC DOM LOGIC CHECKS PASSED')

config.enabled=false;config.available=false;config.configurable=true;config.senders=[]
targets=[{profileId:'primary',local:true,epoch:'self',provider:'codex',busy:false,projects:[{projectId:'self-p',name:'Current',chats:[{chatId:'self-c',title:'Current chat',access:'read',status:'idle',canStart:true}]}]}]
controller.activate();await wait();await controller.refresh(true)
setup('primary','self-p','self-c','Local task')
button('Проверить поручения').onclick();await button('Подтвердить и отправить (1)').onclick();await wait()
const selfSubmit=calls.filter(x=>x[0]==='command-center:control-submit').at(-1)[1]
check(selfSubmit.targetProfileId==='primary'&&selfSubmit.projectId==='self-p'&&selfSubmit.chatId==='self-c'&&config.enabled===false,'current window can dispatch without peer ACL')


// 3.0 discoverable delayed launch; run on the real dispatcher module with a
// minimal DOM, deterministic offline IPC and no actual scheduler/provider call.
await wait();scheduleCtx={model:'mock-model',effort:'high'}
targets=[{profileId:'primary',local:true,epoch:'self',provider:'codex',busy:true,projects:[{projectId:'self-p',name:'Current',canCreate:true,createAccess:['read','write'],chats:[{chatId:'self-c',title:'Current chat',access:'read',status:'working',turnId:'turn-local',canStart:false,canStop:true}]}]}, {profileId:'p1',epoch:'peer1',busy:false,projects:[{projectId:'peer-p',name:'Peer',chats:[{chatId:'peer-c',title:'Peer chat',access:'write',status:'idle',canStart:true}]}]}]
await controller.refresh(true);change('Профиль','primary');change('Проект','')
const mode=k=>find(host,n=>cls(n,'ccd-launch-mode')&&n.dataset.trigger===k)
const shown=n=>!!n&&!n.hidden&&(!n.parentElement||shown(n.parentElement))
const reason=()=>find(host,n=>cls(n,'ccd-launch-status'))
const due=control('Дата и время запуска'),offset=control('Минут после сброса')
const scheduleBtn=()=>button('Подтвердить планирование')
const selectLocal=()=>{change('Профиль','primary');change('Проект','self-p');change('Чат','self-c');change('Действие','start')}
const textPrompt=v=>{const n=control('Текст поручения');n.value=v;n.oninput()}
const input=(n,v)=>{n.value=v;n.oninput?.();n.onchange?.()}
const localValue=m=>{const d=new Date(Date.now()+m*60000);return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
const creates=()=>calls.filter(x=>x[0]==='command-center:schedule-create').map(x=>x[1])
check(['now','timer','queue','quota'].every(k=>shown(mode(k)))&&mode('timer').disabled&&reason().textContent.length>0,'3.0 schedule choices visible before chat, explicit restriction')
selectLocal();check(!mode('timer').disabled&&mode('now').disabled,'3.0 timer allowed in busy local chat, immediate unavailable')
mode('timer').onclick();check(mode('timer').getAttribute('aria-pressed')==='true'&&shown(due)&&due.min&&Date.parse(due.value)>Date.now()&&find(host,n=>cls(n,'ccd-zone')).textContent.includes('UTC'),'3.0 date/time shown with min, future default, local zone')
textPrompt('Verify timer');input(due,'');check(scheduleBtn().disabled,'3.0 empty time rejected');await scheduleBtn().onclick();check(creates().length===0,'3.0 bypass click does not send empty date')
input(due,localValue(-60));check(scheduleBtn().disabled,'3.0 past time rejected');await scheduleBtn().onclick();check(creates().length===0,'3.0 bypass click does not send past date')
input(due,localValue(366*24*60));check(scheduleBtn().disabled,'3.0 >1 year rejected')
if(Intl.DateTimeFormat().resolvedOptions().timeZone==='America/New_York'){
 const now=new Date(),year=now.getFullYear();let d=new Date(year,2,1);d.setDate(1+(7-d.getDay())%7+7);let v=year+'-03-'+String(d.getDate()).padStart(2,'0')+'T02:30';
 if(Date.parse(v)>Date.now()&&Date.parse(v)<=Date.now()+365*86400000){input(due,v);check(scheduleBtn().disabled,'3.0 nonexistent daylight-saving local time rejected')}
}
find(host,n=>cls(n,'ccd-preset')&&n.dataset.preset==='15m').onclick();check(Date.parse(due.value)-Date.now()>=14*60000&&Date.parse(due.value)-Date.now()<=16*60000,'3.0 fifteen minute local preset')
input(due,localValue(87));const dueAt=Date.parse(due.value)
check(!scheduleBtn().disabled&&shown(find(host,n=>cls(n,'ccd-schedule-confirm')))&&creates().length===0,'3.0 explicit schedule confirmation before IPC')
schedFail=true;await scheduleBtn().onclick();check(creates().length===1&&!scheduleBtn().disabled&&control('Текст поручения').value==='Verify timer','3.0 lost receipt preserves draft')
await scheduleBtn().onclick();check(creates().length===2&&creates()[0].requestId===creates()[1].requestId&&creates()[1].trigger==='timer'&&creates()[1].dueAt===dueAt&&creates()[1].targetProfileId==='primary'&&creates()[1].projectId==='self-p'&&creates()[1].chatId==='self-c'&&creates()[1].model==='mock-model'&&creates()[1].effort==='high'&&creates()[1].access==='read'&&creates()[1].missedPolicy==='pause','3.0 exact timer scope, epoch and receipt replay')
check(shown(button('К расписанию'))&&all(host).some(n=>cls(n,'ct-row')&&n.dataset.status==='planned'),'3.0 confirmed schedule and immediate timeline link')
mode('quota').onclick();textPrompt('Quota');input(offset,'181');check(scheduleBtn().disabled,'3.0 quota offset maximum');input(offset,'5');await scheduleBtn().onclick();check(creates().at(-1).trigger==='quota'&&creates().at(-1).offsetMinutes===5&&!Object.hasOwn(creates().at(-1),'dueAt'),'3.0 quota path exact payload')
mode('queue').onclick();textPrompt('Wait free');await scheduleBtn().onclick();check(creates().at(-1).trigger==='queue'&&!Object.hasOwn(creates().at(-1),'dueAt')&&!Object.hasOwn(creates().at(-1),'offsetMinutes'),'3.0 queue path exact payload')
change('Профиль','p1');change('Проект','peer-p');change('Чат','peer-c');change('Действие','start');check(mode('timer').disabled&&shown(reason())&&reason().textContent.includes('текущем профиле')&&!mode('now').disabled&&!shown(due),'3.0 other profile cannot schedule, reason visible, immediate remains')
selectLocal();mode('timer').onclick();textPrompt('Pending');scheduleCtx=null;await controller.refresh(true);check(mode('timer').disabled&&shown(reason())&&!creates().some(c=>c.prompt==='Pending'),'3.0 missing context blocks scheduling')
scheduleCtx={model:'mock-model',effort:'high'};await controller.refresh(true);change('Действие','start');mode('timer').onclick();const nBefore=creates().length;targets=targets.map(t=>t.profileId==='primary'?{...t,stale:true}:t);await controller.refresh(true);check(mode('timer').disabled&&shown(reason())&&!creates().some(c=>c.prompt==='Pending'),'3.0 stale scope never silently switches launch to now')
check(creates().length===nBefore,'3.0 no automatic mutation on invalidated context')
console.log('ALL CHATIK 3.0 TIMER DOM CHECKS PASSED')
