const numeric=s=>Number(s.trim().replace(',','.'))
const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
const rows=s=>s.split('\n').map(l=>l.trim()).filter(Boolean).slice(0,100)
const fmt=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:2})
function numbers(s){
 const vals=s.split(/[;\s]+/).filter(Boolean).map(numeric)
 if(!vals.length||vals.some(v=>!Number.isFinite(v)||Math.abs(v)>1e12))throw Error('Введите числа через пробел или точку с запятой.')
 return vals
}
export function localCheck(w,v){
 const text=v.data||'',lines=rows(text)
 switch(w.surface){
 case 'budget':case 'data':{
  const nums=numbers(text),sum=nums.reduce((a,b)=>a+b,0)
  return w.surface==='budget'?['Баланс '+fmt(sum),'Поступления '+fmt(nums.filter(n=>n>0).reduce((a,b)=>a+b,0)),'Расходы '+fmt(nums.filter(n=>n<0).reduce((a,b)=>a-b,0))]:
   ['Чисел '+nums.length,'Среднее '+fmt(sum/nums.length),'Сумма '+fmt(sum),'Диапазон '+fmt(Math.min(...nums))+' – '+fmt(Math.max(...nums))]
 }
 case 'motion':case 'tempo':{
  const a=Number(v.rate),b=Number(v.length)
  if(!(a>0&&a<=300&&b>0&&b<=3600))throw Error('Проверьте темп и длительность.')
  return w.surface==='motion'?[Math.round(a*b)+' кадров',fmt(1000/a)+' мс на кадр']:[fmt(b*240/a)+' с при размере 4/4',fmt(60000/a)+' мс на долю']
 }
 case 'palette':{
  const lum=c=>c.slice(1).match(/../g).reduce((r,x,i)=>{const a=parseInt(x,16)/255;return r+[.2126,.7152,.0722][i]*(a<=.04045?a/12.92:((a+.055)/1.055)**2.4)},0)
  if(![v.paper,v.ink].every(c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c)))throw Error('Введите корректные HEX-цвета.')
  const l=[lum(v.paper),lum(v.ink)].sort((a,b)=>a-b),ratio=(l[1]+.05)/(l[0]+.05)
  return ['Контраст '+fmt(ratio)+' : 1',ratio>=4.5?'Достаточно для обычного текста':'Усильте контраст']
 }
 case 'frame':{
  if(!['1:1','9:16','16:9'].includes(v.option))throw Error('Выберите известное соотношение сторон.')
  const [x,y]=v.option.split(':').map(Number)
  return ['Размер при длинной стороне 1 440 px',Math.round(1440*x/Math.max(x,y))+' × '+Math.round(1440*y/Math.max(x,y))+' px']
 }
 case 'timeline':case 'lesson':{
  let t=0
  if(!lines.length)throw Error('Добавьте этапы, например «10 Введение».')
  const unit=w.surface==='lesson'?' мин':' с'
  const result=lines.map(line=>{
   const [,n,label]=/^(\d+(?:[.,]\d+)?)\s+(.+)$/.exec(line)||[]
   if(!n||!(numeric(n)>0&&numeric(n)<=86400))throw Error('Начните каждую строку с длительности и пробела.')
   const from=t;t+=numeric(n)
   return fmt(from)+'–'+fmt(t)+unit+' · '+label
  })
  return ['Всего '+fmt(t)+unit,...result]
 }
 case 'flow':{
  if(!v.first||!v.second)throw Error('Заполните начало и конец цепочки.')
  if(w.id==='automation'){
   let item;try{item=JSON.parse(text)}catch{throw Error('Нужен корректный тестовый объект JSON.')}
   if(!item||typeof item!=='object'||Array.isArray(item))throw Error('Ожидается объект JSON.')
   const needed=(v.keys||'').split(',').map(k=>k.trim()).filter(Boolean),missing=needed.filter(k=>!Object.hasOwn(item,k))
   return [v.first+' → '+v.second,missing.length?'Нет полей: '+missing.join(', '):'Получено полей: '+Object.keys(item).length,'Проверка входа без отправки']
  }
  return [v.first,...lines,v.second].map((s,i)=>(i+1)+' · '+s)
 }
 case 'route':{
  if(!v.first||!v.second)throw Error('Укажите оба города.')
  if((v.depart&&!validDay(v.depart))||(v.back&&!validDay(v.back)))throw Error('Укажите корректные даты.')
  if(v.depart&&v.back&&v.back<v.depart)throw Error('Возвращение раньше отправления.')
  const route=[v.first,...lines,v.second]
  const results=[route.join(' → '),route.length-1+' участков']
  if(v.amounts)results.push('По вашим ценам: '+fmt(numbers(v.amounts).reduce((a,b)=>a+b,0)))
  if(v.depart&&v.back)results.push('Ночей: '+(Date.parse(v.back)-Date.parse(v.depart))/86400000)
  results.push('Наличие и расписание не проверялись')
  return results
 }
 case 'sources':{
  const sources=new Set()
  for(const l of lines){let url;try{url=new URL(l)}catch{}
   if(!url||!['https:','http:'].includes(url.protocol)||url.username||url.password)throw Error('Нужны URL без учётных данных, по одному в строке.')
   sources.add(url.hostname)
  }
  return ['Ссылок '+lines.length,'Разных доменов '+sources.size,'Содержимое не проверялось',...sources]
 }
 case 'editor':return ['Слов '+(text.match(/[\p{L}\p{N}]+/gu)||[]).length,'Знаков '+[...text].length,'Абзацев '+lines.length]
 case 'board':return ['Осталось '+lines.filter(l=>!l.startsWith('+')).length+' из '+lines.length,...lines.filter(l=>!l.startsWith('+'))]
 case 'compare':return lines.map(l=>{const [label,...rest]=l.split(';');if(!rest.length||!rest.every(x=>x.trim()&&Number.isFinite(+x)))throw Error('Формат «Вариант; оценка; оценка».');return {label,score:rest.reduce((n,x)=>n+Number(x),0)/rest.length}}).sort((a,b)=>b.score-a.score).map(x=>x.label+' · '+fmt(x.score))
 case 'scenes':return lines.map((l,i)=>'Сцена '+(i+1)+' · '+l)
 default:return []
 }
}
