import assert from 'node:assert/strict'
class N{constructor(t){this.tagName=t.toUpperCase();this.children=[];this.attributes={};this.dataset={};this.value='';this._text='';this.className=''}set textContent(v){this._text=String(v);this.children=[]}get textContent(){return this._text+this.children.map(n=>n.textContent).join(' ')}append(...n){this.children.push(...n);for(const x of n)x.parentElement=this}replaceChildren(...n){this.children=[];this._text='';this.append(...n)}setAttribute(k,v){this.attributes[k]=v}}
globalThis.document={createElement:t=>new N(t)}
const {mountNotificationCenter}=await import('../renderer/notification-center.mjs')
const host=new N('main'),localButton=new N('button'),globalButton=new N('button'),localBadge=new N('small'),globalBadge=new N('small'),calls=[]
let allowed=true,sharing=false,proxyMinutes=20,events=[{eventId:'a'.repeat(64),type:'task-completed',at:Date.now(),severity:'info',source:'agent',provider:'codex',profileId:'primary',local:true,read:false,projectId:'p',chatId:'c'},{eventId:'b'.repeat(64),type:'proxy-outage',at:Date.now(),severity:'high',source:'proxy',profileId:'p2',local:false,read:false}]
const api=async(op,a)=>{calls.push([op,a]);if(op==='notifications:read')events=events.map(x=>(a.scope==='all'||x.local)&&(a.all||x.eventId===a.eventId)?{...x,read:true}:x);if(op==='notifications:sharing')sharing=a.enabled;if(op==='notifications:settings')proxyMinutes=a.proxyMinutes;return{healthy:true,sharing,sharingAvailable:true,proxyMinutes,localUnread:events.filter(x=>x.local&&!x.read).length,allUnread:events.filter(x=>!x.read).length,events:events.filter(x=>a.scope==='all'||x.local)}}
const center=mountNotificationCenter({host,localButton,globalButton,localBadge,globalBadge,call:api,profiles:async()=>({profiles:[{id:'primary',name:'Основной'},{id:'p2',name:'Второй'}]}),profileId:()=> 'primary',allowed:()=>allowed,openChat:ref=>calls.push(['open-chat',ref]),openProfile:id=>calls.push(['open-profile',id])})
const all=n=>[n,...n.children.flatMap(all)],find=p=>all(host).find(p),btn=t=>find(n=>n.tagName==='BUTTON'&&n.textContent===t),control=t=>find(n=>n.attributes['aria-label']===t),rows=()=>all(host).filter(n=>n.className==='nc-row'),wait=()=>new Promise(r=>setImmediate(r)),check=(v,t)=>{assert(v,t);console.log('PASS '+t)}
center.sync();await wait();check(localBadge.textContent==='1'&&globalBadge.textContent==='2','distinct real local/global badge counts')
center.activate('local');await wait();check(rows().length===1&&!rows()[0].textContent.includes('Прокси недоступен'),'local view contains own events only')
await btn('Открыть чат').onclick();check(calls.at(-1)[0]==='open-chat'&&calls.at(-1)[1].chatId==='c','local source navigation exact')
await btn('Прочитать').onclick();await wait();check(localBadge.hidden&&globalBadge.textContent==='1','read state from main response updates both badges')
btn('Все разрешённые').onclick();await wait();check(rows().length===2&&host.textContent.includes('Второй'),'same component displays permitted global profile')
check(all(host).filter(n=>n.tagName==='BUTTON'&&n.textContent==='Открыть чат').length===1&&!!btn('Открыть профиль'),'remote only open profile not foreign chat')
const filter=control('Важность');filter.value='high';filter.onchange();check(rows().length===1,'importance filter real row')
await btn('Прочитать все доступные').onclick();await wait();check(localBadge.hidden&&globalBadge.hidden,'global read-all confirmed by main')
await btn('Разрешить общую ленту профиля').onclick();await wait();check(host.textContent.includes('Отключить общую ленту'),'sharing only after IPC confirmation')
const threshold=control('Порог недоступности прокси');threshold.value='30';await threshold.onchange();await wait();check(calls.some(([op,a])=>op==='notifications:settings'&&a.proxyMinutes===30),'actual 30 minute setting request')
allowed=false;center.clear();check(localButton.hidden&&localBadge.hidden&&globalBadge.hidden&&rows().length===0,'clear removes private display and badges')

allowed=true;events=Array.from({length:5},(_,i)=>({eventId:'synthetic-'+i,type:i===4?'proxy-outage':'task-completed',at:Date.now()+i,severity:'info',source:'agent',provider:'codex',profileId:'primary',local:true,read:false}));host.replaceChildren()
const compact=mountNotificationCenter({host,localButton,globalButton,localBadge,globalBadge,call:api,profiles:async()=>[],profileId:()=> 'primary',allowed:()=>allowed,compactPreview:true})
compact.activate('all');await wait();check(rows().length===3&&rows()[0].textContent.includes('Прокси недоступен'),'compact latest three actual events sorted newest first')
btn('Все уведомления').onclick();check(rows().length===5,'compact expands all permitted events')
btn('Свернуть уведомления').onclick();check(rows().length===3,'compact collapses to newest three')
compact.clear()
