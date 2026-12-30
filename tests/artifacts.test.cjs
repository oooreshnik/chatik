'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url')
const A=require('../main/artifacts')
const canonical=p=>fs.realpathSync.native(p)
const equal=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
function target(root,rel){
 if(typeof rel!=='string'||path.isAbsolute(rel))throw Error('denied')
 const full=canonical(path.resolve(root,rel)),local=path.relative(root,full)
 if(path.isAbsolute(local)||local==='..'||local.startsWith('..'+path.sep)||local.split(path.sep).some(p=>p.toLowerCase()==='.git'))throw Error('denied')
 return full
}
function fixture(t){
 const base=canonical(__dirname)
 const top=fs.mkdtempSync(path.join(base,'artifact-fixture-'))
 const project=path.join(top,'NestDesk Projects'),external=path.join(top,'outside Temp')
 fs.mkdirSync(project);fs.mkdirSync(external)
 // Cleanup exclusively this test-created, verified non-link directory.
 t.after(()=>{
  const actual=canonical(top),rel=path.relative(base,actual),s=fs.lstatSync(top)
  assert(equal(actual,path.resolve(top))&&!s.isSymbolicLink()&&s.isDirectory()&&!path.isAbsolute(rel)&&rel.startsWith('artifact-fixture-')&&!rel.includes(path.sep),'fixture cleanup scope')
  fs.rmSync(actual,{recursive:true,force:true})
 })
 const file=(where,name,body)=>{const f=path.join(where,name);fs.writeFileSync(f,body);return f}
 const args=(raw,more={})=>({raw,root:project,target,allowed:()=>true,...more})
 const picker=file=>async opts=>{assert.equal(opts.title,'Выберите именно этот файл для добавления в проект');assert.deepEqual(opts.properties,['openFile']);assert(equal(path.resolve(opts.defaultPath),path.resolve(file)));assert(opts.filters[0].extensions.length);return {canceled:false,filePaths:[file]}}
 return {top,project,external,file,args,picker}
}
const textSize=(prefix,size)=>{const b=Buffer.from(prefix);assert(b.length<=size);return Buffer.concat([b,Buffer.alloc(size-b.length,0x20)])}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC0lEQVR42mP8/x8AAwMCAO+aPtgAAAAASUVORK5CYII=','base64')
const mp4Header=size=>{const b=Buffer.alloc(size);b.writeUInt32BE(24,0);b.write('ftypisom',4,'ascii');return b}
test('in-project report sizes matching incident are under text cap; HTML/MD, image, video routed separately',async t=>{
 const f=fixture(t)
 const html=f.file(f.project,'NeuroOffice-PR17.html',textSize('<html><h1>План</h1></html>',677454))
 const md=f.file(f.project,'NeuroOffice-PR17.md',textSize('# План',58396))
 f.file(f.project,'draft.mp4',mp4Header(32))
 f.file(f.project,'pic.png',png)
 assert.deepEqual(await A.resolveArtifact(f.args(pathToFileURL(html).href)),{ok:true,kind:'project',rel:'NeuroOffice-PR17.html',type:'html',line:0,size:677454})
 assert.deepEqual(await A.resolveArtifact(f.args(md)),{ok:true,kind:'project',rel:'NeuroOffice-PR17.md',type:'markdown',line:0,size:58396})
 assert.equal((await A.resolveArtifact(f.args('draft.mp4'))).type,'video')
 assert.equal((await A.resolveArtifact(f.args('pic.png'))).type,'image')
})
test('actual text limit and invalid file formats are distinct from missing/access errors',async t=>{
 const f=fixture(t)
 f.file(f.project,'large.md',Buffer.alloc(A.LIMITS.markdown+1,32))
 f.file(f.project,'binary.md',Buffer.from([1,0,2]))
 f.file(f.project,'bad-utf8.md',Buffer.from([0xff,0xff]))
 f.file(f.project,'fake.mp4',Buffer.alloc(24))
 f.file(f.project,'fake.png',Buffer.from('not PNG'))
 const massive=Buffer.from(png);massive.writeUInt32BE(100000,16);f.file(f.project,'huge-dimension.png',massive)
 for(const [name,code] of [['large.md','TOO_LARGE'],['binary.md','FORMAT_INVALID'],['bad-utf8.md','FORMAT_INVALID'],['fake.mp4','FORMAT_INVALID'],['fake.png','FORMAT_INVALID'],['huge-dimension.png','FORMAT_INVALID'],['missing.html','NOT_FOUND'],['..\\outside.md','INVALID_PATH']]){
  const r=await A.resolveArtifact(f.args(name));assert.equal(r.code,code,name);assert.equal(r.ok,false)
 }
})
test('outside-root resolver does not stat, realpath, open, or consult target before consent',async t=>{
 const f=fixture(t)
 const existing=f.file(f.external,'report.html','<h1>private fixture</h1>'),missing=path.join(f.external,'missing.html')
 const originalStat=fs.lstatSync,originalReal=fs.realpathSync.native,originalOpen=fs.promises.open
 let calls=0
 fs.lstatSync=(...a)=>{calls++;return originalStat(...a)}
 fs.realpathSync.native=(...a)=>{calls++;return originalReal(...a)}
 fs.promises.open=(...a)=>{calls++;return originalOpen(...a)}
 try{
  const args=f.args(pathToFileURL(existing).href,{target(){calls++;throw Error('must not evaluate target')}})
  const a=await A.resolveArtifact(args),b=await A.resolveArtifact({...args,raw:missing})
  assert.deepEqual(a,b);assert.equal(a.code,'NEEDS_SELECTION')
  assert.equal(calls,0);assert(!JSON.stringify(a).includes(f.external));assert(!('candidate' in a))
 }finally{fs.lstatSync=originalStat;fs.realpathSync.native=originalReal;fs.promises.open=originalOpen}
})
test('explicit picker exact selection copies only that artifact to unique checked project slot; source unchanged',async t=>{
 const f=fixture(t)
 const original=textSize('# Архитектура Чатика',58396),md=f.file(f.external,'Отчёт NeuroOffice.md',original)
 const r=await A.importArtifact(f.args(pathToFileURL(md).href+'#L2',{selectFile:f.picker(md)}))
 assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.imported,true);assert.equal(r.type,'markdown');assert.equal(r.line,2);assert.equal(r.size,58396)
 assert.match(r.rel,/^\.chatik-artifacts\/[a-f0-9-]+\/Отчёт NeuroOffice\.md$/)
 const saved=path.join(f.project,r.rel)
 assert.deepEqual(fs.readFileSync(saved),original);assert.deepEqual(fs.readFileSync(md),original)
 const again=await A.resolveArtifact(f.args(r.rel));assert.equal(again.ok,true,JSON.stringify(again))
 const r2=await A.importArtifact(f.args(md,{selectFile:f.picker(md)}));assert.equal(r2.ok,true,JSON.stringify(r2));assert.notEqual(r2.rel,r.rel)
})
test('cancelled, mismatched and stale native picker choices create no artifact and leak no path',async t=>{
 const f=fixture(t),outside=f.file(f.external,'exact.html','<h1>exact</h1>'),different=f.file(f.external,'other.html','private')
 let active=true
 for(const [code,selectFile] of [
  ['CANCELLED',async()=>({canceled:true,filePaths:[]})],
  ['SELECTION_MISMATCH',async()=>({canceled:false,filePaths:[different]})],
  ['SELECTION_MISMATCH',async()=>({canceled:false,filePaths:[outside,different]})],
  ['CONTEXT_CHANGED',async()=>{active=false;return {canceled:false,filePaths:[outside]}}]
 ]){
  active=true;const r=await A.importArtifact(f.args(outside,{allowed:()=>active,selectFile}));assert.equal(r.code,code,JSON.stringify(r));assert(!JSON.stringify(r).includes(f.external))
  assert(!fs.existsSync(path.join(f.project,A.FOLDER)),'no destination before consent')
 }
 let calls=0
 const denied=await A.importArtifact(f.args(outside,{allowed:()=>false,selectFile:async()=>{calls++;return {canceled:false,filePaths:[outside]}}}))
 assert.equal(denied.code,'CONTEXT_CHANGED');assert.equal(calls,0)
})
test('picked external MP4 imports under project artifact folder, not attachment folder',async t=>{
 const f=fixture(t),data=mp4Header(2_000_000),file=f.file(f.external,'draft.mp4',data)
 const r=await A.importArtifact(f.args(file,{selectFile:f.picker(file)}))
 assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.type,'video');assert(r.rel.startsWith(A.FOLDER+'/'));assert(!r.rel.includes('.chatik-attachments'))
 assert.deepEqual(fs.readFileSync(path.join(f.project,r.rel)),data)
})
test('picked invalid or over-limit file creates no destination',async t=>{
 const f=fixture(t)
 for(const [name,data,code] of [['huge.html',Buffer.alloc(A.LIMITS.html+1,32),'TOO_LARGE'],['bad.md',Buffer.from([0]),'FORMAT_INVALID'],['bad.mp4',Buffer.alloc(32),'FORMAT_INVALID']]){
  const file=f.file(f.external,name,data),r=await A.importArtifact(f.args(file,{selectFile:f.picker(file)}));assert.equal(r.code,code,JSON.stringify(r));assert(!fs.existsSync(path.join(f.project,A.FOLDER)))
 }
})
test('project target escape and hardlinks/junctions rejected, including explicitly selected source',async t=>{
 const f=fixture(t)
 const outside=f.file(f.external,'external.md','# outside')
 f.file(f.project,'inside.md','# inside')
 assert.equal((await A.resolveArtifact(f.args('inside.md',{target:()=>outside}))).code,'DENIED')
 fs.linkSync(outside,path.join(f.project,'hard.md'))
 assert.equal((await A.resolveArtifact(f.args('hard.md'))).code,'DENIED')
 assert.equal((await A.importArtifact(f.args(outside,{selectFile:f.picker(outside)}))).code,'DENIED')
 const plain=f.file(f.external,'plain.md','# plain')
 const link=path.join(f.project,'linked')
 fs.symlinkSync(f.external,link,process.platform==='win32'?'junction':'dir')
 assert.equal((await A.resolveArtifact(f.args('linked/plain.md'))).code,'DENIED')
 const alias=path.join(f.top,'alias')
 fs.symlinkSync(f.external,alias,process.platform==='win32'?'junction':'dir')
 const throughLink=path.join(alias,path.basename(plain))
 assert.equal((await A.importArtifact(f.args(throughLink,{selectFile:f.picker(throughLink)}))).code,'DENIED')
})
test('destination artifact folder cannot be a junction to outside',async t=>{
 const f=fixture(t),outside=f.file(f.external,'report.md','# outside')
 const existing=fs.readdirSync(f.external)
 fs.symlinkSync(f.external,path.join(f.project,A.FOLDER),process.platform==='win32'?'junction':'dir')
 const r=await A.importArtifact(f.args(outside,{selectFile:f.picker(outside)}))
 assert.equal(r.code,'DENIED');assert.deepEqual(fs.readdirSync(f.external),existing)
})
function partialExists(dir){
 try{return fs.readdirSync(dir).some(slot=>{
  const folder=path.join(dir,slot);return fs.readdirSync(folder).some(file=>fs.statSync(path.join(folder,file)).size>0)
 })}catch{return false}
}
test('context revocation during bounded copy removes only this partial artifact',async t=>{
 const f=fixture(t),file=f.file(f.external,'large-draft.mp4',mp4Header(3*1024*1024))
 const box=path.join(f.project,A.FOLDER)
 fs.mkdirSync(box);const keep=path.join(box,'other-artifact');fs.mkdirSync(keep);const old=path.join(keep,'note.txt');fs.writeFileSync(old,'untouched')
 // Ignore already-existing other artifact during the test hook.
 const ownPartial=()=>{try{return fs.readdirSync(box).filter(x=>x!=='other-artifact').some(slot=>partialExists(box)&&fs.readdirSync(path.join(box,slot)).some(name=>fs.statSync(path.join(box,slot,name)).size>0))}catch{return false}}
 const r=await A.importArtifact(f.args(file,{selectFile:f.picker(file),allowed:()=>!ownPartial()}))
 assert.equal(r.code,'CONTEXT_CHANGED',JSON.stringify(r))
 assert.deepEqual(fs.readdirSync(box),['other-artifact']);assert.equal(fs.readFileSync(old,'utf8'),'untouched')
 assert.equal(fs.statSync(file).size,3*1024*1024)
})
test('source mutation during streaming aborts and cleans owned partial output',async t=>{
 const f=fixture(t),file=f.file(f.external,'changing.mp4',mp4Header(3*1024*1024))
 const box=path.join(f.project,A.FOLDER)
 let changed=false
 const r=await A.importArtifact(f.args(file,{selectFile:f.picker(file),allowed:()=>{
  if(!changed&&partialExists(box)){changed=true;fs.appendFileSync(file,Buffer.from([1]))}
  return true
 }}))
 assert.equal(r.code,'SOURCE_CHANGED',JSON.stringify(r));assert.equal(changed,true)
 assert.deepEqual(fs.readdirSync(box),[]);assert.equal(fs.statSync(file).size,3*1024*1024+1)
})
