import {composerIntent,createComposerSteer} from '../renderer/composer-action.mjs'
import {mountSubagents} from '../renderer/subagent-view.mjs'
import '../renderer/composer-action.css'
import '../renderer/subagent-view.css'
const q=s=>document.querySelector(s),input=q('#prompt'),send=q('#send'),calls=[]
let ctx={profileId:'p',root:'root',chatId:'chat',working:false,turn:null},resolve,childRows=[],service={available:true,canStart:true,maxActive:2,roles:[{id:'review',label:'Review'}]}
const read=()=>({...ctx,text:input.value,files:0})
const sync=()=>{const a=composerIntent({...read(),pending:steer.pending()});send.dataset.intent=a.kind;send.textContent=a.icon;send.title=a.label;send.disabled=a.disabled}
const steer=createComposerSteer({read,send:a=>{calls.push(['steer',a]);return new Promise(r=>resolve=r)},clear:()=>input.value='',onChange:sync})
q('#composer').onsubmit=e=>{e.preventDefault();const a=composerIntent({...read(),pending:steer.pending()});if(a.disabled)return;if(a.kind==='steer')steer.run();if(a.kind==='stop')calls.push(['stop',ctx.turn.id]);if(a.kind==='send')calls.push(['send',input.value])}
q('#enqueue').onclick=()=>calls.push(['queue',input.value]);q('#enqueue').hidden=false
input.oninput=sync;input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!ctx.working||input.value.trim())q('#composer').requestSubmit()}}
const sub=mountSubagents({host:q('#subagentsHost'),call:async(op,a)=>{calls.push([op,a]);if(op==='subagents:state')return {...service,rows:childRows};if(op==='subagents:start')return{cancelled:true};if(op==='subagents:stop')return {...childRows.find(r=>r.id===a.id),status:'cancelled',terminalVerified:true}}})
const row=(id,chatId='chat',status='running')=>({id,chatId,projectId:'project',provider:'codex',access:'read',role:'review',label:id,status,prompt:'fixture',startedAt:Date.now(),updatedAt:Date.now()})
window.fixture={calls,busy:(p='codex')=>{ctx={...ctx,working:true,turn:{id:'turn',chatId:ctx.chatId,root:ctx.root,provider:p}};sync()},setText:x=>{input.value=x;input.dispatchEvent(new Event('input',{bubbles:true}))},accept:()=>resolve(),children:async()=>{childRows=[row('a'),row('b','chat','completed')];await sub.select({profileId:'p',projectId:'project',chatId:'chat'},childRows)},foreign:()=>sub.event({kind:'subagent:change',chatId:'foreign',projectId:'project',child:row('foreign','foreign')}),end:()=>sub.event({kind:'subagent:change',chatId:'chat',projectId:'project',child:row('a','chat','completed')}),switchChat:async()=>{ctx={...ctx,chatId:'other',turn:null,working:false};input.value='other draft';sync();childRows=[];await sub.select({profileId:'p',projectId:'project',chatId:'other'},[])}}
sync()
