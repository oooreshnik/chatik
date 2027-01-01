'use strict'
// Separate read-only quota sharing purpose. Never use command-broker consent,
// proof or keys to authorize it. The caller injects the existing secure
// shared-profile transport cipher and a *separate* local Ed25519 owner key.
// Same OS user is not an OS isolation boundary, as in the existing broker.
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path')
const {verifiedQuotaView}=require('./orchestrator-overview')
const MAX=16384,FRESH=90000,MAX_PROFILES=5,MAX_SEEN=128
const DESCRIPTOR='chatik.quota-consent.29',SNAPSHOT='chatik.quota-snapshot.29'
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const profile=v=>v==='primary'||typeof v==='string'&&UUID.test(v)
const tick=v=>Number.isSafeInteger(v)&&v>=946684800000&&v<4102444800000
const revision=v=>Number.isSafeInteger(v)&&v>0
const object=v=>!!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype
const exact=(v,keys)=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const auth=f=>{try{return f()===true}catch{return false}}
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex')
const equalPath=(a,b)=>process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b)
const check=(x)=>{if(!x)throw Error('Quota share unavailable')}
function secure(cipher){check(cipher?.isEncryptionAvailable?.()===true&&cipher.getSelectedStorageBackend?.()!=='basic_text'&&typeof cipher.encryptString==='function'&&typeof cipher.decryptString==='function')}
function members(fn){try{const rows=fn();return Array.isArray(rows)&&rows.length<=MAX_PROFILES&&rows.every(r=>profile(r?.id))&&new Set(rows.map(r=>r.id)).size===rows.length?rows:[]}catch{return []}}
const member=(fn,id)=>members(fn).some(r=>r.id===id&&r.status==='active'&&r.running===true)
const listOK=(v,id)=>Array.isArray(v)&&v.length<MAX_PROFILES&&v.every(x=>profile(x)&&x!==id)&&new Set(v).size===v.length
function validConsent(c,id){
 return exact(c,['enabled','revision','recipients','deviceRecipients'])&&typeof c.enabled==='boolean'&&revision(c.revision)&&listOK(c.recipients,id)&&listOK(c.deviceRecipients,id)&&c.deviceRecipients.every(x=>c.recipients.includes(x))&&(c.enabled?c.recipients.length>0:c.recipients.length===0)
}
const consentCopy=c=>({enabled:c.enabled,revision:c.revision,recipients:[...c.recipients],deviceRecipients:[...c.deviceRecipients]})
const descriptorFields=['version','purpose','profileId','epoch','publicationRevision','consent','at','expiresAt','publicKey','snapshotHash']
const snapshotFields=['version','purpose','profileId','epoch','publicationRevision','consentRevision','at','expiresAt','state','checkedAt','windows']
function common(b,purpose,owner,now){
 return b.version===1&&b.purpose===purpose&&b.profileId===owner&&profile(owner)&&typeof b.epoch==='string'&&UUID.test(b.epoch)&&revision(b.publicationRevision)&&tick(b.at)&&b.at<=now&&b.expiresAt===b.at+FRESH&&b.expiresAt>now
}
function keyFrom(value){
 check(typeof value==='string'&&value.length<=512&&/^[A-Za-z0-9+/=]+$/.test(value))
 const key=crypto.createPublicKey({key:Buffer.from(value,'base64'),format:'der',type:'spki'})
 check(key.asymmetricKeyType==='ed25519'&&key.export({format:'der',type:'spki'}).toString('base64')===value)
 return key
}
function seal(body,key,cipher){
 secure(cipher)
 const envelope={body,sig:crypto.sign(null,Buffer.from(JSON.stringify(body)),key).toString('base64')}
 const wire=cipher.encryptString(JSON.stringify(envelope))
 check(Buffer.isBuffer(wire)&&wire.length>0&&wire.length<=MAX)
 return wire
}
function unseal(bytes,cipher){
 secure(cipher);check(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=MAX)
 const raw=cipher.decryptString(bytes);check(typeof raw==='string'&&Buffer.byteLength(raw,'utf8')<=MAX)
 const x=JSON.parse(raw);check(exact(x,['body','sig'])&&object(x.body)&&typeof x.sig==='string'&&/^[A-Za-z0-9+/]{86}==$/.test(x.sig))
 return x
}
const signedOK=(x,key)=>crypto.verify(null,Buffer.from(JSON.stringify(x.body)),key,Buffer.from(x.sig,'base64'))
function windowOK(w){
 return exact(w,['durationMins','remainingPercent','resetAt'])&&[300,10080].includes(w.durationMins)&&Number.isInteger(w.remainingPercent)&&w.remainingPercent>=0&&w.remainingPercent<=100&&(w.resetAt===null||tick(w.resetAt))
}
function snapshotBody(view,id,at){
 const v=verifiedQuotaView(id,view,at)
 if(!['available','blocked'].includes(v.state)||!tick(v.checkedAt)||at-v.checkedAt>FRESH)return {state:'unknown',checkedAt:null,windows:[]}
 // Permission and account identity are *not* shared. Only exact observed
 // standard window metrics survive the owner-side verified projection.
 return {state:'observed',checkedAt:v.checkedAt,windows:v.windows.map(w=>({durationMins:w.durationMins,remainingPercent:w.remainingPercent,resetAt:w.resetAt}))}
}
function validSnapshot(b,d,now){
 return exact(b,snapshotFields)&&common(b,SNAPSHOT,d.profileId,now)&&b.epoch===d.epoch&&b.publicationRevision===d.publicationRevision&&b.consentRevision===d.consent.revision&&b.at===d.at&&b.expiresAt===d.expiresAt&&Array.isArray(b.windows)&&b.windows.length<=2&&
 (b.state==='unknown'?b.checkedAt===null&&b.windows.length===0:b.state==='observed'&&tick(b.checkedAt)&&b.checkedAt<=b.at&&b.at-b.checkedAt<=FRESH&&b.windows.length>0&&b.windows.every(w=>windowOK(w)&&(w.resetAt===null||w.resetAt>b.checkedAt))&&new Set(b.windows.map(w=>w.durationMins)).size===b.windows.length)
}
// Fixed sidecars under the existing shared-profile root. Never enumerate
// peer homes or read their DB/credentials. Writer can only mutate its own
// two paths; reader receives a profile from the main-owned roster.
function createQuotaPeerStore29({base,profileId}={}){
 check(path.isAbsolute(base)&&profile(profileId))
 const root=path.resolve(base),shared=path.join(root,'quota-peer-share-29')
 function directory(p,create=false){
  if(create)fs.mkdirSync(p,{mode:0o700,recursive:true})
  const s=fs.lstatSync(p);check(s.isDirectory()&&!s.isSymbolicLink()&&equalPath(fs.realpathSync.native(p),p))
 }
 function file(owner,kind){check(profile(owner)&&['consent','snapshot'].includes(kind));return path.join(shared,owner+'.'+kind+'.bin')}
 function regular(f){
  const s=fs.lstatSync(f);check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size>0&&s.size<=MAX&&equalPath(fs.realpathSync.native(f),f));return s
 }
 function read(owner,kind){
  let fd
  try{
   directory(root);directory(shared);const f=file(owner,kind),before=regular(f)
   fd=fs.openSync(f,'r');const stat=fs.fstatSync(fd)
   check(stat.isFile()&&stat.nlink===1&&stat.dev===before.dev&&stat.ino===before.ino&&stat.size===before.size&&stat.size<=MAX)
   const bytes=Buffer.alloc(stat.size);let at=0
   while(at<bytes.length){const n=fs.readSync(fd,bytes,at,bytes.length-at,at);check(n>0);at+=n}
   const after=fs.fstatSync(fd);check(after.size===stat.size&&after.mtimeMs===stat.mtimeMs&&after.ino===stat.ino&&after.nlink===1)
   return bytes
  }catch{return null}finally{if(fd!==undefined)try{fs.closeSync(fd)}catch{}}
 }
 function write(kind,bytes){
  check(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=MAX);directory(root);directory(shared,true)
  const f=file(profileId,kind)
  try{regular(f)}catch(e){if(e.code!=='ENOENT')throw e}
  const tmp=f+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,bytes,{flag:'wx',mode:0o600})
  try{fs.renameSync(tmp,f)}finally{try{fs.unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}
 }
 function remove(kind){try{directory(root);directory(shared);const f=file(profileId,kind);regular(f);fs.unlinkSync(f);return true}catch(e){return e.code==='ENOENT'}}
 return Object.freeze({read,write,remove})
}
function createQuotaPeerPublisher29({profileId,epoch,key,transportSafe,store,profiles,authorized,consent,now=Date.now}={}){
 check(profile(profileId)&&typeof epoch==='string'&&UUID.test(epoch)&&key?.asymmetricKeyType==='ed25519'&&key.type==='private'&&typeof authorized==='function'&&typeof profiles==='function'&&typeof consent==='function'&&typeof store?.write==='function'&&typeof store?.remove==='function')
 const publicKey=crypto.createPublicKey(key).export({format:'der',type:'spki'}).toString('base64')
 let publicationRevision=0,lastAt=null,lastConsent=null,closed=false
 const erase=()=>{let ok=true;try{if(store.remove('consent')===false)ok=false}catch{ok=false}try{if(store.remove('snapshot')===false)ok=false}catch{ok=false}return ok}
 function publish(view){
  try{
   if(closed||!auth(authorized)||!member(profiles,profileId)){erase();return false}
   const at=now(),raw=consent()
   if(!tick(at)||lastAt!==null&&at<lastAt||!validConsent(raw,profileId)){erase();return false}
   const c=consentCopy(raw)
   if(lastConsent&&(c.revision<lastConsent.revision||c.revision===lastConsent.revision&&hash(c)!==hash(lastConsent))){erase();return false}
   const commonBody={version:1,profileId,epoch,publicationRevision:++publicationRevision,at,expiresAt:at+FRESH}
   const snapshot=c.enabled?{...commonBody,purpose:SNAPSHOT,consentRevision:c.revision,...snapshotBody(view,profileId,at)}:null
   const descriptor={...commonBody,purpose:DESCRIPTOR,consent:c,publicKey,snapshotHash:snapshot?hash(snapshot):null}
   const unchanged=()=>{const v=consent();return auth(authorized)&&member(profiles,profileId)&&validConsent(v,profileId)&&hash(consentCopy(v))===hash(c)&&!closed}
   if(!unchanged()){erase();return false}
   if(c.enabled){
    // Publish metrics first, consent descriptor last. Mismatching revisions
    // are always rejected; there is no partially updated numeric view.
    store.write('snapshot',seal(snapshot,key,transportSafe))
    if(!unchanged()){erase();return false}
    store.write('consent',seal(descriptor,key,transportSafe))
   }else{
    store.write('consent',seal(descriptor,key,transportSafe));store.remove('snapshot')
   }
   if(!unchanged()){erase();return false}
   lastAt=at;lastConsent=c;return true
  }catch{erase();return false}
 }
 function close(){closed=true;return erase()}
 return Object.freeze({publish,close})
}
const unknown=(id)=>({profileId:id,state:'unknown',checkedAt:null,windows:[],deviceAllowed:false})
function createQuotaPeerReceiver29({profileId,transportSafe,store,profiles,authorized,expectedKey=()=>null,now=Date.now}={}){
 check(profile(profileId)&&typeof authorized==='function'&&typeof profiles==='function'&&typeof store?.read==='function'&&typeof expectedKey==='function')
 const seen=new Map()
 let lastClock=null
 const available=owner=>auth(authorized)&&owner!==profileId&&member(profiles,profileId)&&member(profiles,owner)
 function descriptor(owner,at){
  const item=unseal(store.read(owner,'consent'),transportSafe),d=item.body
  check(exact(d,descriptorFields)&&common(d,DESCRIPTOR,owner,at)&&validConsent(d.consent,owner)&&(d.consent.enabled?typeof d.snapshotHash==='string'&&/^[a-f0-9]{64}$/.test(d.snapshotHash):d.snapshotHash===null))
  const key=keyFrom(d.publicKey),trusted=expectedKey(owner)
  // If an explicit local pin exists, use it; otherwise trust only the
  // authenticated same-OS-user transport and pin the first owner key for this
  // receiver lifetime. This is not an isolation claim against native peers.
  check((trusted===null||trusted===d.publicKey)&&signedOK(item,key))
  return {d,key,sig:hash(item)}
 }
 function fence(d,sig){
  const owner=d.profileId,old=seen.get(owner)
  if(!old){if(seen.size>=MAX_SEEN)return false;seen.set(owner,{key:d.publicKey,epoch:d.epoch,revision:d.publicationRevision,consent:d.consent.revision,consentHash:hash(d.consent),at:d.at,sig,retired:new Set(),conflict:false});return true}
  if(old.key!==d.publicKey||d.consent.revision<old.consent||d.at<old.at||d.consent.revision===old.consent&&hash(d.consent)!==old.consentHash)return false
  if(old.epoch===d.epoch){
   if(d.publicationRevision<old.revision)return false
   if(d.publicationRevision===old.revision){if(old.sig!==sig)old.conflict=true;return !old.conflict}
  }else{
   if(d.at<=old.at||old.retired.has(d.epoch)||old.retired.size>=MAX_SEEN)return false
   old.retired.add(old.epoch)
  }
  seen.set(owner,{...old,epoch:d.epoch,revision:d.publicationRevision,consent:d.consent.revision,consentHash:hash(d.consent),at:d.at,sig,conflict:false})
  return true
 }
 function inspect(owner){
  const none=id=>({view:unknown(id),deviceScope:null})
  if(!profile(owner)||!available(owner))return none(profile(owner)?owner:null)
  try{
   const at=now();check(tick(at)&& (lastClock===null||at>=lastClock));lastClock=at
   const {d,key,sig}=descriptor(owner,at)
   if(!fence(d,sig)||!d.consent.enabled||!d.consent.recipients.includes(profileId))return none(owner)
   const item=unseal(store.read(owner,'snapshot'),transportSafe),b=item.body
   check(signedOK(item,key)&&validSnapshot(b,d,at)&&hash(b)===d.snapshotHash)
   // Read the current consent again to avoid exposing a previously authorized
   // row after opt-out/rotation during collection. No local peer DB involved.
   const again=descriptor(owner,now()),finalNow=now()
   if(!tick(finalNow)||finalNow<at||d.expiresAt<=finalNow||again.sig!==sig||!available(owner)||!fence(again.d,again.sig))return none(owner)
   lastClock=finalNow
   const deviceScope=d.consent.deviceRecipients.includes(profileId)?hash([d.profileId,d.epoch,d.publicKey,d.consent.revision,profileId]):null
   if(b.state!=='observed'||finalNow-b.checkedAt>FRESH||b.windows.some(w=>w.resetAt!==null&&w.resetAt<=finalNow))return {view:unknown(owner),deviceScope}
   return {view:{profileId:owner,state:'observed',checkedAt:b.checkedAt,windows:b.windows.map(w=>({...w})),deviceAllowed:!!deviceScope},deviceScope}
  }catch{return none(owner)}
 }
 const read=owner=>inspect(owner).view
 function readAll(){return members(profiles).filter(p=>p.id!==profileId&&p.status==='active').map(p=>read(p.id))}
 // For use by a future authorized Chatik device publication, not Dot.
 // Re-read consent on each call; caller must also revalidate at wire commit.
 const emptySlot=slot=>({slot,observed_at:0,status:'U',five_remaining:null,five_reset:null,week_remaining:null,week_reset:null})
 function deviceView(owner,slot=0){
  check(Number.isInteger(slot)&&slot>=0&&slot<MAX_PROFILES)
  const {view:v,deviceScope}=inspect(owner)
  if(!deviceScope)return null
  const sec=ms=>Number.isSafeInteger(ms)&&ms>=1704067200000&&ms<2147483648000?Math.floor(ms/1000):null
  let row=emptySlot(slot)
  if(v.state==='observed'&&sec(v.checkedAt)!==null){
   const a=v.windows.find(w=>w.durationMins===300),b=v.windows.find(w=>w.durationMins===10080)
   row={slot,observed_at:sec(v.checkedAt),status:'F',five_remaining:a?.remainingPercent??null,five_reset:a?.resetAt%1000===0?sec(a.resetAt):null,week_remaining:b?.remainingPercent??null,week_reset:b?.resetAt%1000===0?sec(b.resetAt):null}
  }
  // Internal binding for the main publisher only; never send owner ID or
  // consent scope on the device wire.
  return {profileId:owner,scopeTag:deviceScope,row}
 }
 const deviceRow=(owner,slot)=>deviceView(owner,slot)?.row??emptySlot(slot)
 const deviceViews=()=>members(profiles).filter(p=>p.id!==profileId&&p.status==='active').map(p=>deviceView(p.id)).filter(Boolean)
 return Object.freeze({read,readAll,deviceRow,deviceViews})
}
module.exports={createQuotaPeerStore29,createQuotaPeerPublisher29,createQuotaPeerReceiver29,DESCRIPTOR,SNAPSHOT,FRESH}
