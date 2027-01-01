'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const {createQuotaPeerStore29,createQuotaPeerPublisher29,createQuotaPeerReceiver29,FRESH}=require('../main/quota-peer-share-29')
const {normalizeCodexQuotaRead,quotaObservationView}=require('../main/provider-quota')
const OWNER='primary',READER='a1111111-1111-4111-8111-111111111111',OTHER='b1111111-1111-4111-8111-111111111111'
const T=Date.UTC(2027,0,1,12),H=3600000,DAY=24*H
const originalEpoch='c1111111-1111-4111-8111-111111111111',replacementEpoch='d1111111-1111-4111-8111-111111111111'
function cipher(){
 const key=crypto.randomBytes(32)
 return {isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'fixture-aes-gcm',
  encryptString(text){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv);c.setAAD(Buffer.from('fixture transport'));const bytes=Buffer.concat([c.update(text,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),bytes])},
  decryptString(bytes){const d=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));d.setAAD(Buffer.from('fixture transport'));d.setAuthTag(bytes.subarray(12,28));return Buffer.concat([d.update(bytes.subarray(28)),d.final()]).toString('utf8')}
 }
}
const view=(at=T,over={})=>{
 const account={userId:'private-user-id',account:{type:'chatgpt',email:'private@example.invalid',workspaceName:'Private Workspace'}}
 const o=normalizeCodexQuotaRead({accountId:'private-provider-account',ordinaryUsageAllowed:true,rateLimits:{limitId:'codex',primary:{usedPercent:35,windowDurationMins:300,resetsAt:(T+H)/1000},secondary:{usedPercent:48,windowDurationMins:10080,resetsAt:(T+DAY)/1000}}},{profileId:OWNER,epoch:'private_route_epoch',scopeConfirmed:true,before:account,after:account,checkedAt:at})
 return {...quotaObservationView(o,at),...over}
}
function fixture(){
 let time=T,authorized=true,consent={enabled:true,revision:1,recipients:[READER],deviceRecipients:[]}
 const key=crypto.generateKeyPairSync('ed25519').privateKey,transportSafe=cipher(),files=new Map(),reads=[]
 const roster=[OWNER,READER,OTHER].map(id=>({id,status:'active',running:true}))
 const index=(owner,kind)=>owner+':'+kind
 const store={read(owner,kind){reads.push([owner,kind]);return files.get(index(owner,kind))??null},write(kind,b){files.set(index(OWNER,kind),b)},remove(kind){files.delete(index(OWNER,kind))}}
 const shared={transportSafe,store,profiles:()=>roster,authorized:()=>authorized,now:()=>time}
 const publisher=(extra={})=>createQuotaPeerPublisher29({...shared,profileId:OWNER,epoch:originalEpoch,key,consent:()=>consent,...extra})
 const receiver=(extra={})=>createQuotaPeerReceiver29({...shared,profileId:READER,...extra})
 const decode=kind=>JSON.parse(transportSafe.decryptString(files.get(index(OWNER,kind))))
 const replace=(kind,x)=>files.set(index(OWNER,kind),transportSafe.encryptString(JSON.stringify(x)))
 const signed=body=>({body,sig:crypto.sign(null,Buffer.from(JSON.stringify(body)),key).toString('base64')})
 return {store,files,reads,roster,key,transportSafe,publisher,receiver,decode,replace,signed,
  tick:t=>{time=t},consent:c=>{consent=c},authorize:x=>{authorized=x},archive:id=>{roster.find(r=>r.id===id).status='archived'},running:(id,value)=>{roster.find(r=>r.id===id).running=value}}
}
const U=slot=>({slot,observed_at:0,status:'U',five_remaining:null,five_reset:null,week_remaining:null,week_reset:null})
test('authorized signed+encrypted explicit recipient sees only verified numeric windows; M5 separate opt-in',()=>{
 const f=fixture(),p=f.publisher(),r=f.receiver()
 assert.equal(p.publish(view()),true)
 const out=r.read(OWNER)
 assert.deepEqual(out,{profileId:OWNER,state:'observed',checkedAt:T,windows:[{durationMins:300,remainingPercent:65,resetAt:T+H},{durationMins:10080,remainingPercent:52,resetAt:T+DAY}],deviceAllowed:false})
 assert.deepEqual(r.deviceRow(OWNER,0),U(0))
 assert.equal(f.receiver({profileId:OTHER}).read(OWNER).state,'unknown')
 for(const kind of ['consent','snapshot']){
  const bytes=f.files.get(OWNER+':'+kind),body=f.decode(kind).body
  assert(Buffer.isBuffer(bytes));assert(!bytes.includes(Buffer.from('primary')))
  for(const secret of ['private-user-id','private-provider-account','private@example.invalid','Private Workspace','private_route_epoch','permission','identity','accessToken'])assert(!JSON.stringify(body).includes(secret))
 }
 f.consent({enabled:true,revision:2,recipients:[READER],deviceRecipients:[READER]});f.tick(T+1000);assert(p.publish(view()))
 assert.deepEqual(r.deviceRow(OWNER,3),{slot:3,observed_at:T/1000,status:'F',five_remaining:65,five_reset:(T+H)/1000,week_remaining:52,week_reset:(T+DAY)/1000})
})
test('unknown, stale, unverified or malformed owner read cannot acquire peer numbers',()=>{
 for(const v of [view(T,{state:'unknown'}),view(T,{state:'unverified'}),view(T,{state:'stale'}),view(T,{profileId:OTHER}),view(T,{permission:null}),view(T,{windows:[]})]){
  const f=fixture(),p=f.publisher(),r=f.receiver()
  assert(p.publish(v));assert.equal(r.read(OWNER).state,'unknown');assert.deepEqual(f.decode('snapshot').body.windows,[])
 }
 const f=fixture(),p=f.publisher(),r=f.receiver()
 assert(p.publish(view()));f.tick(T+FRESH+1);assert.equal(r.read(OWNER).state,'unknown')
 assert(p.publish(view()));assert.equal(f.decode('snapshot').body.checkedAt,null);assert.equal(r.read(OWNER).state,'unknown')
})
test('revocation replaces consent atomically; replayed old observation or old consent cannot restore numbers',()=>{
 const f=fixture(),p=f.publisher(),r=f.receiver()
 assert(p.publish(view()));assert.equal(r.read(OWNER).state,'observed')
 const oldC=f.files.get('primary:consent'),oldS=f.files.get('primary:snapshot')
 f.tick(T+10);f.consent({enabled:false,revision:2,recipients:[],deviceRecipients:[]});assert(p.publish(view()))
 assert.equal(f.files.has('primary:snapshot'),false);assert.equal(r.read(OWNER).state,'unknown')
 f.files.set('primary:consent',oldC);f.files.set('primary:snapshot',oldS)
 assert.equal(r.read(OWNER).state,'unknown');assert.deepEqual(r.deviceRow(OWNER,1),U(1))
})
test('publisher rejects same revision consent mutation, missing owner authorization or closed owner',()=>{
 const f=fixture(),p=f.publisher(),r=f.receiver()
 assert(p.publish(view()));f.consent({enabled:true,revision:1,recipients:[OTHER],deviceRecipients:[]});assert.equal(p.publish(view()),false);assert.equal(r.read(OWNER).state,'unknown')
 f.consent({enabled:true,revision:2,recipients:[READER],deviceRecipients:[]});assert(p.publish(view()))
 f.authorize(false);assert.equal(r.read(OWNER).state,'unknown');assert.equal(p.publish(view()),false)
 f.authorize(true);assert(p.publish(view()));f.running(OWNER,false);assert.equal(r.read(OWNER).state,'unknown');assert.equal(p.publish(view()),false)
 f.running(OWNER,true);assert(p.publish(view()));p.close();assert.equal(r.read(OWNER).state,'unknown');assert.equal(p.publish(view()),false)
})
test('malformed/cross-purpose/wrong owner revision or forged signature never enters peer view',()=>{
 for(const mutate of [
  b=>({...b,purpose:'command-control'}),b=>({...b,profileId:OTHER}),b=>({...b,epoch:replacementEpoch}),b=>({...b,publicationRevision:b.publicationRevision+1}),b=>({...b,consentRevision:99}),
  b=>({...b,windows:[{...b.windows[0],remainingPercent:99}]}),b=>({...b,windows:[{...b.windows[0],remainingPercent:101}]}),b=>({...b,windows:[{...b.windows[0],token:'leak'}]}),
  b=>({...b,windows:[b.windows[0],b.windows[0]]}),b=>({...b,checkedAt:T+100}),b=>({...b,permission:true})
 ]){
  const f=fixture(),p=f.publisher(),r=f.receiver()
  assert(p.publish(view()));f.replace('snapshot',f.signed(mutate(f.decode('snapshot').body)))
  assert.equal(r.read(OWNER).state,'unknown')
 }
 const f=fixture(),p=f.publisher(),r=f.receiver();assert(p.publish(view()))
 const x=f.decode('snapshot');x.body.windows[0].remainingPercent=99;f.replace('snapshot',x)
 assert.equal(r.read(OWNER).state,'unknown')
 const bytes=f.files.get('primary:consent');bytes[12]^=1;assert.equal(r.read(OWNER).state,'unknown')
})
test('separate signing key, explicit pinned identity, monotonic epoch/revision and clock rollback',()=>{
 const f=fixture(),p=f.publisher(),r=f.receiver();assert(p.publish(view()));assert.equal(r.read(OWNER).state,'observed')
 const oldC=f.files.get('primary:consent'),oldS=f.files.get('primary:snapshot')
 const foreign=crypto.generateKeyPairSync('ed25519').privateKey
 f.tick(T+10);assert(f.publisher({key:foreign,epoch:replacementEpoch}).publish(view()))
 assert.equal(r.read(OWNER).state,'unknown')
 const pin=crypto.createPublicKey(f.key).export({format:'der',type:'spki'}).toString('base64')
 assert.equal(f.receiver({expectedKey:()=>pin}).read(OWNER).state,'unknown')
 f.tick(T+20);const next=f.publisher({epoch:replacementEpoch});assert(next.publish(view()));assert.equal(r.read(OWNER).state,'observed')
 f.files.set('primary:consent',oldC);f.files.set('primary:snapshot',oldS);assert.equal(r.read(OWNER).state,'unknown')
 f.tick(T+5);assert.equal(r.read(OWNER).state,'unknown')
})
test('read-only exact roster paths and second consent read prevent race on opt-out',()=>{
 const f=fixture(),p=f.publisher()
 assert(p.publish(view()))
 const r=f.receiver();assert.equal(r.readAll().length,2)
 assert(f.reads.every(([owner,kind])=>[OWNER,OTHER].includes(owner)&&['consent','snapshot'].includes(kind)))
 f.reads.length=0;assert.equal(r.read('not-a-profile').state,'unknown');assert.deepEqual(f.reads,[])
 const raced=f.receiver({store:{...f.store,read(owner,kind){const b=f.store.read(owner,kind);if(kind==='snapshot'){f.consent({enabled:false,revision:2,recipients:[],deviceRecipients:[]});f.tick(T+1);p.publish(view())}return b}}})
 assert.equal(raced.read(OWNER).state,'unknown')
})
test('signed consent and metrics must match same publication; receiver refuses unchanged-revision consent drift',()=>{
 const f=fixture(),p=f.publisher(),r=f.receiver();assert(p.publish(view()));assert.equal(r.read(OWNER).state,'observed')
 const old=f.files.get('primary:snapshot');f.tick(T+1);assert(p.publish(view()));f.files.set('primary:snapshot',old)
 assert.equal(r.read(OWNER).state,'unknown')
 const bad=f.decode('consent').body;bad.publicationRevision++;bad.consent={enabled:true,revision:1,recipients:[READER],deviceRecipients:[READER]}
 f.replace('consent',f.signed(bad))
 assert.equal(r.read(OWNER).state,'unknown')
})
test('scope revocation during publish removes descriptor and metric, no partial numeric data',()=>{
 const f=fixture()
 const p=f.publisher({store:{...f.store,write(kind,b){f.store.write(kind,b);if(kind==='snapshot')f.authorize(false)}}})
 assert.equal(p.publish(view()),false);assert.equal(f.files.size,0);assert.equal(f.receiver().read(OWNER).state,'unknown')
})

