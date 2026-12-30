'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const MAX_FILE=200000,MAX_TOTAL=500000,MAX_FILES=6
const KINDS={html:'html',htm:'html',js:'code',mjs:'code',ts:'code',tsx:'code',jsx:'code',css:'code',py:'code',json:'text',md:'text',txt:'text',svg:'text',sql:'code',go:'code',rs:'code',cpp:'code',java:'code'}
const sha=s=>crypto.createHash('sha256').update(s).digest('hex')
const basename=/^[A-Za-z0-9][A-Za-z0-9_-]{0,48}\.[A-Za-z0-9]{1,6}$/
const forbidden=/^(?:con|nul|prn|aux|com\d|lpt\d|package|tsconfig|settings|setup|sitecustomize|usercustomize)\./i
function validName(name){return typeof name==='string'&&basename.test(name)&&!forbidden.test(name)&&Object.hasOwn(KINDS,path.extname(name).slice(1).toLowerCase())}
function completeHTML(s){return /^(?:<!doctype\s+html[^>]*>\s*)?<html[\s>]/i.test(s.trim())&&/<body[\s>]/i.test(s)&&/<\/html>$/i.test(s.trim())}
function normalize(files){
 if(!Array.isArray(files)||files.length<1||files.length>MAX_FILES)return null
 const out=[];let total=0
 for(const f of files){if(!f||!validName(f.name)||typeof f.content!=='string'||!f.content.trim()||f.content.includes('\0'))return null
  const kind=KINDS[path.extname(f.name).slice(1).toLowerCase()],bytes=Buffer.byteLength(f.content,'utf8')
  if(bytes>MAX_FILE||(total+=bytes)>MAX_TOTAL||out.some(x=>x.name.toLowerCase()===f.name.toLowerCase())||kind==='html'&&!completeHTML(f.content))return null
  out.push({name:f.name,kind,content:f.content,bytes,sha256:sha(f.content)})
 }
 return out
}
function proposal(result,{legacyHtml=false}={}){
 let files=normalize(result?.artifacts),source='structured'
 if(!files&&legacyHtml&&result?.artifacts===undefined&&typeof result?.text==='string'){
  const text=result.text.trim(),match=text.match(/^\x60{3}html\s*\r?\n([\s\S]*?)\r?\n\x60{3}$/i),html=match?match[1].trim():text
  if(completeHTML(html))files=normalize([{name:'index.html',content:html}]);source='legacy-preview'
 }
 return files?{id:crypto.randomUUID(),source,files,status:'proposed'}:null
}
function verify(p){if(!p||p.status!=='proposed'||typeof p.id!=='string')throw Error('Предложение файлов недоступно.')
 const files=normalize(p.files)
 if(!files||files.length!==p.files.length||files.some((f,i)=>f.sha256!==p.files[i].sha256||f.bytes!==p.files[i].bytes))throw Error('Предложение файлов изменилось.')
 return files
}
const samePath=(a,b)=>process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b)
function canonicalRoot(root){const r=fs.realpathSync.native(root);if(!fs.statSync(r).isDirectory()||fs.lstatSync(root).isSymbolicLink()||!samePath(r,root))throw Error('Рабочая папка изменилась.');return r}
function apply(root,p,alive=()=>true){
 const files=verify(p),r=canonicalRoot(root)
 if(!alive())throw Error('Контекст изменился.')
 const folder=fs.mkdtempSync(path.join(r,'chatik-light-'))
 if(fs.lstatSync(folder).isSymbolicLink()||!samePath(path.dirname(fs.realpathSync.native(folder)),r)||!samePath(fs.realpathSync.native(folder),folder))throw Error('Небезопасная папка файлов.')
 const created=[];let problem
 for(const f of files){
  try{if(!alive()||!samePath(canonicalRoot(r),r)||fs.lstatSync(folder).isSymbolicLink()||!samePath(fs.realpathSync.native(folder),folder))throw Error('Контекст изменился.');const dest=path.join(folder,f.name);fs.writeFileSync(dest,f.content,{flag:'wx',mode:0o600});created.push(path.relative(r,dest).split(path.sep).join('/'))}
  catch(e){problem='Не удалось сохранить все предложенные файлы. Сохранённые файлы оставлены на месте.';break}
 }
 return {created,preview:created.find(x=>/\.html?$/i.test(x)),error:problem}
}
module.exports={proposal,verify,apply,normalize,completeHTML,MAX_FILE,MAX_TOTAL}
