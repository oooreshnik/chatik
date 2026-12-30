'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const A=require('../main/attachments')
const PNG=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63606060f80f0001040100a69ac25f0000000049454e44ae426082','hex')
const nativeImage={createFromBuffer:b=>({isEmpty:()=>false,getSize:()=>({width:1,height:1}),toPNG:()=>PNG,resize(){return this}})}
function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-attachment-test-'))
 const project=path.join(root,'project'),external=path.join(root,'external')
 fs.mkdirSync(project);fs.mkdirSync(external)
 return {root,project:fs.realpathSync.native(project),external,close(){assert.equal(path.dirname(root),os.tmpdir());assert.ok(path.basename(root).startsWith('chatik-attachment-test-'));fs.rmSync(root,{recursive:true,force:true})}}
}
test('native imports copy selected bytes, same base names never overwrite, duplicates within selection dedupe',()=>{
 const f=fixture();try{
  const a=path.join(f.external,'x.txt'); const d=path.join(f.external,'another');fs.mkdirSync(d);const b=path.join(d,'x.txt')
  fs.writeFileSync(a,'alpha');fs.writeFileSync(b,'beta')
  const rows=A.importSelected(f.project,[a,b,a])
  assert.equal(rows.length,2);assert.notEqual(rows[0],rows[1]);assert.ok(rows.every(x=>x.startsWith(A.FOLDER+'/')))
  assert.equal(fs.readFileSync(path.join(f.project,rows[0]),'utf8'),'alpha');assert.equal(fs.readFileSync(path.join(f.project,rows[1]),'utf8'),'beta')
  assert.equal(fs.readFileSync(a,'utf8'),'alpha');assert.equal(fs.readFileSync(b,'utf8'),'beta')
  assert.notEqual(A.importSelected(f.project,[a])[0],rows[0]);assert.equal(A.safeName('CON.txt'),'_CON.txt')
 }finally{f.close()}
})
test('clipboard validates magic, length and names; image bytes preserved exactly',()=>{
 const f=fixture();try{
  const rel=A.pasteImage(f.project,PNG,'image/png',nativeImage)
  assert.match(rel,/Screenshot-.*\.png$/);assert.deepEqual(fs.readFileSync(path.join(f.project,rel)),PNG)
  assert.match(A.pasteImage(f.project,PNG,'image/jpeg',nativeImage),/\.png$/);assert.throws(()=>A.pasteImage(f.project,new Uint8Array(20),'image/png',nativeImage));assert.throws(()=>A.pasteImage(f.project,new Uint8Array(A.MAX_IMAGE+1),'image/png',nativeImage))
 }finally{f.close()}
})
test('size, count, hardlink and junction limits fail before importing',()=>{
 const f=fixture();try{
  const a=path.join(f.external,'big.txt');fs.writeFileSync(a,'x');fs.truncateSync(a,A.MAX_FILE+1)
  assert.throws(()=>A.importSelected(f.project,[a]));assert.throws(()=>A.importSelected(f.project,Array(9).fill(a)))
  const b=path.join(f.external,'safe.txt');fs.writeFileSync(b,'b');const hard=path.join(f.external,'hard.txt');fs.linkSync(b,hard)
  assert.throws(()=>A.importSelected(f.project,[hard]));fs.unlinkSync(hard)
  const dst=path.join(f.project,A.FOLDER);fs.symlinkSync(f.external,dst,'junction')
  assert.throws(()=>A.importSelected(f.project,[b]));assert.equal(fs.readdirSync(f.external).length,2)
 }finally{f.close()}
})
test('source validation and project-only direct refs enforced through workspace IPC handler',async()=>{
 const f=fixture();const Module=require('node:module'),original=Module._load
 const wc={mainFrame:{},isDestroyed:()=>false,send(){}},win={webContents:wc,isDestroyed:()=>false}
 const file=path.join(f.external,'outside.txt');fs.writeFileSync(file,'external text')
 const data=path.join(f.root,'appdata');fs.mkdirSync(data)
 let cb,local=true,picks=0,mode='pick'
 const electron={nativeImage,app:{getPath:k=>k==='documents'?f.root:data,on(){},isPackaged:false},dialog:{showOpenDialog:async()=>{picks++;return {canceled:mode==='cancel',filePaths:[file]}}},safeStorage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}}
 try{
  Module._load=function(id,parent,isMain){if(id==='electron')return electron;return original.apply(this,arguments)}
  const {workspace}=require('../main/workspace')
  const ctl=workspace({guard:(channel,fn)=>{assert.equal(channel,'work:call');cb=fn},win:()=>win,localTest:()=>local,isAuthorized:()=>true,lightSession:()=>null,backend:'https://invalid.example',proxy:()=>({type:'http',host:'localhost',port:1}),proxyUrl:()=> 'http://127.0.0.1:1',prepareLogin:()=>{throw Error('forbidden')}})
  const event={sender:wc,senderFrame:wc.mainFrame}
  const state=await cb(event,'state',{}), root=fs.realpathSync.native(state.root)
  await assert.rejects(cb(event,'references',{files:[file]}));assert.equal(picks,0)
  const paths=await cb(event,'references',{remaining:3});assert.equal(picks,1);assert.equal(fs.readFileSync(path.join(root,paths[0]),'utf8'),'external text')
  const image=await cb(event,'attachment:paste',{root:state.root,bytes:PNG,mime:'image/png',remaining:2});assert.deepEqual(fs.readFileSync(path.join(root,image)),PNG);const thumb=await cb(event,'attachment:image',{root:state.root,rel:image,full:false});assert.match(thumb.data,/^data:image\/png;base64,/)
  await assert.rejects(cb(event,'attachment:paste',{root:state.root,bytes:PNG,mime:'image/png',remaining:0}))
  local=false;await assert.rejects(cb(event,'attachment:paste',{root:state.root,bytes:PNG,mime:'image/png',remaining:2}));await assert.rejects(cb(event,'references',{remaining:2}))
  mode='cancel';assert.deepEqual(await cb(event,'references',{remaining:2}),[])
  ctl.stop()
 }finally{Module._load=original;f.close()}
})

