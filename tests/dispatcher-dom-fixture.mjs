
import assert from 'node:assert/strict'
import {webcrypto} from 'node:crypto'
globalThis.crypto??=webcrypto
class Node {
 constructor(tag){this.tagName=tag.toUpperCase();this.className='';this.children=[];this.dataset={};this.style={};this.attributes={};this.value='';this._text='';this.checked=false;this.hidden=false;this.disabled=false}
 set textContent(v){this._text=String(v);this.children=[]}
 get textContent(){return this._text+this.children.map(n=>n.textContent).join(' ')}
 get options(){return this.children.filter(n=>n.tagName==='OPTION')}
 append(...n){this.children.push(...n);for(const x of n)x.parentElement=this}
 replaceChildren(...n){this.children=[];this._text='';this.append(...n)}
 setAttribute(k,v){this.attributes[k]=v}
 getAttribute(k){return this.attributes[k]??null}
 querySelectorAll(q){return all(this).filter(n=>q==='input:checked'?n.tagName==='INPUT'&&n.checked:false)}
}
const all=n=>[n,...n.children.flatMap(all)],find=(n,p)=>all(n).find(p),cls=(n,c)=>n.className.split(' ').includes(c)
globalThis.document={createElement:tag=>new Node(tag)}
const {mountDispatcher}=await import('../renderer/command-dispatcher.mjs')
const host=new Node('main'),calls=[],now=Date.now()
const roster=[{id:'primary',name:'Основной',current:true,running:true,status:'active',live:{authorized:true,provider:'Codex',model:'Demo',state:'working',projectName:'Нейроофис',taskName:'Серия 7',startedAt:now-72000,lastSeen:now,quotas:[{label:'5 часов',remainingPercent:75,resetAt:now+60000}]}},{id:'p1',name:'Сценарист',running:true,status:'active'},{id:'p2',name:'Разработчик',running:true,status:'active'},{id:'p3',name:'Архив',running:false,status:'archived'}]
let targets=[{profileId:'p1',epoch:'e1',busy:false,projects:[{projectId:'a',name:'Нейроофис',chats:[{chatId:'a1',title:'Серия 7',access:'read',status:'idle',canStart:true}]}]},{profileId:'p2',epoch:'e2',busy:false,projects:[{projectId:'b',name:'Чатик',chats:[{chatId:'b1',title:'Лендинг',access:'write',status:'idle',canStart:true}]}]}]
const config={available:false,configurable:true,enabled:false,senders:[],profiles:roster,currentProfileId:'primary'};let seq=0,voiceReady=true
const call=async(op,data)=>{calls.push([op,structuredClone(data)]);if(op==='command-center:schedule-list')return {profileId:'primary',rows:[]};if(op==='command-center:control-config')return config;if(op==='command-center:control-targets')return targets;if(op==='command-center:control-submit'||op==='command-center:control-confirm')return{commandId:'command-'+(++seq),state:'queued'};if(op==='command-center:control-status')return{commandId:data.commandId,state:'started'};if(op==='command-center:control-discard')return true;if(op==='command-center:control-configure'){config.enabled=data.enabled;config.senders=data.senders;return config}throw Error(op)}
const controller=mountDispatcher({host,call,notify:t=>calls.push(['notice',t]),allowed:()=>true,profileId:()=>'primary',profiles:async()=>({profiles:roster}),openProfile:id=>calls.push(['open-profile',id]),openVoice:()=>calls.push(['voice']),voiceAvailable:()=>voiceReady})
const wait=()=>new Promise(r=>setImmediate(r)),check=(v,msg)=>{assert(v,msg);console.log('PASS '+msg)}
const control=title=>find(host,n=>n.attributes['aria-label']===title),button=title=>find(host,n=>n.tagName==='BUTTON'&&n.textContent===title),card=id=>find(host,n=>n.dataset.profileId===id)
const rows=state=>all(host).filter(n=>cls(n,'ccd-queue-row')&&n.dataset.state===state)
const change=(label,value)=>{const n=control(label);assert(n);n.value=value;n.onchange?.()}
const setup=(p,project,chat,prompt)=>{change('Профиль',p);change('Проект',project);change('Чат',chat);change('Действие','start');const n=control('Текст поручения');n.value=prompt;n.oninput();assert(!button('+ Подготовить поручение').disabled);button('+ Подготовить поручение').onclick()}
controller.activate();await wait()
check(all(host).filter(n=>cls(n,'ccd-profile-card')).length===4,'exact roster')
check(host.textContent.includes('Голосовое окно доступно')&&!button('◉  Голосовой Чатик').disabled,'single voice action available state visible');voiceReady=false;await controller.refresh(true);check(host.textContent.includes('Голосовое окно сейчас недоступно')&&button('◉  Голосовой Чатик').disabled,'disabled voice capability visible not tooltip only');voiceReady=true;await controller.refresh(true)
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
