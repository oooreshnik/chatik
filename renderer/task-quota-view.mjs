// Account-wide quota window delta: percentage points of total window, shown as lost capacity.
export function quotaBadges(quota){
 if(!['shared','account-estimate'].includes(quota?.status)||!Array.isArray(quota.windows))return []
 const formatter=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2})
 return quota.windows.filter(w=>typeof w?.label==='string'&&Number.isFinite(w.points)&&w.points>=0&&w.points<=100).map(w=>{
  const pct=formatter.format(w.points)+'%',window=w.label==='5 часов'?'всего пятичасового лимита':w.label==='7 дней'?'всего семидневного лимита':'полного лимита окна «'+w.label+'»'
  const note=(quota.status==='shared'?'Общий расход аккаунта; параллельная работа. ':'Изменение общего счётчика аккаунта, не расход отдельной задачи. ')+'Израсходовано '+pct+' '+window+'; это доля полного лимита, а не процент от прежнего остатка.'
  return {label:w.label,value:(w.points>0?'−':'')+pct,note}
 })
}
export function taskQuotaRow(quota){
 const badges=quotaBadges(quota);if(!badges.length)return null
 const row=document.createElement('small');row.className='task-quota-row'
 const label=document.createElement('span');label.textContent=quota.status==='shared'?'Общий расход лимита (параллельная работа):':'Общий расход аккаунта между замерами (не расход задачи):';row.append(label)
 const list=document.createElement('span');list.className='task-quota-badges'
 for(const b of badges){const chip=document.createElement('span');chip.className='task-quota-badge';chip.title=b.note;chip.setAttribute('aria-label',b.label+': '+b.value+'. '+b.note);const val=document.createElement('strong');val.textContent=b.value;chip.append(document.createTextNode(b.label+' '),val);list.append(chip)}
 row.append(list);return row
}