test('actual Codex JSON-RPC passes pasted image as localImage, not only path text',async()=>{
 const f=fixture();try{
  const rel=A.pasteImage(f.project,PNG,'image/png',nativeImage),image=path.join(f.project,rel)
  const {PassThrough,Writable}=require('node:stream'),{EventEmitter}=require('node:events')
  const child=new EventEmitter()
  child.stdout=new PassThrough();child.stderr=new PassThrough()
  child.kill=()=>child.stdout.end()
  let input
  const send=m=>child.stdout.write(JSON.stringify(m)+'\n')
  child.stdin=new Writable({write(data,enc,cb){
   const msg=JSON.parse(data)
   if(msg.method==='initialize')setImmediate(()=>send({id:msg.id,result:{}}))
   if(msg.method==='thread/start')setImmediate(()=>send({id:msg.id,result:{sandbox:{type:'readOnly'},approvalPolicy:'never',cwd:f.project,thread:{id:'fixture-thread'}}}))
   if(msg.method==='turn/start'){
    input=msg.params.input
    setImmediate(()=>{send({id:msg.id,result:{turn:{id:'fixture-turn'}}});setImmediate(()=>send({method:'turn/completed',params:{threadId:'fixture-thread',turn:{id:'fixture-turn',status:'completed'}}}))})
   }
   cb()
  }})
  const task=require('../main/agents').codex({cwd:f.project,env:{CODEX_HOME:f.root,HTTPS_PROXY:'http://127.0.0.1:1'},prompt:'Check attachment',images:[image],emit(){},bin:'fixture',launch:()=>child})
  assert.equal(await task.done,'')
  assert.deepEqual(input,[{type:'text',text:'Check attachment',text_elements:[]},{type:'localImage',path:image}])
 }finally{f.close()}
})
