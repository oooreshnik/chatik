'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{Readable}=require('node:stream')
const voice=require('../main/voice'),permit=require('../main/voice-permission')
const fixture=path.resolve(__dirname,'../engineering-tinyasr')
function temp(){return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'chatik-voice-unit-')))}
function close(root){assert(path.basename(root).startsWith('chatik-voice-unit-'));assert.equal(path.dirname(root),fs.realpathSync.native(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true})}
test('permission only one audio request for armed trusted main frame, camera and cross-frame denied',()=>{
 const wc={id:123,isDestroyed:()=>false},url='file:///trusted/index.html',d={requestingUrl:url,isMainFrame:true,mediaTypes:['audio']}
 permit.revoke();assert(!permit.allowed(wc,url,d))
 permit.arm(wc);assert(!permit.request(wc,url,{...d,isMainFrame:false}));assert(!permit.request(wc,url,{...d,mediaTypes:['video']}));
 assert(!permit.request({...wc,id:456},url,d));assert(!permit.request(wc,url,{...d,requestingUrl:'https://example.test/'}))
 assert(permit.request(wc,url,d));assert(!permit.request(wc,url,d));permit.revoke();assert(!permit.allowed(wc,url,d))
})
test('input PCM validation, no unbounded or nonfinite data',()=>{
 assert.throws(()=>voice.validatePCM(new Uint8Array(6400)));assert.throws(()=>voice.validatePCM(new ArrayBuffer(4)))
 assert.throws(()=>voice.validatePCM(new ArrayBuffer((voice.MAX_PCM+1)*4)))
 const pcm=new Float32Array(3200);pcm[0]=NaN;assert.throws(()=>voice.validatePCM(pcm.buffer))
 pcm[0]=2;assert.throws(()=>voice.validatePCM(pcm.buffer));pcm[0]=0.5;assert.equal(voice.validatePCM(pcm.buffer),pcm.buffer)
})
test('no installation until explicit operation; hash mismatch and cancellation remove staged files',async()=>{
 const root=temp();try{
  let requests=0
  const ctl=voice.controller({base:root,authorized:()=>true,win:()=>null,inform(){},request:async()=>{requests++;return {ok:true,body:Readable.from([Buffer.alloc(voice.ASSETS[0].size)])}}})
  assert.equal((await ctl.handle('voice:status')).ready,false);assert.equal(requests,0)
  await assert.rejects(ctl.handle('voice:install'));assert.equal(requests,1);assert(!fs.existsSync(path.join(voice.componentRoot(root),voice.COMMIT)))
  assert.deepEqual(fs.readdirSync(voice.componentRoot(root)),[])
  const ac=new AbortController()
  await assert.rejects(voice.install({base:root,authorized:()=>true,signal:ac.signal,request:async()=>({ok:true,body:(async function*(){yield Buffer.alloc(20);ac.abort();yield Buffer.alloc(20)})()})}))
  assert.deepEqual(fs.readdirSync(voice.componentRoot(root)),[])
 }finally{close(root)}
})
test('pinned verified installation plus real Worker local Russian transcript',async()=>{
 const root=temp();try{
  const urls=[],progress=[],expected=voice.ASSETS.map(a=>'https://raw.githubusercontent.com/dkaraush/tinyasr/'+voice.COMMIT+'/'+a.remote)
  const ctl=voice.controller({base:root,authorized:()=>true,win:()=>({webContents:{id:5,isDestroyed:()=>false}}),inform:e=>progress.push(e.percent),request:async url=>{
   urls.push(url);const a=voice.ASSETS.find(x=>url.endsWith('/'+x.remote));assert(a)
   return {ok:true,body:fs.createReadStream(path.join(fixture,a.name))}
  }})
  assert.equal((await ctl.handle('voice:status')).ready,false);assert.deepEqual(urls,[])
  const installed=await ctl.handle('voice:install')
  assert(installed.ready);assert.deepEqual(urls,expected);assert(progress.includes(100))
  assert((await ctl.handle('voice:status')).ready);assert.equal((await ctl.handle('voice:install')).ready,true);assert.equal(urls.length,4)
  assert(voice.verify(path.join(voice.componentRoot(root),voice.COMMIT)))
  await ctl.handle('voice:arm');await ctl.handle('voice:revoke')
  const b=fs.readFileSync(path.join(fixture,'synthetic-ru.f32')),bytes=b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),started=Date.now()
  const result=await ctl.handle('voice:transcribe',{bytes,lang:'ru'})
  assert.match(result.text,/проверка русского голосового ввода/i)
  assert.equal(urls.length,4);console.log('PINNED_RUSSIAN_WORKER_PASS',JSON.stringify({text:result.text,ms:Date.now()-started}))
  ctl.stop()
 }finally{close(root)}
})
