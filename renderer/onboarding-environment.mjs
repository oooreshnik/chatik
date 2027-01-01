import './onboarding-environment.css'
import {marks} from './provider-marks.mjs'
const PROVIDERS=[
 {id:'codex',label:'Codex',sub:'ChatGPT / OpenAI',icon:'C',note:'\u0410\u0433\u0435\u043d\u0442 \u0441 \u043b\u043e\u043a\u0430\u043b\u044c\u043d\u044b\u043c Codex CLI'},
 {id:'claude',label:'Claude Code',sub:'Anthropic',icon:'A',note:'\u0410\u0433\u0435\u043d\u0442 \u0432 \u0437\u0430\u0449\u0438\u0449\u0451\u043d\u043d\u043e\u0439 \u0440\u0430\u0431\u043e\u0447\u0435\u0439 \u0441\u0440\u0435\u0434\u0435'},
 {id:'antigravity',label:'Antigravity',sub:'Google',icon:'G',note:'\u041f\u043b\u0430\u043d\u0438\u0440\u0443\u0435\u043c\u0430\u044f \u0438\u043d\u0442\u0435\u0433\u0440\u0430\u0446\u0438\u044f'}
]
const names={codex:'Codex CLI',git:'Git',node:'Node.js',wsl:'WSL',claude:'Claude CLI (Windows)', 'protected-room':'\u0417\u0430\u0449\u0438\u0449\u0451\u043d\u043d\u0430\u044f \u0441\u0440\u0435\u0434\u0430 Chatik',agy:'Antigravity CLI (agy)',adapter:'\u0410\u0434\u0430\u043f\u0442\u0435\u0440 Chatik'}
const statuses={detected:'\u0424\u0430\u0439\u043b \u043d\u0430\u0439\u0434\u0435\u043d','not-detected':'\u041d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d',unknown:'\u041d\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043d\u043e',unverified:'\u041d\u0435 \u043f\u0440\u043e\u0432\u0435\u0440\u0435\u043d\u0430','not-supported':'\u041f\u043e\u043a\u0430 \u043d\u0435\u0442'}
const hints={
 codex:'\u0414\u043b\u044f \u0440\u0430\u0431\u043e\u0442\u044b \u043e\u0442\u043a\u0440\u043e\u0439\u0442\u0435 \u0426\u0435\u043d\u0442\u0440 \u0437\u0430\u0433\u0440\u0443\u0437\u043e\u043a Chatik, \u043f\u0440\u043e\u0432\u0435\u0440\u044c\u0442\u0435 Codex CLI \u0438 \u0432\u043e\u0439\u0434\u0438\u0442\u0435 \u0432 \u0441\u0432\u043e\u0439 \u0430\u043a\u043a\u0430\u0443\u043d\u0442 \u043e\u0442\u0434\u0435\u043b\u044c\u043d\u043e. Git \u0438 Node.js \u043d\u0443\u0436\u043d\u044b \u043d\u0435 \u0434\u043b\u044f \u0432\u0441\u0435\u0445 \u0437\u0430\u0434\u0430\u0447.',
 claude:'\u041f\u043e\u0441\u043b\u0435 \u043d\u0430\u0441\u0442\u0440\u043e\u0439\u043a\u0438 \u043f\u0440\u043e\u0444\u0438\u043b\u044f \u043e\u0442\u043a\u0440\u043e\u0439\u0442\u0435 \u0437\u0430\u0449\u0438\u0449\u0451\u043d\u043d\u0443\u044e \u0441\u0440\u0435\u0434\u0443 Chatik \u0438 \u043f\u0440\u043e\u0432\u0435\u0440\u044c\u0442\u0435 \u0435\u0451 \u0433\u043e\u0442\u043e\u0432\u043d\u043e\u0441\u0442\u044c. \u041d\u0430\u043b\u0438\u0447\u0438\u0435 Claude CLI \u0432 Windows \u043d\u0435 \u0434\u043e\u043a\u0430\u0437\u044b\u0432\u0430\u0435\u0442 \u0433\u043e\u0442\u043e\u0432\u043d\u043e\u0441\u0442\u044c \u0438\u0437\u043e\u043b\u0438\u0440\u043e\u0432\u0430\u043d\u043d\u043e\u0439 \u0441\u0440\u0435\u0434\u044b.',
 antigravity:'\u0412 \u044d\u0442\u043e\u0439 \u0432\u0435\u0440\u0441\u0438\u0438 \u043d\u0435\u0442 \u0440\u0430\u0431\u043e\u0447\u0435\u0433\u043e \u0430\u0434\u0430\u043f\u0442\u0435\u0440\u0430 Google Antigravity. \u041c\u043e\u0436\u043d\u043e \u0443\u043a\u0430\u0437\u0430\u0442\u044c \u0435\u0433\u043e \u043a\u0430\u043a \u0436\u0435\u043b\u0430\u0435\u043c\u044b\u0439, \u043d\u043e \u0437\u0430\u043f\u0443\u0441\u043a \u043f\u043e\u043a\u0430 \u043d\u0435\u0434\u043e\u0441\u0442\u0443\u043f\u0435\u043d.'
}
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}
export function normalizeEnvironment(value){
 const result=Object.create(null)
 for(const p of PROVIDERS){
  const row=value?.version===1&&Array.isArray(value.providers)?value.providers.find(x=>x?.id===p.id):null
  const allowed=p.id==='codex'?['codex','git','node']:p.id==='claude'?['wsl','claude','protected-room']:['agy','adapter']
  result[p.id]={integration:p.id==='antigravity'?'planned': ['supported','protected-environment','unknown'].includes(row?.integration)?row.integration:'unknown',checks:allowed.map(id=>{const c=Array.isArray(row?.checks)?row.checks.find(x=>x?.id===id):null;return {id,state:id==='adapter'?'not-supported':id==='protected-room'?'unverified':Object.hasOwn(statuses,c?.state)?c.state:'unknown',required:['codex','wsl','protected-room','adapter'].includes(id)}})}
 }
 return result
}
export function mountProviderOnboarding(choiceHost,environmentHost,{environment,desired=null,onChange=()=>{},refresh=async()=>environment}={}){
 let selected=PROVIDERS.some(p=>p.id===desired)?desired:null,view=normalizeEnvironment(environment),disposed=false,busy=false
 const box=el('div','po-provider-box'),cards=el('div','po-provider-cards');box.append(el('strong','po-provider-title','\u041a\u0430\u043a\u043e\u0439 AI-\u0430\u0433\u0435\u043d\u0442 \u0432\u044b \u0445\u043e\u0442\u0438\u0442\u0435 \u0438\u0441\u043f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u044c?'),cards)
 choiceHost.querySelector('.pw-field').before(box)
 const list=el('div','po-checklist'),desc=el('p','po-guidance'),refreshBtn=el('button','po-refresh','\u041e\u0431\u043d\u043e\u0432\u0438\u0442\u044c \u043f\u0440\u043e\u0432\u0435\u0440\u043a\u0443');refreshBtn.type='button'
 environmentHost.append(list,desc,refreshBtn)
 const buttons=[]
 for(const p of PROVIDERS){const b=el('button','po-provider-choice');b.type='button';b.dataset.provider=p.id;b.setAttribute('aria-pressed','false');const mark=el('span','po-provider-icon',p.icon),title=el('strong','',p.label),sub=el('small','',p.sub),note=el('span','po-provider-detail',p.note),badge=el('span','po-provider-badge');mark.innerHTML=marks[p.id];mark.setAttribute('aria-hidden','true');b.title=p.note;b.append(mark,title,sub,note,badge);cards.append(b);buttons.push({b,p,badge});b.onclick=()=>{selected=p.id;paint();onChange(selected)}}
 function paint(){
  for(const {b,p,badge} of buttons){b.setAttribute('aria-pressed',String(selected===p.id));const row=view[p.id];badge.textContent=row.integration==='planned'?'\u0412 \u043f\u043b\u0430\u043d\u0430\u0445':row.integration==='unknown'?'\u0422\u0440\u0435\u0431\u0443\u0435\u0442 \u043f\u0440\u043e\u0432\u0435\u0440\u043a\u0438':p.id==='codex'&&row.checks[0].state==='detected'?'\u0424\u0430\u0439\u043b CLI \u043d\u0430\u0439\u0434\u0435\u043d':'\u0422\u0440\u0435\u0431\u0443\u0435\u0442 \u043d\u0430\u0441\u0442\u0440\u043e\u0439\u043a\u0438'}
  list.replaceChildren();desc.textContent=selected?hints[selected]:''
  if(selected)for(const c of view[selected].checks){const row=el('div','po-check-row'),label=el('span','',names[c.id]),status=el('span','po-check-state',statuses[c.state]);status.dataset.state=c.state;row.append(label,status);list.append(row)}
  refreshBtn.disabled=busy||!selected
 }
 refreshBtn.onclick=async()=>{if(busy||disposed)return;busy=true;paint();try{const next=await refresh();if(!disposed)view=normalizeEnvironment(next)}catch{if(!disposed)view=normalizeEnvironment(null)}finally{busy=false;if(!disposed)paint()}}
 paint()
 return {value:()=>selected,dispose(){disposed=true;box.remove();list.remove();desc.remove();refreshBtn.remove()}}
}
