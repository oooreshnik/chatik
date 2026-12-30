import './result-contract.css'
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9._:-]{1,128}$/.test(v)
const keys=['profileId','projectId','chatId','turnId']
const scoped=s=>s&&keys.every(k=>id(s[k]))
const validKind=v=>['website','video','undetermined'].includes(v)
const validRel=(v,kind)=>typeof v==='string'&&v.length>0&&v.length<=2048&&v===v.trim()&&!/[:\\%?#\x00-\x1f\x7f<>|*"]/.test(v)&&!v.startsWith('/')&&v.split('/').every(x=>x&&!x.startsWith('.')&&!/^(?:node_modules|venv|__pycache__|credentials?|secrets?|private-keys?)$/i.test(x)&&!/[. ]$/.test(x)&&!/(?:^|[-_.\s])(?:secrets?|credentials?|auth|tokens?|passwords?|private(?:[-_ ]?keys?)?|api[-_ ]?keys?)(?:$|[-_.\s])/i.test(x))&&(kind==='website'?/\.html?$/i.test(v):kind==='video'?/\.mp4$/i.test(v):false)
export function normalizeResultContract(row){
 if(!row||row.version!==1||!scoped(row.scope)||!validKind(row.expected)||!['request','steer'].includes(row.source)||!Number.isSafeInteger(row.revision)||row.revision<1||row.revision>999||!['expected','fulfilled','unfulfilled','not-completed'].includes(row.status))return null
 const v={version:1,scope:Object.fromEntries(keys.map(k=>[k,row.scope[k]])),expected:row.expected,source:row.source,revision:row.revision,status:row.status}
 if(v.status==='fulfilled'){
  const r=row.result;if(!r||!validRel(r.rel,r.kind)||v.expected!=='undetermined'&&r.kind!==v.expected||!['right-preview','manual'].includes(row.presentation))return null
  v.result={kind:r.kind,rel:r.rel};v.presentation=row.presentation
 }
 return v
}
const labels={website:'\u0421\u0430\u0439\u0442 / \u0433\u0430\u043b\u0435\u0440\u0435\u044f',video:'\u0412\u0438\u0434\u0435\u043e MP4',undetermined:'\u0424\u043e\u0440\u043c\u0430\u0442 \u0443\u0442\u043e\u0447\u043d\u044f\u0435\u0442\u0441\u044f'}
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n}
export function resultContractCard(row,{scope,open}={}){
 const c=normalizeResultContract(row);if(!c||!scope||!keys.every(k=>scope[k]===c.scope[k]))return null
 const box=el('div','rc-contract');box.dataset.status=c.status;box.dataset.turn=c.scope.turnId
 const title=el('span','rc-title',c.status==='fulfilled'?'\u041e\u0441\u043d\u043e\u0432\u043d\u043e\u0439 \u0440\u0435\u0437\u0443\u043b\u044c\u0442\u0430\u0442':'\u0414\u043e\u0433\u043e\u0432\u043e\u0440 \u043d\u0430 \u0440\u0435\u0437\u0443\u043b\u044c\u0442\u0430\u0442')
 const label=el('strong','rc-label',labels[c.result?.kind||c.expected])
 box.append(title,label)
 if(c.source==='steer')box.append(el('small','rc-revision','\u0423\u0442\u043e\u0447\u043d\u0451\u043d \u00b7 '+c.revision))
 if(c.status==='fulfilled'){
  const b=el('button','rc-open','\u041e\u0442\u043a\u0440\u044b\u0442\u044c \u00b7 '+c.result.rel);b.type='button';b.onclick=()=>open?.(c);box.append(b)
 }else if(c.status==='unfulfilled')box.append(el('small','rc-revision','\u041e\u0441\u043d\u043e\u0432\u043d\u043e\u0439 \u0444\u0430\u0439\u043b \u043d\u0435 \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043d'))
 else if(c.status==='not-completed')box.append(el('small','rc-revision','\u0417\u0430\u0432\u0435\u0440\u0448\u0435\u043d\u0438\u0435 \u043d\u0435 \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043d\u043e'))
 return box
}
// Scope-aware once-per-completion controller; never reopens a historical result.
// Call only from the actual completed-turn event/return, never chat history paint.
export function createResultPresenter({context,eligible,open,currentResult}={}){
 const seen=new Set()
 const scopeMatch=(s,c)=>s&&c&&['profileId','projectId','chatId'].every(k=>s[k]===c.scope[k])&&typeof s.root==='string'&&s.root
 async function present(row,chatRoot,expectedEpoch){
  const c=normalizeResultContract(row)
  if(!c||c.status!=='fulfilled'||c.presentation!=='right-preview'||c.expected==='undetermined'||typeof chatRoot!=='string')return false
  const key=keys.map(k=>c.scope[k]).join('|')
  if(seen.has(key))return false
  seen.add(key);while(seen.size>256)seen.delete(seen.values().next().value)
  const before=context?.()
  if(!before?.epoch||expectedEpoch!==undefined&&before.epoch!==expectedEpoch)return false
  const still=()=>{const now=context?.();return !!scopeMatch(now,c)&&now.root===chatRoot&&before?.root===now.root&&now.epoch===before?.epoch&&eligible?.()===true&&currentResult?.(c)===true}
  if(!still())return false
  try{return await open?.(c,still)===true&&still()}catch{return false}
 }
 return {present,clear(){seen.clear()}}
}
