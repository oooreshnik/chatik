'use strict'
// Owner-local consent/key persistence. Default off; no key generation,
// transport creation or write on a settings/overview read. Only an explicit
// trusted main confirmation may start sharing, and only for a fresh verified
// private provider digest. Public settings contain no signing keys or digest.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {createQuotaPeerStore29,createQuotaPeerPublisher29,createQuotaPeerReceiver29,FRESH}=require('./quota-peer-share-29')
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const profile=v=>v==='primary'||typeof v==='string'&&UUID.test(v)
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
const object=v=>!!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype
const exact=(v,ks)=>object(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k))
const check=x=>{if(!x)throw Error('Quota sharing settings unavailable')}
const auth=f=>{try{return f()===true}catch{return false}}
const MAX=16384
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex')
const equalPath=(a,b)=>process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b)
const roster=fn=>{try{const r=fn();return Array.isArray(r)&&r.length<=5&&r.every(x=>profile(x?.id))&&new Set(r.map(x=>x.id)).size===r.length?r:[]}catch{return []}}
const listOK=(a,id)=>Array.isArray(a)&&a.length<=4&&a.every(x=>profile(x)&&x!==id)&&new Set(a).size===a.length
const empty=()=>({available:false,enabled:false,receiveEnabled:false,recipients:[],deviceRecipients:[],revision:0,canShare:false,accountChanged:false})
const fields=['version','profileId','scopeTag','revision','enabled','receiveEnabled','recipients','deviceRecipients','ownerIdentity','privateKey']
function createQuotaPeerSettings29({home,profileId,safe,profiles,authorized,scope,identity}={}){
 check(path.isAbsolute(home)&&profile(profileId)&&typeof profiles==='function'&&typeof authorized==='function'&&typeof scope==='function'&&typeof identity==='function')
 const base=path.resolve(home),file=path.join(base,'quota-peer-settings-29.bin')
 const own=()=>{try{const s=scope();return auth(authorized)&&hex(s)&&roster(profiles).some(p=>p.id===profileId&&p.status==='active'&&p.running===true)?hash(['chatik-quota-settings-29',profileId,s]):null}catch{return null}}
 const account=()=>{try{const v=identity();return hex(v)?v:null}catch{return null}}
 function safeReady(){check(safe?.isEncryptionAvailable?.()===true&&safe.getSelectedStorageBackend?.()!=='basic_text'&&typeof safe.encryptString==='function'&&typeof safe.decryptString==='function')}
 function directory(){const s=fs.lstatSync(base);check(s.isDirectory()&&!s.isSymbolicLink()&&equalPath(fs.realpathSync.native(base),base))}
 function regular(){const s=fs.lstatSync(file);check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size>0&&s.size<=MAX&&equalPath(fs.realpathSync.native(file),file));return s}
 function privateKey(value){
  if(value===null)return null
  check(typeof value==='string'&&value.length<=512&&/^[A-Za-z0-9+/=]+$/.test(value))
  const k=crypto.createPrivateKey({key:Buffer.from(value,'base64'),format:'der',type:'pkcs8'});check(k.asymmetricKeyType==='ed25519'&&k.export({format:'der',type:'pkcs8'}).toString('base64')===value);return k
 }
 function valid(v){
  return exact(v,fields)&&v.version===1&&v.profileId===profileId&&hex(v.scopeTag)&&Number.isSafeInteger(v.revision)&&v.revision>0&&typeof v.enabled==='boolean'&&typeof v.receiveEnabled==='boolean'&&listOK(v.recipients,profileId)&&listOK(v.deviceRecipients,profileId)&&v.deviceRecipients.every(x=>v.recipients.includes(x))&&
   (v.enabled?hex(v.ownerIdentity)&&v.privateKey!==null&&v.recipients.length>0:v.ownerIdentity===null&&v.recipients.length===0)
 }
 function load(){
  safeReady();directory()
  let before,fd,bytes
  try{before=regular()}catch(e){if(e.code==='ENOENT')return null;throw e}
  try{
   fd=fs.openSync(file,'r');const stat=fs.fstatSync(fd)
   check(stat.isFile()&&stat.nlink===1&&stat.dev===before.dev&&stat.ino===before.ino&&stat.size===before.size&&stat.size<=MAX)
   bytes=Buffer.alloc(stat.size);let at=0
   while(at<bytes.length){const n=fs.readSync(fd,bytes,at,bytes.length-at,at);check(n>0);at+=n}
   const after=fs.fstatSync(fd);check(after.size===stat.size&&after.mtimeMs===stat.mtimeMs&&after.ino===stat.ino&&after.nlink===1)
  }finally{if(fd!==undefined)fs.closeSync(fd)}
  const text=safe.decryptString(bytes);check(typeof text==='string'&&Buffer.byteLength(text,'utf8')<=MAX)
  const v=JSON.parse(text);check(valid(v));privateKey(v.privateKey);return v
 }
 function save(v){
  safeReady();directory();check(valid(v));const bytes=safe.encryptString(JSON.stringify(v));check(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=MAX)
  try{regular()}catch(e){if(e.code!=='ENOENT')throw e}
  const tmp=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,bytes,{flag:'wx',mode:0o600})
  try{fs.renameSync(tmp,file)}finally{try{fs.unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}
 }
 function current(){
  const stamp=own();if(!stamp)return null
  const persisted=load(),same=persisted?.scopeTag===stamp,data=same?persisted:null,id=account()
  const accountChanged=!!(data?.enabled&&id&&data.ownerIdentity!==id)
  const config={available:true,enabled:!!data?.enabled&&!accountChanged,receiveEnabled:data?.receiveEnabled===true,recipients:data?.enabled&&!accountChanged?[...data.recipients]:[],deviceRecipients:data?.enabled&&!accountChanged?[...data.deviceRecipients]:[],revision:persisted?.revision??0,canShare:!!id,accountChanged}
  return {stamp,persisted,data,id,config}
 }
 function config(){try{return current()?.config??empty()}catch{return empty()}}
 function configure(input,{confirmed=false}={}){
  const c=current();check(c&&exact(input,['enabled','receiveEnabled','recipients','deviceRecipients','expectedRevision'])&&typeof input.enabled==='boolean'&&typeof input.receiveEnabled==='boolean'&&Number.isSafeInteger(input.expectedRevision)&&input.expectedRevision===c.config.revision&&listOK(input.recipients,profileId)&&listOK(input.deviceRecipients,profileId)&&input.deviceRecipients.every(x=>input.recipients.includes(x))&&
   (input.enabled?!!c.id&&input.recipients.length>0:input.recipients.length===0)&&(!(input.enabled||input.receiveEnabled)||confirmed===true))
  const available=new Set(roster(profiles).filter(p=>p.status==='active'&&p.id!==profileId).map(p=>p.id));check(input.recipients.every(x=>available.has(x)))
  let key=c.persisted?.privateKey??null
  if(input.enabled&&!key)key=crypto.generateKeyPairSync('ed25519').privateKey.export({format:'der',type:'pkcs8'}).toString('base64')
  const next={version:1,profileId,scopeTag:c.stamp,revision:c.config.revision+1,enabled:input.enabled,receiveEnabled:input.receiveEnabled,recipients:[...input.recipients],deviceRecipients:[...input.deviceRecipients],ownerIdentity:input.enabled?c.id:null,privateKey:key}
  check(own()===c.stamp&&(!input.enabled||account()===c.id));save(next);return config()
 }
 // Explicit local account switch/logout, or newly proven different account.
 // No confirmation needed for revocation. Keep only the receive preference.
 function revokeShare(){
  try{const c=current();if(!c?.data?.enabled)return false
   save({...c.data,revision:c.data.revision+1,enabled:false,recipients:[],deviceRecipients:[],ownerIdentity:null});return true
  }catch{return false}
 }
 function material(){
  // Main-only; never pass this or its consent digest through IPC.
  try{const c=current();if(!c?.data||c.config.accountChanged||!c.data.privateKey)return null
   const d=c.data
   return {scopeTag:c.stamp,key:privateKey(d.privateKey),identity:d.ownerIdentity,consent:{enabled:d.enabled,revision:d.revision,recipients:[...d.recipients],deviceRecipients:[...d.deviceRecipients]}}
  }catch{return null}
 }
 return Object.freeze({config,configure,revokeShare,material})
}
// Existing main timer/explicit setting owns tick; nothing starts from an
// overview read. Inject the existing shared transport factory (lazy).
function createQuotaPeerService29({base,home,profileId,safe,profiles,authorized,scope,localProof,transportFactory,store,now=Date.now}={}){
 check(typeof localProof==='function'&&typeof transportFactory==='function')
 const fixedStore=store??createQuotaPeerStore29({base,profileId})
 const proof=()=>{try{const p=localProof(),v=p?.view;return hex(p?.identity)&&v?.profileId===profileId&&['available','blocked'].includes(v.state)&&Number.isSafeInteger(v.checkedAt)&&v.checkedAt<=now()&&now()-v.checkedAt<=FRESH?p:null}catch{return null}}
 const settings=createQuotaPeerSettings29({home,profileId,safe,profiles,authorized,scope,identity:()=>proof()?.identity})
 let transport=null,publisher=null,receiver=null,publisherScope=null,lastTick=null,revocationPending=false,shareInhibited=false
 const erase=()=>{let ok=true;try{if(fixedStore.remove('consent')===false)ok=false}catch{ok=false}try{if(fixedStore.remove('snapshot')===false)ok=false}catch{ok=false}revocationPending=!ok;return ok}
 function disconnect(){try{publisher?.close()}catch{}publisher=null;receiver=null;publisherScope=null;transport=null;lastTick=null;erase()}
 function config(){
  const c=settings.config()
  return {...c,revocationPending:revocationPending||shareInhibited,transportReady:!!(c.available&&transport),profiles:roster(profiles).filter(p=>p.id!==profileId&&p.status==='active').map(p=>({id:p.id,name:typeof p.name==='string'?p.name.replace(/[\x00-\x1f\x7f]/g,'').slice(0,60):'',running:p.running===true}))}
 }
 function tick(force=false){
  try{
   let c=settings.config()
   if(shareInhibited){disconnect();return false}
   if(!c.available){disconnect();return false}
   if(c.accountChanged){if(!settings.revokeShare()){shareInhibited=true;disconnect();return false}c=settings.config();if(c.accountChanged){shareInhibited=true;disconnect();return false}force=true}
   const material=settings.material()
   if(publisher&&publisherScope!==material?.scopeTag){publisher.close();publisher=null;publisherScope=null;force=true}
   if(!c.enabled&&!c.receiveEnabled&&!publisher){disconnect();return false}
   const t=now();if(!force&&lastTick!==null&&t>=lastTick&&t-lastTick<30000)return true
   lastTick=t
   if((c.enabled||c.receiveEnabled)&&!transport)transport=transportFactory()
   if(c.receiveEnabled&&transport&&!receiver)receiver=createQuotaPeerReceiver29({profileId,transportSafe:transport,store:fixedStore,profiles,authorized:()=>settings.config().available&&settings.config().receiveEnabled,now})
   if(!c.receiveEnabled)receiver=null
   if(c.enabled&&material&&transport&&!publisher){
    publisherScope=material.scopeTag
    publisher=createQuotaPeerPublisher29({profileId,epoch:crypto.randomUUID(),key:material.key,transportSafe:transport,store:fixedStore,profiles,authorized:()=>settings.material()?.scopeTag===publisherScope&&auth(authorized),consent:()=>settings.material()?.consent,now})
   }
   if(publisher){
    const p=proof()
    // A previous opt-in never vouches for another account, nor for a stale
    // unverified read. New identity is revoked above before any publication.
    const currentView=c.enabled&&p?.identity===material?.identity?p.view:null
    if(!publisher.publish(currentView)){if(!c.enabled)erase();return false}if(!c.enabled)revocationPending=false
   }else if(!c.enabled)erase()
   return true
  }catch{disconnect();return false}
 }
 function configure(input,options){settings.configure(input,options);shareInhibited=false;tick(true);return config()}
 function revokeShare(){const c=settings.config();if((c.enabled||c.accountChanged)&&!settings.revokeShare()){shareInhibited=true;disconnect();return config()}tick(true);return config()}
 function readAll(){const c=settings.config();return c.available&&c.receiveEnabled&&receiver?receiver.readAll():[]}
 function deviceRow(owner,slot){
  check(Number.isInteger(slot)&&slot>=0&&slot<5)
  const c=settings.config();return c.available&&c.receiveEnabled&&receiver?receiver.deviceRow(owner,slot):{slot,observed_at:0,status:'U',five_remaining:null,five_reset:null,week_remaining:null,week_reset:null}
 }
 const deviceViews=()=>{const c=settings.config();return c.available&&c.receiveEnabled&&receiver?receiver.deviceViews():[]}
 return Object.freeze({config,configure,tick,revokeShare,readAll,deviceRow,deviceViews,disconnect})
}
module.exports={createQuotaPeerSettings29,createQuotaPeerService29}