test('fixed filesystem sidecars are encrypted, bounded, and owner-write-only in a unique fixture directory',()=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
 const tmp=fs.realpathSync.native(os.tmpdir()),base=fs.mkdtempSync(path.join(tmp,'chatik-quota-peer-fixture-'))
 const shared=path.join(base,'quota-peer-share-29')
 try{
  const ownerStore=createQuotaPeerStore29({base,profileId:OWNER}),readerStore=createQuotaPeerStore29({base,profileId:READER})
  const f=fixture(),p=f.publisher({store:ownerStore}),r=f.receiver({store:readerStore})
  assert(p.publish(view()));assert.equal(r.read(OWNER).state,'observed')
  const files=fs.readdirSync(shared).sort();assert.deepEqual(files,['primary.consent.bin','primary.snapshot.bin'])
  assert(!fs.readFileSync(path.join(shared,files[0])).includes(Buffer.from('chatik.quota-consent.29')))
  assert.equal(readerStore.read('..','consent'),null)
  assert.throws(()=>readerStore.write('../primary.consent.bin',Buffer.from('x')))
  assert.throws(()=>readerStore.write('snapshot',Buffer.alloc(16385)))
  readerStore.remove('consent');assert.equal(r.read(OWNER).state,'observed')
  p.close();assert.equal(r.read(OWNER).state,'unknown')
 }finally{
  // No recursive delete; only remove files in the exact verified fixture.
  assert.equal(path.dirname(fs.realpathSync.native(base)),tmp)
  if(fs.existsSync(shared)){
   for(const name of ['primary.consent.bin','primary.snapshot.bin',READER+'.consent.bin',READER+'.snapshot.bin'])try{fs.unlinkSync(path.join(shared,name))}catch(e){if(e.code!=='ENOENT')throw e}
   fs.rmdirSync(shared)
  }
  fs.rmdirSync(base)
 }
})
