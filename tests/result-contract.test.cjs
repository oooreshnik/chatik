'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const M=require('../main/result-contract')
const scope={profileId:'primary',projectId:'p1',chatId:'c1',turnId:'t1'}
const html='<html><body><h1>Actual result</h1></body></html>'
function fixture(t){const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-result-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return root}
const target=(root,rel)=>fs.realpathSync.native(path.join(root,rel))
test('only classify requested deliverables, never turn background references into a website',()=>{
 for(const [text,kind] of [
  ['Привет','undetermined'],['Объясни, как создать сайт','undetermined'],
  ['Не делай сайт','undetermined'],['Создай таблицу для сайта','spreadsheet'],
  ['Сделай презентацию о видео','slides'],['Подготовь документ','document'],
  ['Напиши код для сайта','code'],['Собери игру','game'],
  ['Create a report about a website','document'],['Сделай сайт и таблицу','undetermined']
 ]){
  const c=M.start(scope,text)
  assert.equal(c.expected,kind,text)
  assert.equal(c.presentation,'manual')
 }
 assert.match(M.instruction(M.start(scope,'Создай таблицу')),/formulas/)
 assert.equal(M.steer(M.start(scope,'create a website'),'теперь сделай презентацию').expected,'slides')
})
const mp4=()=>{const a=Buffer.alloc(64);a.writeUInt32BE(24,0);a.write('ftypisom',4);return a}
test('expected contract from request and explicit accepted steering, no rewrite on minor refinement',()=>{
 assert.equal(M.infer('create a website').kind,'website');assert.equal(M.infer('generate an MP4 video').kind,'video')
 assert.equal(M.infer('make a website and video').kind,'undetermined');assert.equal(M.infer('review website').kind,'undetermined')
 assert.equal(M.infer('\u0421\u0434\u0435\u043b\u0430\u0439 \u0433\u0430\u043b\u0435\u0440\u0435\u044e').kind,'website')
 assert.equal(M.infer('\u0421\u043c\u043e\u043d\u0442\u0438\u0440\u0443\u0439 \u0440\u043e\u043b\u0438\u043a').kind,'video')
 const c=M.start(scope,'create a video'),d=M.steer(c,'create a website');assert.equal(c.expected,'video');assert.equal(d.expected,'website');assert.equal(d.revision,2);assert.equal(d.source,'steer');assert.equal(M.steer(d,'make the color blue'),d)
 assert.equal(M.start({...scope,profileId:'bad/path'},'create website'),null)
})
test('actual changed HTML uniquely fulfills expectation, large allowable HTML and nested output',async t=>{
 const root=fixture(t),before=await M.snapshot(root),c=M.start(scope,'create website');fs.mkdirSync(path.join(root,'dist'));fs.writeFileSync(path.join(root,'dist','gallery.html'),html+'<!--'+'x'.repeat(650000)+'-->')
 const after=await M.snapshot(root),v=await M.finish(c,{scope,root,before,after,reply:{text:'Done'},terminal:true,allowed:()=>true,target})
 assert.equal(v.status,'fulfilled');assert.deepEqual(v.result,{kind:'website',rel:'dist/gallery.html'});assert.equal(v.reason,'unique-artifact');assert.equal((await M.revalidate(v,{scope,root,target,allowed:()=>true})).ok,true);assert.equal((await M.revalidate(v,{scope:{...scope,chatId:'other'},root,target,allowed:()=>true})).ok,false);fs.appendFileSync(path.join(root,'dist','gallery.html'),'x');assert.equal((await M.revalidate(v,{scope,root,target,allowed:()=>true})).ok,false)
})
test('only actual primary MP4 explicit marker disambiguates and validates scope/terminal',async t=>{
 const root=fixture(t),before=await M.snapshot(root),c=M.start(scope,'render video')
 fs.writeFileSync(path.join(root,'a.mp4'),mp4());fs.writeFileSync(path.join(root,'b.mp4'),mp4());fs.writeFileSync(path.join(root,'other.html'),html)
 const after=await M.snapshot(root),args={scope,root,before,after,terminal:true,allowed:()=>true,target}
 assert.equal((await M.finish(c,{...args,reply:{text:'Done'}})).reason,'ambiguous')
 const reply={text:'Done\nCHATIK_PRIMARY_RESULT: {"kind":"video","path":"b.mp4"}'}
 assert.deepEqual((await M.finish(c,{...args,reply})).result,{kind:'video',rel:'b.mp4'})
 assert.equal((await M.finish(c,{...args,scope:{...scope,chatId:'foreign'},reply})),null)
 assert.equal((await M.finish(c,{...args,terminal:false,reply})).status,'not-completed')
 assert.equal((await M.finish(c,{...args,reply:{...reply,cancelled:true}})).status,'not-completed')
 assert.equal((await M.finish(c,{...args,allowed:()=>false,reply})).status,'not-completed')
 fs.appendFileSync(path.join(root,'b.mp4'),'x');assert.equal((await M.finish(c,{...args,reply})).reason,'artifact-changed')
})
test('no arbitrary URL/traversal, stale marker, deleted/unchanged artifact, conflict or incomplete scan',async t=>{
 const root=fixture(t);fs.writeFileSync(path.join(root,'old.html'),html);const before=await M.snapshot(root),c=M.start(scope,'create website')
 fs.writeFileSync(path.join(root,'new.html'),html);fs.writeFileSync(path.join(root,'bad.mp4'),'fake');fs.mkdirSync(path.join(root,'.private'));fs.writeFileSync(path.join(root,'.private','secret.html'),html)
 const after=await M.snapshot(root),args={scope,root,before,after,terminal:true,allowed:()=>true,target}
 for(const rel of ['https://example.test/evil.html','../evil.html','C:/evil.html','.private/secret.html','%2e%2e/evil.html','node_modules/evil.html']){
  const reply={text:'CHATIK_PRIMARY_RESULT: '+JSON.stringify({kind:'website',path:rel})}
  assert.equal((await M.finish(c,{...args,reply})).reason,'invalid-marker')
 }
 assert.equal((await M.finish(c,{...args,reply:{text:'CHATIK_PRIMARY_RESULT: {"kind":"website","path":"old.html"}'}})).reason,'artifact-not-produced')
 assert.equal((await M.finish(c,{...args,reply:{text:'CHATIK_PRIMARY_RESULT: {"kind":"video","path":"bad.mp4"}'}})).reason,'contract-mismatch')
 assert.equal((await M.finish(c,{...args,before:{...before,partial:true},reply:{text:'Done'}})).reason,'evidence-unavailable')
 assert.equal(after.files.has('.private/secret.html'),false);assert.equal(after.files.has('bad.mp4'),false)
 assert.equal((await M.finish(M.start(scope,'review the files'),{...args,reply:{text:'Done'}})).reason,'primary-unknown')
})

