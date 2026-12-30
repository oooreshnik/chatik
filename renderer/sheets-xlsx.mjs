import {zipSync,unzipSync,strToU8} from 'fflate'
import {calculate,validateSheets,cols,rows} from './sheets.mjs'

const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const header='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const xml=s=>strToU8(header+s)
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const relationships=entries=>xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
 entries.map(([type,target],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>')
const styles='<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'+
 '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders>'+
 '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
 '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'+
 '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
function worksheet(s){
 const values=calculate(s)
 let data=''
 for(let i=1;i<=rows;i++){
  let row=''
  for(const col of cols){
   const ref=col+i,c=s.cells[ref]
   if(!c)continue
   const start='<c r="'+ref+'" s="'+Number(c.bold)+'"'
   const formula=c.raw.startsWith('=')?'<f>'+esc(c.raw.slice(1).toUpperCase().replace(/^СУММ\(/,'SUM('))+'</f>':''
   row+=typeof values[ref]==='number'?start+'>'+formula+'<v>'+values[ref]+'</v></c>':
    start+' t="inlineStr"><is><t xml:space="preserve">'+esc(c.raw)+'</t></is></c>'
  }
  if(row)data+='<row r="'+i+'">'+row+'</row>'
 }
 return xml('<worksheet xmlns="'+ns+'"><sheetData>'+data+'</sheetData></worksheet>')
}
export function exportXlsx(sheets){
 validateSheets(sheets)
 const files={'_rels/.rels':relationships([['officeDocument','xl/workbook.xml']]),'xl/styles.xml':xml(styles)}
 const type=(part,t)=>'<Override PartName="/xl/'+part+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+t+'+xml"/>'
 let types=type('workbook.xml','sheet.main')+type('styles.xml','styles'),items=''
 const links=[]
 for(const [i,s] of sheets.entries()){
  const part='worksheets/sheet'+(i+1)+'.xml'
  files['xl/'+part]=worksheet(s);links.push(['worksheet',part]);types+=type(part,'worksheet')
  items+='<sheet name="'+esc(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>'
 }
 files['[Content_Types].xml']=xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+types+'</Types>')
 files['xl/workbook.xml']=xml('<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+items+'</sheets></workbook>')
 files['xl/_rels/workbook.xml.rels']=relationships([...links,['styles','styles.xml']])
 return zipSync(files,{level:4})
}

const check=(ok,message='Повреждённая или неподдерживаемая книга XLSX.')=>{if(!ok)throw Error(message)}
function unpack(bytes){
 check(bytes instanceof Uint8Array&&bytes.length>=22&&bytes.length<=2_000_000)
 const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 const u16=i=>data.getUint16(i,true),u32=i=>data.getUint32(i,true)
 const end=bytes.length-22
 check(u32(end)===0x06054b50&&u16(end+10)<=64&&u16(end+8)===u16(end+10))
 let offset=u32(end+16),size=0
 const entries=new Map()
 for(let n=0;n<u16(end+10);n++){
  check(u32(offset)===0x02014b50&&!(u16(offset+8)&1))
  const length=u16(offset+28),name=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(offset+46,offset+46+length))
  const original=u32(offset+24),compressed=u32(offset+20)
  size+=original
  check(!entries.has(name)&&/^[\w.\[\]/-]+$/.test(name)&&!name.includes('..')&&!name.startsWith('/')&&!(name in {}))
  check(!/^xl\/(externalLinks|embeddings|activeX|vbaProject|connections)/i.test(name),'Внешние связи, макросы и вложения не поддерживаются.')
  check(size<=4_000_000&&original<=1_500_000&&compressed<=2_000_000,'Слишком большая книга.')
  entries.set(name,{original,compressed,crc:u32(offset+16)})
  offset+=46+length+u16(offset+30)+u16(offset+32)
 }
 check(offset===end)
 const files=unzipSync(bytes,{filter:({name,size,originalSize,compression})=>{
  const e=entries.get(name)
  check(e&&e.original===originalSize&&e.compressed===size&&[0,8].includes(compression))
  return /^(?:\[Content_Types\]\.xml|xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|styles\.xml|sharedStrings\.xml|worksheets\/sheet\d+\.xml))$/.test(name)
 }})
 for(const [name,file] of Object.entries(files)){
  let crc=-1
  for(const b of file){
   crc^=b
   for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
  }
  const e=entries.get(name)
  check(file.length===e.original&&(~crc>>>0)===e.crc)
 }
 return files
}
const all=(node,tag)=>Array.from(node?.getElementsByTagNameNS('*',tag)||[])
const text=node=>all(node,'t').map(t=>t.textContent).join('')
export function importXlsx(bytes){
 const files=unpack(bytes)
 function parse(part){
  check(files[part])
  const source=new TextDecoder('utf-8',{fatal:true}).decode(files[part])
  check(!/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source))
  const doc=new DOMParser().parseFromString(source,'application/xml')
  check(!all(doc,'parsererror').length)
  return doc
 }
 check(all(parse('[Content_Types].xml'),'Override').some(t=>t.getAttribute('ContentType')==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'))
 const book=parse('xl/workbook.xml'),links=all(parse('xl/_rels/workbook.xml.rels'),'Relationship')
 const strings=files['xl/sharedStrings.xml']?all(parse('xl/sharedStrings.xml'),'si').map(text):[]
 const style=files['xl/styles.xml']?parse('xl/styles.xml'):null
 const formats=all(all(style,'cellXfs')[0],'xf'),fonts=all(style,'font')
 const sheets=all(book,'sheet')
 check(sheets.length>0&&sheets.length<=6,'Можно открыть до шести листов.')
 return validateSheets(sheets.map(s=>{
  check(!s.hasAttribute('state')||s.getAttribute('state')==='visible','Книги со скрытыми листами не поддерживаются.')
  const link=links.find(l=>l.getAttribute('Id')===s.getAttributeNS(rel,'id'))
  const target=link?.getAttribute('Target')?.replace(/^\/xl\//,'')
  check(link?.getAttribute('Type')===rel+'/worksheet'&&/^worksheets\/sheet\d+\.xml$/.test(target))
  const doc=parse('xl/'+target),cells={}
  check(!all(doc,'mergeCell').length&&!all(doc,'drawing').length,'Объединённые ячейки, рисунки и диаграммы пока не импортируются.')
  for(const cell of all(doc,'c')){
   const ref=cell.getAttribute('r'),kind=cell.getAttribute('t')||'n'
   check(/^[A-L](?:[1-9]\d?|100)$/.test(ref)&&!Object.hasOwn(cells,ref),'Таблица должна помещаться в A1:L100.')
   const format=formats[Number(cell.getAttribute('s')||0)]
   check(!cell.hasAttribute('s')||format)
   check(!Number(format?.getAttribute('numFmtId')||0),'Даты и специальные числовые форматы не поддерживаются.')
   const bold=all(fonts[Number(format?.getAttribute('fontId')||0)],'b').some(b=>!['false','0'].includes(b.getAttribute('val')))
   const formula=all(cell,'f')[0],v=all(cell,'v')[0]?.textContent??''
   check(['n','s','inlineStr'].includes(kind),'Поддерживаются только текст, числа и простые формулы.')
   const raw=formula?'='+formula.textContent:kind==='inlineStr'?text(cell):kind==='s'?strings[Number(v)]:v
   check(typeof raw==='string'&&(formula||!raw.startsWith('=')),'Текст с начальным знаком равенства не импортируется.')
   if(!formula&&kind==='n'&&raw)check(/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw)&&raw.replace(/\D/g,'').length<=15,'Число вне поддерживаемого диапазона.')
   if(raw||bold)cells[ref]={raw,bold}
  }
  return {name:s.getAttribute('name'),cells}
 }))
}
