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