test('same-size same-inode MP4 byte replacement with restored mtime invalidates proof, sensitive and unknown output do not auto-open',async t=>{
 const root=fixture(t),before=await M.snapshot(root),f=path.join(root,'movie.mp4'),stamp=new Date('2026-01-01T00:00:00Z')
 fs.writeFileSync(f,mp4());fs.utimesSync(f,stamp,stamp);fs.writeFileSync(path.join(root,'credentials.html'),html)
 const after=await M.snapshot(root),args={scope,root,before,after,terminal:true,allowed:()=>true,target}
 const marker={text:'CHATIK_PRIMARY_RESULT: {"kind":"video","path":"movie.mp4"}'}
 const v=await M.finish(M.start(scope,'render video'),{...args,reply:marker})
 assert.equal(v.status,'fulfilled');assert.equal(v.presentation,'right-preview');assert.match(v.evidence.hash,/^[a-f0-9]{64}$/);assert.equal((await M.revalidate(v,{scope,root,target,allowed:()=>true})).ok,true)
 const fd=fs.openSync(f,'r+');try{fs.writeSync(fd,Buffer.from([218]),0,1,32)}finally{fs.closeSync(fd)}fs.utimesSync(f,stamp,stamp)
 assert.equal((await M.revalidate(v,{scope,root,target,allowed:()=>true})).ok,false)
 assert.equal(M.relativeKind('credentials.html'),null);assert.equal(M.relativeKind('secret-folder/x.html'),null);assert.equal(M.relativeKind('auth.html'),null)
 const current=await M.snapshot(root),unknown=await M.finish(M.start(scope,'review the files'),{...args,after:current,reply:marker})
 assert.equal(unknown.status,'fulfilled');assert.equal(unknown.presentation,'manual');assert.equal(unknown.expected,'undetermined')
})
