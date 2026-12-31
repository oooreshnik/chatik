// Fixed limits for the small workbook editor. All writes, including agent batches, are atomic.
export const cols='ABCDEFGHIJKL', rows=100, maxSheets=6
const address=/^[A-L](?:[1-9]\d?|100)$/
const number=/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/
const ensure=(ok,message)=>{if(!ok)throw Error(message)}
export function range(a,b=a){
 ensure(address.test(a)&&address.test(b),'Допустимы ячейки A1–L100.')
 const x=cols.indexOf(a[0]),y=cols.indexOf(b[0]),r=+a.slice(1),s=+b.slice(1)
 const result=[]
 for(let i=Math.min(r,s);i<=Math.max(r,s);i++)for(let j=Math.min(x,y);j<=Math.max(x,y);j++)result.push(cols[j]+i)
 return result
}
function parse(raw){
 if(!raw.startsWith('=')){
  if(number.test(raw)&&raw.replace(/\D/g,'').length<=15)return Number(raw)
  return raw
 }
 const f=raw.slice(1).toUpperCase().replace(/^СУММ\(/,'SUM(')
 const aggregate=/^(SUM|AVERAGE|MIN|MAX)\(([A-L]\d+):([A-L]\d+)\)$/.exec(f)
 if(aggregate)return {fn:aggregate[1],args:range(aggregate[2],aggregate[3])}
 const binary=/^([A-L]\d+)([+\-*/])([A-L]\d+)$/.exec(f)
 if(binary)return {fn:binary[2],args:[range(binary[1])[0],range(binary[3])[0]]}
 throw Error('Формула не поддерживается. Примеры: =SUM(B2:B6), =A2*B2.')
}
export function calculate(sheet){
 const values={},pending=new Set()
 let work=0
 function value(ref){
  if(Object.hasOwn(values,ref))return values[ref]
  const cell=sheet.cells[ref]
  if(!cell)return ''
  ensure(!pending.has(ref),'Циклическая ссылка в '+ref)
  ensure(pending.size<64,'Слишком длинная цепочка формул.')
  const op=parse(cell.raw)
  if(typeof op!=='object')return values[ref]=op
  pending.add(ref)
  work+=op.args.length
  ensure(work<=30000,'Слишком много зависимостей на листе.')
  const args=op.args.map(value)
  pending.delete(ref)
  const nums=args.filter(v=>typeof v==='number')
  const [a,b]=args.map(v=>v===''?0:v)
  const sum=nums.reduce((s,n)=>s+n,0)
  if(op.fn.length===1)ensure(typeof a==='number'&&typeof b==='number','Для '+ref+' нужны числа.')
  const result={SUM:sum,AVERAGE:sum/nums.length,MIN:nums.length?Math.min(...nums):0,MAX:nums.length?Math.max(...nums):0,
   '+':a+b,'-':a-b,'*':a*b,'/':a/b}[op.fn]
  ensure(Number.isFinite(result),'Проверьте формулу в '+ref+' и деление на ноль.')
  return values[ref]=result
 }
 for(const ref of Object.keys(sheet.cells))value(ref)
 return values
}
export function validateSheets(sheets){
 ensure(Array.isArray(sheets)&&sheets.length>0&&sheets.length<=maxSheets,'От одного до шести листов.')
 const names=new Set()
 let total=0
 for(const s of sheets){
  ensure(typeof s.name==='string'&&s.name.trim()&&s.name.length<=31&&!/[\\/:?*\[\]\x00-\x1f]|^'|'$/.test(s.name)&&!names.has(s.name.toLowerCase()),'Проверьте названия листов.')
  names.add(s.name.toLowerCase())
  for(const [ref,c] of Object.entries(s.cells)){
   ensure(address.test(ref)&&typeof c.raw==='string'&&c.raw.length<=500&&!/[\x00-\x08\x0b-\x1f\ufffe\uffff]/.test(c.raw)&&typeof c.bold==='boolean','Неверные данные в '+ref+'. До 500 знаков в ячейке.')
   total+=c.raw.length
   ensure(total<=120000,'Книга содержит больше 120 000 знаков.')
  }
  calculate(s)
 }
 return sheets
}
export const blank=()=>[{name:'Лист 1',cells:{}}]
export function workbook(sheets=blank(),history={}){
 const id=crypto.randomUUID()
 const stack=items=>(items??[]).slice(-16).map(item=>structuredClone(validateSheets(item)))
 const undo=stack(history.undo),redo=stack(history.redo)
 ensure(undo.length+redo.length<=16,'Некорректная история книги.')
 let revision=0,current=structuredClone(validateSheets(sheets))
 const push=(list,item)=>{list.push(item);if(list.length>16)list.shift()}
 function apply(batch){
  ensure(batch?.document===id&&batch.revision===revision,'Таблица изменилась. Обновите запрос.')
  ensure(Array.isArray(batch.ops)&&batch.ops.length>0&&batch.ops.length<=1200,'Ожидается от 1 до 1200 операций.')
  const next=structuredClone(current)
  for(const op of batch.ops){
   if(op.type==='addSheet'){
    ensure(next.length<maxSheets,'Доступно до шести листов.')
    next.push({name:op.name,cells:{}});continue
   }
   const sheet=next.find(s=>s.name===op.sheet)
   ensure(sheet&&typeof op.ref==='string'&&address.test(op.ref),'Проверьте лист и адрес ячейки.')
   const cell=sheet.cells[op.ref]??={raw:'',bold:false}
   if(op.type==='set'&&typeof op.value==='string')cell.raw=op.value
   else if(op.type==='bold'&&typeof op.value==='boolean')cell.bold=op.value
   else throw Error('Неизвестная операция или неверный тип значения.')
   if(cell.raw===''&&!cell.bold)delete sheet.cells[op.ref]
  }
  validateSheets(next)
  push(undo,current);redo.length=0;current=next;revision++
 }
 function step(from,to){
  if(!from.length)return
  push(to,current);current=from.pop();revision++
 }
 return {id,get history(){return {undo:[...undo],redo:[...redo]}},get revision(){return revision},get sheets(){return current},get canUndo(){return !!undo.length},get canRedo(){return !!redo.length},
  apply,edit:ops=>apply({document:id,revision,ops}),undo:()=>step(undo,redo),redo:()=>step(redo,undo)}
}
export function agentBatch(text,book,sheet,refs){
 ensure(typeof text==='string'&&text.length<=60000,'Нет подходящего ответа агента.')
 const match=/^\s*(?:\x60{3}json\s+)?(\{[\s\S]*\})(?:\s*\x60{3})?\s*$/.exec(text)
 ensure(match,'Нужен ответ агента в формате JSON.')
 const batch=JSON.parse(match[1])
 ensure(batch?.document===book.id&&batch.revision===book.revision,'Ответ для другой книги или версии.')
 const selected=new Set(refs)
 ensure(Array.isArray(batch.ops)&&batch.ops.length>0&&batch.ops.length<=100&&batch.ops.every(op=>
  op?.type==='set'&&op.sheet===sheet&&selected.has(op.ref)&&typeof op.value==='string'&&op.value.length<=500),
 'Допускается изменение до 100 ячеек в выбранном диапазоне.')
 ensure(new Set(batch.ops.map(op=>op.ref)).size===batch.ops.length,'Повторный адрес в ответе.')
 return batch
}
