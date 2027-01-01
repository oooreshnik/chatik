'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {createQuotaPeerSettings29,createQuotaPeerService29}=require('../main/quota-peer-settings-29')
const {createQuotaPeerReceiver29}=require('../main/quota-peer-share-29')
const {normalizeCodexQuotaRead,quotaObservationView}=require('../main/provider-quota')
const OWNER='primary',READER='a1111111-1111-4111-8111-111111111111',OTHER='b1111111-1111-4111-8111-111111111111'
const T=Date.UTC(2027,0,1,12),H=3600000,DAY=24*H
const lic='1'.repeat(64),otherLicense='2'.repeat(64)
function cipher(){
 const key=crypto.randomBytes(32)
 return {isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'fixture-aes-gcm',
  encryptString(text){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv);const bytes=Buffer.concat([c.update(text,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),bytes])},
  decryptString(bytes){const d=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));d.setAuthTag(bytes.subarray(12,28));return Buffer.concat([d.update(bytes.subarray(28)),d.final()]).toString('utf8')}
 }
}
function proof(user='fixture-account',at=T){
 const a={userId:user,account:{type:'chatgpt',email:'fixture@example.invalid',workspaceName:'Fixture'}}
 const o=normalizeCodexQuotaRead({accountId:'fixture-provider-id',ordinaryUsageAllowed:true,rateLimits:{limitId:'codex',primary:{usedPercent:35,windowDurationMins:300,resetsAt:(T+H)/1000},secondary:{usedPercent:48,windowDurationMins:10080,resetsAt:(T+DAY)/1000}}},{profileId:OWNER,epoch:'fixture_epoch',scopeConfirmed:true,before:a,after:a,checkedAt:at})
 return {identity:o.identity,view:quotaObservationView(o,at)}
}
function rig(){
 const tmp=fs.realpathSync.native(os.tmpdir()),home=fs.mkdtempSync(path.join(tmp,'chatik-quota-settings-fixture-'))
 let time=T,current=proof(),license=lic,allowed=true,initializations=0
 const file=path.join(home,'quota-peer-settings-29.bin'),safe=cipher(),transport=cipher(),files=new Map(),profiles=[OWNER,READER,OTHER].map(id=>({id,name:'Fixture',status:'active',running:true}))
 const store={read:(id,k)=>files.get(id+':'+k)??null,write:(k,b)=>files.set(OWNER+':'+k,b),remove:k=>{files.delete(OWNER+':'+k);return true}}
 const shared={home,profileId:OWNER,safe,profiles:()=>profiles,authorized:()=>allowed,scope:()=>license}
 const settings=()=>createQuotaPeerSettings29({...shared,identity:()=>current?.identity})
 const service=()=>createQuotaPeerService29({...shared,base:home,localProof:()=>current,transportFactory:()=>{initializations++;return transport},store,now:()=>time})
 const receiver=()=>createQuotaPeerReceiver29({profileId:READER,transportSafe:transport,store,profiles:()=>profiles,authorized:()=>true,now:()=>time})
 function close(){assert.equal(path.dirname(fs.realpathSync.native(home)),tmp);try{fs.unlinkSync(file)}catch(e){if(e.code!=='ENOENT')throw e}fs.rmdirSync(home)}
 return {home,file,safe,settings,service,receiver,files,profiles,close,initializations:()=>initializations,scope:x=>license=x,authorize:x=>allowed=x,proof:x=>current=x,tick:x=>time=x}
}
const input=(revision=0,extra={})=>({enabled:true,receiveEnabled:false,recipients:[READER],deviceRecipients:[],expectedRevision:revision,...extra})
const receiveOnly=(revision=0)=>input(revision,{enabled:false,receiveEnabled:true,recipients:[],deviceRecipients:[]})
const off=(revision)=>input(revision,{enabled:false,receiveEnabled:false,recipients:[],deviceRecipients:[]})
test('settings default off, read only creates no key or transport; explicit confirmation required',()=>{
 const f=rig()
 try{const s=f.settings(),b=f.service();assert.equal(s.config().enabled,false);assert.equal(s.config().available,true);assert.equal(s.material(),null)
  assert.equal(b.config().receiveEnabled,false);assert.deepEqual(b.readAll(),[]);assert.equal(b.tick(),false);assert.equal(f.initializations(),0);assert(!fs.existsSync(f.file))
  assert.throws(()=>s.configure(input(),{confirmed:false}));assert(!fs.existsSync(f.file))
  const v=s.configure(input(),{confirmed:true});assert.equal(v.enabled,true);assert.equal(v.revision,1)
  assert(fs.existsSync(f.file));assert(!fs.readFileSync(f.file).includes(Buffer.from('privateKey')));assert(!JSON.stringify(v).includes(s.material().identity))
  assert.deepEqual(Object.keys(v).sort(),['accountChanged','available','canShare','deviceRecipients','enabled','receiveEnabled','recipients','revision'])
 }finally{f.close()}
})
test('encrypted key and consent persist; same-account new proof allows sharing, changed identity requires new consent',()=>{
 const f=rig()
 try{const s=f.settings();s.configure(input(),{confirmed:true});const material=s.material(),pub=k=>crypto.createPublicKey(k).export({format:'der',type:'spki'}).toString('base64')
  const reloaded=f.settings();assert.equal(reloaded.config().enabled,true);assert.equal(pub(reloaded.material().key),pub(material.key))
  f.proof(proof('fixture-account',T+1000));assert.equal(reloaded.config().enabled,true);assert.equal(reloaded.config().accountChanged,false)
  f.proof(null);assert.equal(reloaded.config().enabled,true);assert.equal(reloaded.config().canShare,false);assert.throws(()=>reloaded.configure(input(1),{confirmed:true}))
  f.proof(proof('different-account'));assert.equal(reloaded.config().enabled,false);assert.equal(reloaded.config().accountChanged,true);assert.equal(reloaded.material(),null)
  assert(reloaded.revokeShare());assert.equal(reloaded.config().revision,2);assert.equal(reloaded.config().accountChanged,false)
  assert.throws(()=>reloaded.configure(input(2),{confirmed:false}));assert(reloaded.configure(input(2),{confirmed:true}).enabled);assert.equal(pub(reloaded.material().key),pub(material.key))
 }finally{f.close()}
})
test('license scope and exact active recipient/expected revision gates; no unsafe plaintext fallback',()=>{
 const f=rig()
 try{const s=f.settings();assert.throws(()=>s.configure(input(0,{recipients:[OWNER]}),{confirmed:true}));assert.throws(()=>s.configure(input(0,{deviceRecipients:[OTHER]}),{confirmed:true}))
  f.profiles.find(p=>p.id===READER).status='archived';assert.throws(()=>s.configure(input(),{confirmed:true}));f.profiles.find(p=>p.id===READER).status='active'
  s.configure(input(),{confirmed:true});assert.throws(()=>s.configure(input(0),{confirmed:true}))
  f.scope(otherLicense);assert.equal(s.config().enabled,false);assert.equal(s.config().receiveEnabled,false);assert.equal(s.material(),null)
  assert(s.configure(receiveOnly(1),{confirmed:true}).receiveEnabled);f.scope(lic);assert.equal(s.config().receiveEnabled,false)
  f.authorize(false);assert.equal(s.config().available,false);assert.throws(()=>s.configure(input(2),{confirmed:true}))
  f.authorize(true);const bytes=fs.readFileSync(f.file);bytes[12]^=1;fs.writeFileSync(f.file,bytes);assert.equal(s.config().available,false);assert.throws(()=>s.configure(input(2),{confirmed:true}))
 }finally{f.close()}
})
test('service explicit enable publishes verified numeric snapshot, no transport from overview, expiry unknown',()=>{
 const f=rig()
 try{const service=f.service(),remote=f.receiver()
  assert.deepEqual(service.readAll(),[]);assert.equal(f.initializations(),0)
  assert(service.configure(input(0,{deviceRecipients:[READER]}),{confirmed:true}).enabled)
  assert.equal(f.initializations(),1);assert.equal(remote.read(OWNER).windows[0].remainingPercent,65)
  assert.equal(remote.deviceRow(OWNER,0).status,'F')
  f.tick(T+91000);service.tick();assert.equal(remote.read(OWNER).state,'unknown')
  service.disconnect();assert.equal(f.files.size,0)
 }finally{f.close()}
})
test('service revokes before publishing a different proof identity; unknown until re-confirmed',()=>{
 const f=rig()
 try{const s=f.service(),remote=f.receiver();s.configure(input(),{confirmed:true});assert.equal(remote.read(OWNER).state,'observed')
  f.tick(T+1000);f.proof(proof('new-account',T+1000));s.tick(true)
  assert.equal(remote.read(OWNER).state,'unknown');assert.equal(s.config().enabled,false);assert.equal(s.config().revision,2)
  f.proof(proof('fixture-account',T+1000));s.tick(true);assert.equal(remote.read(OWNER).state,'unknown')
  assert.throws(()=>s.configure(input(2),{confirmed:false}));s.configure(input(2),{confirmed:true});assert.equal(remote.read(OWNER).state,'observed')
  s.revokeShare();assert.equal(remote.read(OWNER).state,'unknown');assert.equal(s.config().enabled,false)
 }finally{f.close()}
})
test('receive-only creates no owner signing key or sidecars; auth loss disconnects immediately',()=>{
 const f=rig()
 try{const s=f.service();f.proof(null);const v=s.configure(receiveOnly(),{confirmed:true});assert.equal(v.receiveEnabled,true);assert.equal(v.enabled,false);assert.equal(f.settings().material(),null);assert.equal(f.files.size,0);assert.equal(f.initializations(),1)
  assert.deepEqual(s.readAll().map(x=>x.state),['unknown','unknown'])
  f.authorize(false);s.tick();assert.deepEqual(s.readAll(),[]);assert.equal(s.config().available,false);assert.equal(s.config().transportReady,false)
 }finally{f.close()}
})

test('failed revocation storage reports pending, no fresh publication after failed removal',()=>{
 const f=rig()
 try{
  let fault=false
  const files=f.files,store={read:(id,k)=>files.get(id+':'+k)??null,write:(k,b)=>{if(fault)throw Error('fixture write failed');files.set(OWNER+':'+k,b)},remove:k=>{if(fault)return false;files.delete(OWNER+':'+k);return true}}
  // Reuse the service's independently protected local settings while forcing
  // publication/revocation sidecar storage failure; no real user data.
  const s=createQuotaPeerService29({base:f.home,home:f.home,profileId:OWNER,safe:f.safe,profiles:()=>f.profiles,authorized:()=>true,scope:()=>lic,localProof:()=>proof(),transportFactory:cipher,store,now:()=>T})
  assert(s.configure(input(),{confirmed:true}).enabled);assert(files.has(OWNER+':consent'))
  fault=true;const c=s.revokeShare();assert.equal(c.enabled,false);assert.equal(c.revocationPending,true)
  fault=false;s.tick(true);assert.equal(s.config().revocationPending,false)
 }finally{f.close()}
})
