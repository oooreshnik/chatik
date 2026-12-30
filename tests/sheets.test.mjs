import test from 'node:test'
import assert from 'node:assert/strict'
import {workbook,range,calculate,agentBatch} from '../renderer/sheets.mjs'
import {exportXlsx} from '../renderer/sheets-xlsx.mjs'
import {unzipSync,strFromU8} from 'fflate'
const set=(ref,value)=>({type:'set',sheet:'Лист 1',ref,value})
test('reverse range and limits',()=>{
 assert.deepEqual(range('B3','A2'),['A2','B2','A3','B3'])
 for(const bad of ['A0','X2','B101','a5','__proto__'])assert.throws(()=>range(bad))
})
test('formula recalculation and history use new revisions',()=>{
 const b=workbook(),value=()=>calculate(b.sheets[0]).B1
 b.edit([set('A1','1'),set('A2','2'),set('B1','=SUM(A1:A2)')])
 assert.equal(value(),3)
 b.edit([set('A2','4')])
 assert.equal(value(),5)
 b.undo();assert.equal(value(),3);assert.equal(b.revision,3)
 b.redo();assert.equal(value(),5);assert.equal(b.revision,4)
 b.undo();b.edit([set('A2','6')]);assert.equal(b.canRedo,false)
})
test('cycles, errors, unsupported operations and oversize batches never partially apply',()=>{
 const b=workbook()
 for(const op of [set('B1','=B1+A1'),set('B1','=A1/C1'),set('B1','=NOW()'),set('B1','x'.repeat(501)),{type:'addSheet',name:'Лист 1'},{type:'erase'}]){
  assert.throws(()=>b.edit([set('A1','1'),op]));assert.equal(b.revision,0)
 }
 assert.deepEqual(b.sheets[0].cells,{})
})
test('agent operations scoped by document, version, sheet and selected cells',()=>{
 const b=workbook(),request={document:b.id,revision:0,ops:[set('A1','3')]}
 const read=(obj,doc=b)=>agentBatch(JSON.stringify(obj),doc,'Лист 1',['A1'])
 assert.throws(()=>read(request,workbook()))
 for(const ops of [[set('B2','9')],[set('A1','1'),set('A1','2')],[{...set('A1','9'),sheet:'Лист 2'}],[{type:'addSheet',name:'New'}]])assert.throws(()=>read({...request,ops}))
 const checked=read(request)
 b.apply(checked)
 assert.throws(()=>b.apply(checked))
 assert.throws(()=>read(request))
 b.undo();assert.throws(()=>read(request))
})
test('XLSX preserves text, numeric types, formatting, formula and cached result',()=>{
 const b=workbook()
 b.edit([set('A1','Чай & кофе'),{...set('A1',true),type:'bold'},set('B2','9'),set('B3','5'),set('C2','=B2*B3'),{type:'addSheet',name:'Сводка'}])
 const files=unzipSync(exportXlsx(b.sheets))
 const first=strFromU8(files['xl/worksheets/sheet1.xml'])
 assert.match(first,/s="1" t="inlineStr".*Чай &amp; кофе/)
 assert.ok(first.includes('<f>B2*B3</f><v>45</v>'))
 assert.ok(files['xl/worksheets/sheet2.xml'])
 assert.ok(strFromU8(files['xl/workbook.xml']).includes('Сводка'))
})
