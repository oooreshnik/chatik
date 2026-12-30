'use strict'
const assert=require('node:assert/strict')
const test=require('node:test')
const {parseArtifactAddress:parse}=require('../main/artifact-address.js')
const win='C:\\Users\\Test User\\NestDesk Projects'
const posix='/home/test/NestDesk Projects'
const project=(rel,type,line=0)=>({ok:true,kind:'project',rel,type,line})
const external=(candidate,type,line=0)=>({ok:true,kind:'external',candidate,type,line})
test('relative supported links: HTML, MD, MP4, image and source line',()=>{
 const paths=[
  ['index.html',project('index.html','html')],
  ['./docs/report.md#L18',project('docs/report.md','markdown',18)],
  ['report.markdown:23:3',project('report.markdown','markdown',23)],
  ['media\\draft.MP4',project('media/draft.MP4','video')],
  ['фото%20Чатик.webp',project('фото Чатик.webp','image')],
  ['src/app.ts:42',project('src/app.ts','text',42)],
  ['src/some..name.json',project('src/some..name.json','text')],
  ['screen.png',project('screen.png','image')],
  ['report.HTM',project('report.HTM','html')]
 ]
 for(const [input,want] of paths)assert.deepEqual(parse(input,win),want,input)
})
test('Windows native absolute, file URI, case-insensitive exact project boundary',()=>{
 assert.deepEqual(parse(win+'\\docs\\summary.md',win),project('docs/summary.md','markdown'))
 assert.deepEqual(parse('file:///c:/users/Test%20User/NestDesk%20Projects/draft.html',win),project('draft.html','html'))
 assert.deepEqual(parse('C:/Users/Test User/NestDesk Projects2/draft.html',win),external('C:/Users/Test User/NestDesk Projects2/draft.html','html'))
 assert.deepEqual(parse('file:///C:/Users/Test%20User/AppData/Local/Temp/NeuroOffice-Architecture-PR17-20261230/NeuroOffice-PR17.html',win),external('C:/Users/Test User/AppData/Local/Temp/NeuroOffice-Architecture-PR17-20261230/NeuroOffice-PR17.html','html'))
 assert.deepEqual(parse('C:\\Users\\Test User\\AppData\\Local\\Temp\\NeuroOffice-PR17.md',win),external('C:/Users/Test User/AppData/Local/Temp/NeuroOffice-PR17.md','markdown'))
})
test('POSIX exact case-sensitive boundary, root separators',()=>{
 assert.deepEqual(parse('file:///home/test/NestDesk%20Projects/video.mp4',posix),project('video.mp4','video'))
 assert.deepEqual(parse('/home/test/nestdesk projects/video.mp4',posix),external('/home/test/nestdesk projects/video.mp4','video'))
 assert.deepEqual(parse('/home/test/NestDesk Projects-old/video.mp4',posix),external('/home/test/NestDesk Projects-old/video.mp4','video'))
 assert.deepEqual(parse('/a.md','/'),project('a.md','markdown'))
 assert.deepEqual(parse('C:/a.md','C:\\'),project('a.md','markdown'))
})
test('external candidate is lexical only, no existence or authorization claim',()=>{
 const out=parse('C:/totally/nonexistent/report.html',win)
 assert.equal(out.kind,'external')
 assert.equal(out.candidate,'C:/totally/nonexistent/report.html')
 assert.equal(out.rel,undefined)
 assert.equal(out.exists,undefined)
 assert.equal(out.authorized,undefined)
})
test('reject traversal (including URI parser collapse), UNC, device aliases, ADS and unsafe paths',()=>{
 const bad=[
  '../outside.md','docs/../outside.md','docs/./outside.md','a//b.md',
  '%2e%2e/outside.md','%252e%252e/outside.md','%2e%2e%2foutside.md',
  'file:///C:/Users/Test%20User/NestDesk%20Projects/../outside.md',
  'file:///C:/Users/Test%20User/NestDesk%20Projects/%2e%2e/outside.md',
  'file:///C:/Users/Test%20User/NestDesk%20Projects/%252e%252e/outside.md',
  'file:///C:/Users/Test%20User/NestDesk%20Projects/hello%5c..%5csecret.md',
  'file:///C:/Users/Test%20User/NestDesk%20Projects/foo.html?x=1',
  'file:///C:/Users/Test%20User/NestDesk%20Projects/foo.html#other',
  'file:///C:/Users/Test%20User/NestDesk%20Projects/foo.html:stream',
  'file://server/path/report.md','file://localhost/C:/test/report.md',
  'file:////server/share/report.md','//server/share/report.md','\\\\server\\share\\report.md',
  '\\\\?\\C:\\foo\\report.md','\\\\.\\C:\\foo\\report.md',
  'C:relative.html','/drive-relative.html','C:/bad/NUL.md','CLiP.MP4:10',
  'C:/bad/COM1/report.md','C:/bad/prn.txt','docs./report.md',
  'docs /report.md','report.md.','foo:x.md','bad\0report.md',
  'file:///C:/bad/hello%00.md','foo.md%3A1','broken%Q0.md',
  'bad%2520name.md','.git/report.md','sub/.GIT/report.md'
 ]
 for(const input of bad)assert.equal(parse(input,win).ok,false,input)
})
test('non-local schemes and unsupported types are typed, with no executable behavior',()=>{
 for(const input of ['https://example.test/a.md','http://example.test/x.mp4','javascript:alert(1)','data:text/html,test','mailto:a@b','chatik-media://preview/xyz','blob:https://example.test/a.html']){
  const out=parse(input,win);assert.equal(out.code,'NOT_LOCAL',input);assert.equal(out.ok,false,input)
 }
 for(const input of ['report.pdf','setup.exe','archive.zip','photo.svg','C:/test/report.md.exe'])assert.equal(parse(input,win).code,'UNSUPPORTED_TYPE',input)
 for(const scope of ['',null,'relative/path','\\\\server\\share','C:\\folder\\..\\temp'])assert.equal(parse('doc.md',scope).code,'INVALID_SCOPE')
})
test('line locations are optional, positive safe integers; no fragments or arbitrary URI navigation',()=>{
 assert.deepEqual(parse('docs/report.md#L9',win),project('docs/report.md','markdown',9))
 assert.deepEqual(parse('file:///C:/Users/Test%20User/NestDesk%20Projects/draft.html#L2',win),project('draft.html','html',2))
 for(const input of ['guide.md#L0','guide.md:0','guide.md:1:0','guide.md#L9999999999999999999999999','guide.md:ads','video.mp4#L1','image.png:1'])assert.equal(parse(input,win).ok,false,input)
})
test('no giant string, malformed UTF-8 percent encoding, or control characters accepted',()=>{
 for(const input of ['a'.repeat(5000)+'.md','x%FF.md','foo\tbar.md','foo\nbar.md','foo%0Abar.md'])assert.equal(parse(input,win).ok,false,input)
})
