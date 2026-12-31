'use strict'
// A result contract describes desired output; never grants access, starts a tool or navigates a URL.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {resolveArtifact,LIMITS}=require('./artifacts')
const io=fs.promises,MARKER='CHATIK_PRIMARY_RESULT:',KINDS=new Set(['website','video']),MAX_FILES=3500,MAX_HTML_BYTES=8*1024*1024,MAX_AUTO_VIDEO_BYTES=256*1024*1024
const IDs=x=>typeof x==='string'&&/^[a-zA-Z0-9._:-]{1,128}$/.test(x)
const scoped=s=>s&&['profileId','projectId','chatId','turnId'].every(k=>IDs(s[k]))
const safeScope=s=>Object.fromEntries(['profileId','projectId','chatId','turnId'].map(k=>[k,s[k]]))
const sameScope=(a,b)=>scoped(a)&&scoped(b)&&['profileId','projectId','chatId','turnId'].every(k=>a[k]===b[k])
const normalize=s=>String(s||'').slice(0,12000).normalize('NFKC').toLowerCase().replace(/\u0451/g,'\u0435')
const web=/(?:\b(?:website|landing page|gallery|web page|html)\b|\u0441\u0430\u0439\u0442(?:\u0430|\u0443|\u043e\u043c|\u044b)?|\u043b\u0435\u043d\u0434\u0438\u043d\u0433|\u0433\u0430\u043b\u0435\u0440\u0435[\u044f\u044e\u0438\u0435]|\u0432\u0435\u0431[- ]?\u0441\u0442\u0440\u0430\u043d\u0438\u0446)/iu
const video=/(?:\b(?:video|mp4|webm|shorts|clip)\b|\u0432\u0438\u0434\u0435\u043e|\u0440\u043e\u043b\u0438\u043a|\u0432\u0438\u0434\u0435\u043e\u043a\u043b\u0438\u043f|\u043a\u043b\u0438\u043f)/iu
const command=/(?:\b(?:create|build|make|render|export|produce|deliver|generate|edit|fix)\b|\u0441\u0434\u0435\u043b\u0430[\u0439\u0442]|\u0441\u043e\u0437\u0434\u0430[\u0439\u0442]|\u0441\u043e\u0431\u0435\u0440|\u0441\u0433\u0435\u043d\u0435\u0440\u0438\u0440|\u043e\u0444\u043e\u0440\u043c|\u0440\u0430\u0437\u0440\u0430\u0431\u043e\u0442|\u043f\u043e\u0434\u0433\u043e\u0442\u043e\u0432|\u0441\u043c\u043e\u043d\u0442\u0438\u0440|\u0440\u0435\u043d\u0434\u0435\u0440|\u0432\u044b\u0432\u0435\u0434|\u044d\u043a\u0441\u043f\u043e\u0440\u0442|\u0438\u0441\u043f\u0440\u0430\u0432)/iu
const primary=/(?:\b(?:primary result|deliverable|final output|instead|now)\b|\u043e\u0441\u043d\u043e\u0432\u043d(?:\u043e\u0439|\u044b\u043c|\u044b\u0439)\s+\u0440\u0435\u0437\u0443\u043b\u044c\u0442\u0430\u0442|\u0432\s+\u0438\u0442\u043e\u0433\u0435|\u0438\u0442\u043e\u0433\u043e\u0432(?:\u044b\u0439|\u044b\u043c|\u043e\u0435)|\u0432\u043c\u0435\u0441\u0442\u043e|\u0442\u0435\u043f\u0435\u0440\u044c|\u0444\u043e\u0440\u043c\u0430\u0442\s+\u0440\u0435\u0437\u0443\u043b\u044c\u0442\u0430\u0442)/iu
const deliverables={
 spreadsheet:/таблиц[ауые]|электронную книгу|\b(?:xlsx|spreadsheet|workbook)\b/u,
 document:/документ(?:а|ы)?|отчет(?:а|ы)?|\b(?:docx|document|report)\b/u,
 slides:/презентаци[юяи]|слайды|\b(?:pptx|slides|presentation)\b/u,
 game:/(?<!\p{L})игр[ауые](?!\p{L})|\bgame\b/u,
 code:/(?<!\p{L})(?:код|скрипт|модуль|функцию|клиент)(?!\p{L})|\b(?:code|script|module|function)\b/u,
 website:web,video
}
const criteria={
 spreadsheet:'Check sheets, cell values and formulas in the saved workbook.',
 document:'Verify the saved document opens and contains the requested sections.',
 slides:'Verify slide order, content and layout in the saved presentation.',
 game:'Test the main gameplay loop and controls.',
 code:'Report changed files and the checks actually run.',
 website:'Verify the local page and its main interactions.',
 video:'Verify the exported MP4 or WebM and playback.'
}
function infer(text){
 const kinds=new Set()
 let ambiguous=false
 for(const c of normalize(text).split(/[.!?;\n]+/)){
  const action=c.match(command)||c.match(/напиши|реализуй|\bwrite\b/u)||c.match(primary)
  if(!action)continue
  const prefix=c.slice(0,action.index)
  if(/(?:как|объясни|расскажи|почему|\bhow\b|\bexplain\b)/u.test(prefix))continue
  const target=c.slice(action.index+action[0].length).split(/\s+(?:для|про|о|об|по теме|about|for|на основе|с помощью)\s+/u)[0]
  if(target.length>300)continue
  const found=Object.entries(deliverables).filter(([,re])=>re.test(target)).map(([kind])=>kind)
  if(!found.length)continue
  if(/(?:^|\s)(?:не|не надо|не нужно|don't|do not|not|no)\s*$/u.test(prefix)||/(?:^|\s)(?:не|not|no)\s/u.test(target))ambiguous=true
  for(const kind of found)kinds.add(kind)
 }
 ambiguous||=kinds.size>1
 return {kind:!ambiguous&&kinds.size===1?[...kinds][0]:'undetermined',mentioned:kinds.size>0,ambiguous}
}
function start(scope,prompt){
 if(!scoped(scope))return null
 const i=infer(prompt)
 return {version:1,scope:safeScope(scope),expected:i.kind,source:'request',revision:1,status:'expected',presentation:KINDS.has(i.kind)?'right-preview':'manual'}
}
function steer(contract,text){
 if(!contract||contract.status!=='expected')return contract
 const i=infer(text)
 // A refinement that does not specify output leaves the contract unchanged.
 if(!i.mentioned||i.kind===contract.expected)return contract
 return {...contract,expected:i.kind,source:'steer',revision:Math.min(999,contract.revision+1),presentation:KINDS.has(i.kind)?'right-preview':'manual'}
}
function instruction(contract){
 if(!contract)return ''
 if(Object.hasOwn(criteria,contract.expected)&&!KINDS.has(contract.expected)){
  return 'Requested output: '+contract.expected+'. '+criteria[contract.expected]+' State what could not be verified. This does not grant permissions.'
 }
 const expected=contract.expected==='website'?'local HTML website/gallery':contract.expected==='video'?'local MP4 or WebM video':'not yet determined'
 return 'Result contract: expected primary deliverable is '+expected+'. If you successfully create/edit the primary local HTML, MP4 or WebM artifact, end your final answer with one standalone line CHATIK_PRIMARY_RESULT: {"kind":"website","path":"index.html"} or CHATIK_PRIMARY_RESULT: {"kind":"video","path":"result.mp4"} (choose one, exact actual relative path, no URL). Follow an explicit later user change of deliverable. Otherwise omit the line. This does not grant permissions.'
}
function parseMarker(text){
 if(typeof text!=='string')return {present:false}
 const lines=text.split(/\r?\n/).filter(x=>x.startsWith(MARKER))
 if(!lines.length)return {present:false}
 if(lines.length!==1||text.trimEnd().split(/\r?\n/).at(-1)!==lines[0]||lines[0].length>2200)return {present:true,invalid:true}
 try{
  const x=JSON.parse(lines[0].slice(MARKER.length).trim())
  if(!x||Object.getPrototypeOf(x)!==Object.prototype||Object.keys(x).length!==2||!KINDS.has(x.kind)||relativeKind(x.path)!==x.kind)return {present:true,invalid:true}
  return {present:true,kind:x.kind,rel:x.path}
 }catch{return {present:true,invalid:true}}
}
const forbidden=/^(?:\.|node_modules$|venv$|__pycache__$|\.chatik-artifacts$)/i
const sensitive=/(?:^|[-_.\s])(?:secrets?|credentials?|auth|tokens?|passwords?|private(?:[-_ ]?keys?)?|api[-_ ]?keys?)(?:$|[-_.\s])/i
function relativeKind(rel){
 if(typeof rel!=='string'||rel.length<1||rel.length>2048||rel!==rel.trim()||/[:\\%?#\x00-\x1f\x7f<>|*"]/.test(rel)||rel.startsWith('/')||rel.split('/').some(s=>!s||s==='.'||s==='..'||(forbidden.test(s)||sensitive.test(s))||/[. ]$/.test(s)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s)))return null
 return /\.html?$/i.test(rel)?'website':/\.(?:mp4|webm)$/i.test(rel)?'video':null
}
const equal=(a,b)=>process.platform==='win32'?String(a).toLowerCase()===String(b).toLowerCase():a===b
const sameFile=(a,b)=>a.isFile()&&b.isFile()&&a.nlink===1&&b.nlink===1&&a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs
function rootOf(root){if(typeof root!=='string'||!path.isAbsolute(root))throw Error('Invalid result root');const base=path.resolve(root);if(!equal(fs.realpathSync.native(base),base)||!fs.lstatSync(base).isDirectory()||fs.lstatSync(base).isSymbolicLink())throw Error('Invalid result root');return base}
function fileOf(root,rel){
 const kind=relativeKind(rel);if(!kind)throw Error('Invalid result path')
 let f=root;for(const part of rel.split('/')){f=path.join(f,part);const s=fs.lstatSync(f);if(s.isSymbolicLink()||!equal(fs.realpathSync.native(f),f))throw Error('Invalid result path')}
 const st=fs.lstatSync(f);if(!st.isFile()||st.nlink!==1||st.size<1||st.size>LIMITS[kind==='website'?'html':'video'])throw Error('Invalid result file')
 return {f,st,kind}
}
async function fingerprint(root,rel,{hashVideo=false}={}){
 let fd
 try{
  const {f,st,kind}=fileOf(root,rel);fd=await io.open(f,'r');const actual=await fd.stat()
  if(!sameFile(st,actual))throw Error('File changed')
  let hash=null
  if(kind==='website'){
   const data=await fd.readFile();if(data.length!==actual.size||data.includes(0))throw Error('Invalid HTML')
   const text=new TextDecoder('utf-8',{fatal:true}).decode(data)
   if(!/<(?:!doctype\s+html|html|head|body|main|section|div|h[1-6])(?:\s|>)/i.test(text))return null
   hash=crypto.createHash('sha256').update(data).digest('hex')
  }else{
   const b=Buffer.alloc(32),n=await fd.read(b,0,Math.min(actual.size,32),0)
   if(/\.webm$/i.test(rel)){if(n.bytesRead<16||b.readUInt32BE(0)!==0x1a45dfa3)return null}
   else if(n.bytesRead<16||b.toString('ascii',4,8)!=='ftyp'||b.readUInt32BE(0)<16||b.readUInt32BE(0)>actual.size||!(/^[\x20-\x7e]{4}$/.test(b.toString('ascii',8,12))))return null
   if(hashVideo){
    // Selected output only. No full binary allocation or unbounded hashing.
    if(actual.size>MAX_AUTO_VIDEO_BYTES)return null
    const digest=crypto.createHash('sha256'),chunk=Buffer.alloc(1024*1024)
    for(let offset=0;offset<actual.size;){
     const count=Math.min(chunk.length,actual.size-offset),r=await fd.read(chunk,0,count,offset)
     if(r.bytesRead!==count)throw Error('File changed')
     digest.update(chunk.subarray(0,count));offset+=count
    }
    hash=digest.digest('hex')
   }
  }
  if(!sameFile(actual,await fd.stat())||!sameFile(actual,fs.lstatSync(f))||!equal(fs.realpathSync.native(f),f))throw Error('File changed')
  return {kind,hash,size:actual.size,mtime:actual.mtimeMs,ino:actual.ino,dev:actual.dev}
 }finally{if(fd)await fd.close().catch(()=>{})}
}
async function snapshot(root){
 const files=new Map();let count=0,total=0,partial=false,base
 try{base=rootOf(root)}catch{return {files,partial:true}}
 const stack=[{path:base,rel:'',depth:0}]
 while(stack.length){
  const cur=stack.pop();if(cur.depth>12){partial=true;continue}
  let entries;try{entries=await io.readdir(cur.path,{withFileTypes:true})}catch{partial=true;continue}
  for(const entry of entries){
   if(++count>MAX_FILES)return {files,partial:true}
   if(forbidden.test(entry.name)||sensitive.test(entry.name))continue
   const rel=cur.rel+entry.name,f=path.join(cur.path,entry.name)
   if(entry.isDirectory()&&!entry.isSymbolicLink()){
    try{if(equal(fs.realpathSync.native(f),f))stack.push({path:f,rel:rel+'/',depth:cur.depth+1})}catch{partial=true}
   }else if(entry.isFile()&&relativeKind(rel)){
    try{
     if(/\.html?$/i.test(rel)){const s=fs.lstatSync(f);if(s.size>LIMITS.html)continue;total+=s.size;if(total>MAX_HTML_BYTES)return {files,partial:true}}
     const value=await fingerprint(base,rel);if(value)files.set(rel,value)
    }catch{partial=true}
   }
  }
 }
 return {files,partial}
}
const equivalent=(a,b)=>!!a&&!!b&&a.kind===b.kind&&(a.kind==='website'?a.hash===b.hash:a.size===b.size&&a.mtime===b.mtime&&a.dev===b.dev&&a.ino===b.ino&&(!b.hash||a.hash===b.hash))
async function finish(contract,{scope,root,before,after,reply,terminal,allowed,target}={}){
 if(!contract||contract.status!=='expected'||!sameScope(contract.scope,scope))return null
 const end=(status,reason,result,evidence)=>({...contract,status,reason,...(result?{result,evidence,presentation:contract.expected==='undetermined'?'manual':'right-preview'}:{presentation:'manual'})})
 if(terminal!==true||reply?.error||reply?.cancelled||typeof allowed!=='function'||!allowed())return end('not-completed','terminal-unverified')
 if(!before||!after||!(before.files instanceof Map)||!(after.files instanceof Map))return end('unfulfilled','evidence-unavailable')
 const changed=[...after.files].filter(([rel,m])=>!equivalent(before.files.get(rel),m))
 const marker=parseMarker(reply?.text)
 if(marker.invalid)return end('unfulfilled','invalid-marker')
 let choice
 if(marker.present){
  if(contract.expected!=='undetermined'&&marker.kind!==contract.expected)return end('unfulfilled','contract-mismatch')
  // An explicit path can survive a bounded partial scan, but only when
  // the before snapshot proves that it was known or did not exist.
  if(before.partial&&!before.files.has(marker.rel))return end('unfulfilled','evidence-unavailable')
  choice=changed.find(([rel,m])=>rel===marker.rel&&m.kind===marker.kind)
  if(!choice&&after.partial)try{const m=await fingerprint(rootOf(root),marker.rel);if(m&&!equivalent(before.files.get(marker.rel),m))choice=[marker.rel,m]}catch{}
  if(!choice)return end('unfulfilled','artifact-not-produced')
 }else{
  if(before.partial||after.partial)return end('unfulfilled','evidence-unavailable')
  if(contract.expected==='undetermined')return end('unfulfilled','primary-unknown')
  const candidates=changed.filter(([_,m])=>m.kind===contract.expected)
  if(candidates.length!==1)return end('unfulfilled',candidates.length?'ambiguous':'artifact-not-produced')
  choice=candidates[0]
 }
 try{
  const [rel,m]=choice,base=rootOf(root),now=await fingerprint(base,rel,{hashVideo:true})
  if(!now||!equivalent(now,m)||!allowed())return end('unfulfilled','artifact-changed')
  const actual=await resolveArtifact({raw:rel,root:base,target,allowed})
  if(!actual.ok||actual.kind!=='project'||actual.rel!==rel||actual.line!==0||actual.type!==(m.kind==='website'?'html':'video')||!allowed())return end('unfulfilled','artifact-denied')
  return end('fulfilled',marker.present?'explicit-marker':'unique-artifact',{kind:m.kind,rel},now)
 }catch{return end('unfulfilled','artifact-denied')}
}
async function revalidate(contract,{scope,root,target,allowed}={}){
 if(!contract||contract.version!==1||contract.status!=='fulfilled'||!sameScope(contract.scope,scope)||!contract.result||relativeKind(contract.result.rel)!==contract.result.kind||!contract.evidence||typeof allowed!=='function'||!allowed())return {ok:false}
 try{
  const base=rootOf(root),rel=contract.result.rel,now=await fingerprint(base,rel,{hashVideo:true})
  if(!now||now.kind==='video'&&!contract.evidence.hash||!equivalent(now,contract.evidence)||!allowed())return {ok:false}
  const actual=await resolveArtifact({raw:rel,root:base,target,allowed})
  if(!actual.ok||actual.kind!=='project'||actual.rel!==rel||actual.line!==0||actual.type!==(now.kind==='website'?'html':'video')||!allowed())return {ok:false}
  return {ok:true,rel,kind:now.kind,hash:now.hash}
 }catch{return {ok:false}}
}
module.exports={infer,start,steer,instruction,parseMarker,relativeKind,snapshot,finish,revalidate,sameScope}
