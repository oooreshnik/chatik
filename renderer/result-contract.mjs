import './result-contract.css'
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9._:-]{1,128}$/.test(v)
const keys=['profileId','projectId','chatId','turnId']
const scoped=s=>s&&keys.every(k=>id(s[k]))
const validKind=v=>['website','video','game','spreadsheet','slides','document','code','undetermined'].includes(v)
const validRel=(v,kind)=>typeof v==='string'&&v.length>0&&v.length<=2048&&v===v.trim()&&!/[:\\%?#\x00-\x1f\x7f<>|*"]/.test(v)&&!v.startsWith('/')&&v.split('/').every(x=>x&&!x.startsWith('.')&&!/^(?:node_modules|venv|__pycache__|credentials?|secrets?|private-keys?)$/i.test(x)&&!/[. ]$/.test(x)&&!/(?:^|[-_.\s])(?:secrets?|credentials?|auth|tokens?|passwords?|private(?:[-_ ]?keys?)?|api[-_ ]?keys?)(?:$|[-_.\s])/i.test(x))&&(kind==='website'?/\.html?$/i.test(v):kind==='video'?/\.(?:mp4|webm)$/i.test(v):false)
export function normalizeResultContract(row){
 if(!row||row.version!==1||!scoped(row.scope)||!validKind(row.expected)||!['request','steer'].includes(row.source)||!Number.isSafeInteger(row.revision)||row.revision<1||row.revision>999||!['expected','fulfilled','unfulfilled','not-completed'].includes(row.status))return null
 const v={version:1,scope:Object.fromEntries(keys.map(k=>[k,row.scope[k]])),expected:row.expected,source:row.source,revision:row.revision,status:row.status}
 if(v.status==='fulfilled'){
  const r=row.result;if(!r||!validRel(r.rel,r.kind)||v.expected!=='undetermined'&&r.kind!==v.expected||!['right-preview','manual'].includes(row.presentation))return null
  v.result={kind:r.kind,rel:r.rel};v.presentation=row.presentation
 }
 if(typeof row.reason==='string'&&Object.hasOwn(reasons,row.reason))v.reason=row.reason
 return v
}
const labels={website:'Сайт',video:'Видео',game:'Игра',spreadsheet:'Таблица',slides:'Презентация',document:'Документ',code:'Код'}
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n}
const reasons={
 'terminal-unverified':'Завершение задачи не подтверждено.',
 'evidence-unavailable':'Не удалось проверить результат в пределах проекта.',
 'invalid-marker':'Агент указал некорректный путь результата.',
 'contract-mismatch':'Указанный формат не совпадает с заданием.',
 'artifact-not-produced':'Новый или изменённый файл результата не найден.',
 'primary-unknown':'Основной файл не определён.',
 ambiguous:'Найдено несколько результатов. Откройте нужный файл вручную.',
 'artifact-changed':'Файл изменился после завершения задачи.',
 'artifact-denied':'Файл результата недоступен.'
}
export function resultContractCard(row,{scope,open,copy}={}){
 const c=normalizeResultContract(row);if(!c||!scope||!keys.every(k=>scope[k]===c.scope[k]))return null
 if(c.expected==='undetermined'&&!c.result)return null
 if(!['expected','fulfilled'].includes(c.status)&&!['website','video'].includes(c.expected))return null
 const box=el('div','rc-contract');box.dataset.status=c.status;box.dataset.turn=c.scope.turnId
 const title=el('span','rc-title',c.status==='fulfilled'?'Основной результат':c.status==='expected'?'По завершении покажу':'Ожидалось')
 const label=el('strong','rc-label',labels[c.result?.kind||c.expected])
 box.append(title,label)
 if(c.source==='steer')box.append(el('small','rc-revision','\u0423\u0442\u043e\u0447\u043d\u0451\u043d \u00b7 '+c.revision))
 if(c.status==='fulfilled'){
  const path=el('small','rc-path',c.result.rel);path.title=c.result.rel;box.append(path)
  const b=el('button','rc-open','Открыть');b.type='button';b.setAttribute('aria-label','Открыть '+c.result.rel);b.onclick=()=>open?.(c);box.append(b)
  if(copy){const p=el('button','rc-copy','Копировать путь');p.type='button';p.onclick=()=>copy(c);box.append(p)}
 }else if(c.status==='unfulfilled')box.append(el('small','rc-revision',reasons[c.reason]||'Основной файл не подтверждён'))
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
  if(!before?.epoch||typeof expectedEpoch!=='string'||before.epoch!==expectedEpoch)return false
  const still=()=>{const now=context?.();return !!scopeMatch(now,c)&&now.root===chatRoot&&before?.root===now.root&&now.epoch===before?.epoch&&eligible?.()===true&&currentResult?.(c)===true}
  if(!still())return false
  try{return await open?.(c,still)===true&&still()}catch{return false}
 }
 return {present,clear(){seen.clear()}}
}