// Actual provider observations. Never add cache to total: cached input is a
// subset of input. Missing fields are not numeric zeroes.
const integer=v=>Number.isSafeInteger(v)&&v>=0
const n=new Intl.NumberFormat('ru-RU')
export function taskUsage(tokens){
 if(!tokens||!integer(tokens.input)||!integer(tokens.output)||!integer(tokens.input+tokens.output))return null
 const cached=integer(tokens.cached)&&tokens.cached<=tokens.input?tokens.cached:null
 return {input:tokens.input,output:tokens.output,cached,total:tokens.input+tokens.output,observed:tokens.coverage==='observed',reports:integer(tokens.reports)&&tokens.reports>0?tokens.reports:null}
}
const timestamp=v=>Number.isSafeInteger(v)&&v>=946684800000&&v<4102444800000
export function taskTiming(message){
 const start=timestamp(message?.startedAt)?message.startedAt:null,end=timestamp(message?.finishedAt)?message.finishedAt:null
 if(integer(message?.elapsed))return {ms:message.elapsed,complete:true,start,end}
 if(start&&end&&end>=start)return {ms:end-start,complete:true,start,end}
 const last=timestamp(message?.lastObservedAt)?message.lastObservedAt:null
 return start?(last&&last>=start?{ms:last-start,complete:false,start,end:null,last}:{ms:null,complete:false,start,end:null,last:null}):null
}
const stages={'initialize':'Запуск CLI','thread/start':'Открытие нового контекста','thread/resume':'Восстановление контекста','turn/start':'Запуск запроса','turn/steer':'Подтверждение уточнения','account/rateLimits/read':'Получение лимитов'}
export function taskDiagnostic(value){
 if(!value||!Object.hasOwn(stages,value.stage)||!['waiting','completed','failed','timeout'].includes(value.status)||!timestamp(value.at))return null
 if(value.status!=='waiting'&&(!integer(value.durationMs)||value.durationMs>600000))return null
 const label=stages[value.stage],status={waiting:'ожидает ответа',completed:'получен ответ',failed:'ошибка',timeout:'истекло время ожидания'}[value.status]
 return {label,status,stage:value.stage,kind:value.status,at:value.at,...(value.status!=='waiting'?{durationMs:value.durationMs}:{})}
}
const el=(tag,cls='',text='')=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text)x.textContent=text;return x}
const safeDetail=value=>String(value??'').replace(/[\x00-\x1f\x7f]/g,' ').replace(/https?:\/\/[^\s/@:]+(?::[^\s/@]*)?@/gi,'https://***@').replace(/\bBearer\s+[^\s,;]+/gi,'Bearer ***').replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|AQ\.[A-Za-z0-9._~-]{12,})\b/g,'***').replace(/([\"']?(?:api[_ -]?key|token|password|authorization|access[_ -]?token|proxy[_ -]?authorization)[\"']?\s*[:=]\s*)["']?[^\s,"';]+/gi,'$1***').replace(/([?&](?:key|token|access_token|api_key)=)[^\s&#]+/gi,'$1***').slice(0,600)
const sec=ms=>Math.floor(ms/1000)+' с'
const local=t=>new Date(t).toLocaleString('ru-RU')
export function taskMetricsCard(message,{active=false,formatElapsed=sec}={}){
 if(message?.role!=='assistant')return null
 const t=taskTiming(message),u=taskUsage(message.tokens),diags=(Array.isArray(message.diagnostics)?message.diagnostics:[]).slice(-24).map(taskDiagnostic).filter(Boolean)
 if(!t&&!u&&!diags.length)return null
 const metrics=el('details','task-metrics')
 const usage=u?(u.observed?'Получено ':'')+n.format(u.total)+' ток.':'Токены: нет данных'
 const summary=t?(t.ms===null?'Начато; длительность не подтверждена':(t.complete?'Время: ':'Последнее зафиксированное время: ')+formatElapsed(t.ms))+' · '+usage:usage
 metrics.append(el('summary','',summary))
 if(t?.start)metrics.append(el('small','','Начало: '+local(t.start)))
 if(t?.end)metrics.append(el('small','','Завершение: '+local(t.end)))
 else if(t&&!t.complete)metrics.append(el('small','',active?'Задача выполняется; измерение пока неполное.':t.last?'Завершение не подтверждено. Показано только время до последнего сохранённого события.':'Завершение и время выполнения не подтверждены.'))
 if(u){metrics.append(el('small','','Токены: вход '+n.format(u.input)+' · выход '+n.format(u.output)+(u.cached===null?' · кэш не сообщён':' · из входа кэшировано '+n.format(u.cached))));if(u.observed)metrics.append(el('small','','Полученные события Codex'+(u.reports?' · '+u.reports+' отч.':'')+'. Это не гарантированный полный биллинг и не стоимость.'))}
 else metrics.append(el('small','','Точный расход токенов не получен'))
 const row=taskQuotaRow(message.quota)
 if(row)metrics.append(row);else if(message.provider==='codex')metrics.append(el('small','','Расход лимита недоступен: нет сопоставимых контрольных замеров'))
 if(diags.length){
  const detail=el('details','task-technical'),list=el('ul','task-timing-list')
  detail.append(el('summary','','Технические сигналы Codex ('+diags.length+')'))
  for(const d of diags)list.append(el('li','',local(d.at)+' · '+d.label+' · '+d.status+(d.durationMs!==undefined?' · '+formatElapsed(d.durationMs):'')))
  detail.append(list);metrics.append(detail)
 }
 return metrics
}
export function taskIssueCard(message){
 if(message?.provider!=='codex'||!message.error||message.cancelled)return null
 const all=(Array.isArray(message.diagnostics)?message.diagnostics:[]).slice(-24).map(taskDiagnostic).filter(Boolean)
 const failed=all.filter(d=>['failed','timeout'].includes(d.kind)&&d.stage!=='account/rateLimits/read'&&d.stage!=='turn/steer').at(-1)
 const card=el('section','task-issue'),title=el('strong','',failed?failed.label+': '+failed.status:'Запрос Codex не завершён')
 card.append(title,el('small','','Проверьте журнал и состояние задачи. Автоматического повтора нет.'))
 const details=el('details','task-technical');details.append(el('summary','','Технические подробности'),el('p','',safeDetail(message.error)));card.append(details)
 return card
}
