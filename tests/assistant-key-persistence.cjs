// Synthetic, on-disk service restart test. Never uses actual app userData,
// real secrets, DPAPI, microphones, network or billable providers.
'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {EventEmitter}=require('node:events')
const {createLiveAssistant}=require('../main/assistant-live')
const wp=require('../main/working-profiles'),pm=require('../main/project-memory')
const temp=fs.realpathSync.native(os.tmpdir())
test('voice key persists across synthetic service restart, remains encrypted and profile-local, no auto mic',async()=>{
 const root=fs.mkdtempSync(path.join(temp,'chatik-voice-key-fixture-'))
 const aesKey=crypto.randomBytes(32)
 const encrypt=(text,profileId)=>{
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',aesKey,iv)
  cipher.setAAD(Buffer.from(profileId));const ct=Buffer.concat([cipher.update(text,'utf8'),cipher.final()])
  return 'enc:'+Buffer.concat([iv,cipher.getAuthTag(),ct]).toString('base64')
 }
 const decrypt=(value,profileId)=>{
  const b=Buffer.from(value.slice(4),'base64'),dec=crypto.createDecipheriv('aes-256-gcm',aesKey,b.subarray(0,12))
  dec.setAAD(Buffer.from(profileId));dec.setAuthTag(b.subarray(12,28))
  return Buffer.concat([dec.update(b.subarray(28)),dec.final()]).toString('utf8')
 }
 const key1='AQ.synthetic.primary.only.'+'a'.repeat(30),key2='AQ.synthetic.secondary.only.'+'b'.repeat(30)
 const registry=wp.registry(root)
 const second=registry.handle('create',{name:'Fixture secondary'},'primary',()=>true)
 const services=[]
 function service(id,seal=encrypt){
  const dir=registry.profileDir(id,{create:true}),file=path.join(dir,'settings.json')
  const seen={arm:0,connect:0,stop:0},access={allowed:true}
  const load=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{}
  const save=s=>{const tmp=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify(s),{flag:'wx',mode:0o600});try{fs.renameSync(tmp,file)}finally{fs.rmSync(tmp,{force:true})}}
  const api=createLiveAssistant({proxy:()=>({type:'http',host:'127.0.0.1',port:1}),allowed:()=>access.allowed,emit:()=>{},arm:()=>seen.arm++,revoke:()=>{},loadSettings:load,saveSettings:save,encrypt:text=>seal(text,id),decrypt:value=>decrypt(value,id),connector:(_proxy,key)=>{
   seen.connect++;seen.key=key;const ws=new EventEmitter;ws.send=()=>true;ws.close=()=>seen.stop++
   return ws
  }})
  services.push(api);return {api,file,seen,access,load}
 }
 const status=async(s,expected)=>{
  const value=await s.api.handle('assistant:status')
  assert.equal(value.configured,expected);assert.equal(value.active,false)
  assert.ok(!JSON.stringify(value).includes('keyEnc'))
  assert.ok(!JSON.stringify(value).includes(key1));assert.ok(!JSON.stringify(value).includes(key2))
  assert.equal(s.seen.connect,0);assert.equal(s.seen.arm,0)
 }
 try{
  const a=service('primary'),b=service(second.id)
  await status(a,false);await status(b,false)
  await a.api.handle('assistant:configure',{key:key1,voice:'Puck',seconds:55,memory:true})
  const bytes=fs.readFileSync(a.file,'utf8')
  assert.ok(!bytes.includes(key1));assert.match(a.load().assistantLive.keyEnc,/^enc:/)
  assert.equal(b.load().assistantLive,undefined)
  await a.api.handle('assistant:stop')
  const restarted=service('primary'),other=service(second.id)
  await status(restarted,true);await status(other,false)
  assert.equal((await restarted.api.handle('assistant:status')).voice,'Puck')
  assert.equal((await restarted.api.handle('assistant:status')).seconds,55)
  await assert.rejects(restarted.api.handle('assistant:start'),/./)
  assert.equal(restarted.seen.connect,0)
  await other.api.handle('assistant:configure',{key:key2})
  assert.notEqual(a.file,other.file)
  assert.ok(!fs.readFileSync(other.file,'utf8').includes(key2))
  assert.equal(decrypt(restarted.load().assistantLive.keyEnc,'primary'),key1)
  assert.throws(()=>decrypt(restarted.load().assistantLive.keyEnc,second.id))
  // Opening status after app/service restart is passive; only explicit arm/start
  // retrieves the stored key for the connector (a fake connector in this test).
  await restarted.api.handle('assistant:arm')
  await restarted.api.handle('assistant:start',{root:'fixture',chat:''})
  assert.equal(restarted.seen.arm,1);assert.equal(restarted.seen.connect,1);assert.equal(restarted.seen.key,key1)
  // Account/entitlement loss stops the session, blocks access; the user's own
  // Gemini key stays encrypted in the same profile to avoid repeated entry.
  restarted.access.allowed=false;await restarted.api.handle('assistant:stop')
  assert.equal(restarted.seen.stop,1)
  await assert.rejects(restarted.api.handle('assistant:status'),/./)
  await assert.rejects(restarted.api.handle('assistant:configure',{key:key2}),/./)
  const db={root:'fixture',projects:['fixture'],studio:{},chats:[{id:'one',root:'fixture',messages:[{role:'user',text:'private'}],codexThread:'old-account'}]}
  pm.ensure(db);pm.suspendOnAccountChange(db)
  assert.equal(db.memoryStore.enabled,false);assert.equal(db.chats[0].contextStart,1);assert.equal(db.chats[0].codexThread,undefined)
  const again=service('primary'),otherRestart=service(second.id)
  await status(again,true);await status(otherRestart,true)
  await otherRestart.api.handle('assistant:configure',{removeKey:true})
  await status(service(second.id),false);await status(again,true)
  const noVault=service(second.id,text=>'plain:'+text)
  await assert.rejects(noVault.api.handle('assistant:configure',{key:key2}),/./)
  await status(service(second.id),false)
  assert.ok(!fs.readFileSync(otherRestart.file,'utf8').includes(key2))
  assert.ok(!fs.readFileSync(again.file,'utf8').includes(key1))
 }finally{
  for(const s of services)await s.handle('assistant:stop').catch(()=>{})
  const actual=fs.realpathSync.native(root)
  assert.equal(path.dirname(actual),temp);assert.match(path.basename(actual),/^chatik-voice-key-fixture-/)
  fs.rmSync(actual,{recursive:true,force:true})
 }
})
