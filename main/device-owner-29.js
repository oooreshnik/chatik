'use strict'
// Main-only owner lifecycle for the optional Chatik device. All side effects
// are through the release-pinned native adapter. No renderer path/executable
// selectors, no discovery of other bridges, no automatic start or pairing.
const {randomUUID,createHash}=require('node:crypto')
const {createDevicePipe29}=require('./device-pipe-controller-29')
const ID=/^[A-Za-z0-9._:-]{1,256}$/, HEX=/^[a-f0-9]{64}$/
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k))
const keys=['profileId','routeEpoch','ownerEpoch']
const ownerOk=o=>exact(o,keys)&&keys.every(k=>typeof o[k]==='string'&&ID.test(o[k]))
const eq=(a,b)=>ownerOk(a)&&ownerOk(b)&&keys.every(k=>a[k]===b[k])
const digest=o=>createHash('sha256').update('chatik-device-owner-v1\0'+JSON.stringify([o.profileId,o.ownerEpoch])).digest('hex')
const ipv4=s=>typeof s==='string'&&/^(?:\d{1,3}\.){3}\d{1,3}$/.test(s)&&(()=>{const n=s.split('.').map(Number);return n.every((v,i)=>v>=0&&v<=255&&String(v)===s.split('.')[i])&&(n[0]===10||n[0]===172&&n[1]>=16&&n[1]<=31||n[0]===192&&n[1]===168)})()
const SAFE_PAIRING=new Set(['unpaired','pending','configured','paired'])
function createDeviceOwner29({adapter,owner,authorized,confirm,settings,saveSettings,captureVoiceScope,voiceAuthorized,onPCM,onStatus=()=>{},now=Date.now}={}){
 if(![owner,authorized,confirm,settings,saveSettings,captureVoiceScope,voiceAuthorized,onPCM,onStatus,now].every(x=>typeof x==='function'))throw Error('Missing device owner authority')
 let binding=null,live=null,busy=false,module='unknown',pairing='unpaired',stage='idle',lastChecked=0
 function current(){try{const o=owner();return ownerOk(o)&&authorized(o)===true?Object.freeze({...o}):null}catch{return null}}
 function same(o){return eq(current(),o)}
 function consent(o){try{const v=settings(o)||{};return {localQuotaEnabled:v.localQuotaEnabled===true,notifyQuotaRestored:v.localQuotaEnabled===true&&v.notifyQuotaRestored===true,shareTasksEnabled:v.shareTasksEnabled===true}}catch{return {localQuotaEnabled:false,notifyQuotaRestored:false,shareTasksEnabled:false}}}
 function close(reason='stopped'){const old=live;live=null;binding=null;try{adapter?.cancelPending?.()}catch{};if(old){old.pipe?.stop(reason);try{old.child?.stop()}catch{};try{onStatus({kind:'owner-disconnected'},old.scope)}catch{}}stage='idle'}
 function checkOwner(){const o=current();if(binding&&!eq(binding,o)){close('owner-changed');module='unknown';pairing='unpaired';lastChecked=0}
  if(!o){module='unknown';pairing='unpaired';lastChecked=0}return o}
 function adapterReady(){return adapter?.available===true&&typeof adapter.inspect==='function'&&typeof adapter.install==='function'&&typeof adapter.provision==='function'&&typeof adapter.configure==='function'&&typeof adapter.verify==='function'&&typeof adapter.openRun==='function'}
 function status(){
  const o=checkOwner();if(!o)return {available:false,stage:'unavailable',reason:'owner-required',module:'unknown',pairing:'unpaired'}
  const c=consent(o),p=live?.pipe?.snapshot(),fresh=(now()-lastChecked)<=120000&&lastChecked>0,installed=module==='installed'
  const valid=!!(p?.state==='listening'&&installed&&pairing==='paired'),connected=valid&&!!(p.control||p.voice)
  if(connected&&live)live.lastAuthAt=now()
  const inHandoff=valid&&live?.lastAuthAt>0&&now()>=live.lastAuthAt&&now()-live.lastAuthAt<=4000
  return {available:adapterReady(),stage:busy?stage:connected?'connected':live?'connecting':stage,module:fresh||live?module:'unknown',pairing,profileId:o.profileId,observedAt:connected?now():fresh?lastChecked:null,connected,voiceReady:connected||!!inHandoff,voiceChannel:valid&&p.voice===true,controlReady:!!(p?.control&&installed&&pairing==='paired'),model:connected?'m5stickc-plus2':null,...c,canInstall:adapterReady()&&!busy&&!live&&module!=='installed',canPair:adapterReady()&&!busy&&!live&&installed&&pairing!=='paired',canConnect:adapterReady()&&!busy&&!live&&installed&&pairing==='paired',canDisconnect:!!live}
 }
 async function refresh(o){
  if(!adapterReady()){module='unknown';pairing='unpaired';return false}
  const i=await adapter.inspect({owner:o,scopeBinding:digest(o),current:()=>same(o)});if(!same(o))throw Error('Device owner changed')
  if(!i||!['installed','not-installed','unknown'].includes(i.module)||!SAFE_PAIRING.has(i.pairing)){module='unknown';pairing='unpaired';return false}
  module=i.module;pairing=module==='installed'?i.pairing:'unpaired';lastChecked=now();return true
 }
 async function action(kind,payload={}){
  const o=checkOwner();if(!o||busy)throw Error('Device owner unavailable')
  if(kind==='disconnect'){if(!exact(payload,[]))throw Error('Invalid request');close();return status()}
  if(kind==='status'){if(!exact(payload,[]))throw Error('Invalid request');if(!live){busy=true;try{binding=o;await refresh(o)}finally{busy=false}}return status()}
  if(!adapterReady())throw Error('Verified optional DEV module unavailable')
  if(!['install','pair','connect','consent'].includes(kind))throw Error('Invalid device action')
  if(kind==='consent'){
   if(!exact(payload,['localQuotaEnabled','notifyQuotaRestored','shareTasksEnabled'])||typeof payload.shareTasksEnabled!=='boolean'||typeof payload.localQuotaEnabled!=='boolean'||typeof payload.notifyQuotaRestored!=='boolean'||!payload.localQuotaEnabled&&payload.notifyQuotaRestored)throw Error('Invalid quota consent')
   const prior=consent(o),increase=payload.localQuotaEnabled&&!prior.localQuotaEnabled||payload.notifyQuotaRestored&&!prior.notifyQuotaRestored||payload.shareTasksEnabled&&!prior.shareTasksEnabled
   if(increase&&(await confirm('quota-consent',o,payload)!==true||!same(o)))return status()
   if(!same(o))throw Error('Device owner changed')
   saveSettings(o,payload);syncNoticeConsent();onStatus({kind:'consent-changed'},o);return status()
  }
  if(live)throw Error('Disconnect device before changing setup')
  busy=true;binding=o;stage=kind;const finish=()=>{busy=false;stage='idle';return status()}
  try{
   if(kind==='install'){
    if(!exact(payload,[]))throw Error('Invalid install request')
    if(await confirm('install',o)!==true||!same(o))return finish()
    // Adapter selects archive via main-native picker, pinned release only.
    await adapter.install({owner:o,scopeBinding:digest(o),current:()=>same(o)})
    await refresh(o);return finish()
   }
   if(kind==='pair'){
    if(!exact(payload,['host','ssid','password','port'])||!['host','ssid','password','port'].every(k=>typeof payload[k]==='string')||pairing!=='configured'&&(!ipv4(payload.host)||Buffer.byteLength(payload.ssid)>32||!payload.ssid||Buffer.byteLength(payload.password)>63||!/^COM[1-9][0-9]{0,2}$/.test(payload.port)))throw Error('Invalid pairing fields')
    if(module!=='installed'||pairing==='paired')throw Error('Install module and disconnect existing pairing first')
    if(await confirm('pair',o,{host:payload.host,port:payload.port,phase:pairing==='configured'?'verify':'usb'})!==true||!same(o))return finish()
    const base={owner:o,scopeBinding:digest(o),current:()=>same(o)}
    if(pairing==='unpaired'){const r=await adapter.provision({...base,host:payload.host,voicePort:18655});if(!same(o)||r?.pairing!=='pending')throw Error('Provisioning not confirmed');pairing='pending'}
    if(pairing==='pending'){const r=await adapter.configure({...base,port:payload.port,ssid:payload.ssid,password:payload.password});if(!same(o)||r?.pairing!=='configured')throw Error('Physical USB pairing not confirmed');pairing='configured'}
    const r=await adapter.verify(base);if(!same(o)||r?.pairing!=='paired')throw Error('Authenticated pairing not confirmed')
    pairing='paired';lastChecked=now();return finish()
   }
   if(!exact(payload,[]))throw Error('Invalid connect request')
   if(module!=='installed'||pairing!=='paired')throw Error('Verified module and pairing required')
   if(await confirm('connect',o)!==true||!same(o))return finish()
   const scoped=Object.freeze({profileId:o.profileId,projectId:'dashboard',chatId:'dashboard',deviceSession:randomUUID(),consumerSession:'dashboard',routeEpoch:o.routeEpoch})
   const child=await adapter.openRun({owner:o,scopeBinding:digest(o),current:()=>same(o)})
   if(!same(o)||!child||![child.writeLine,child.onData,child.onExit,child.stop].every(f=>typeof f==='function')){try{child?.stop()}catch{};throw Error('Invalid verified module process')}
   const token={child,scope:scoped,pipe:null,lastAuthAt:0,auth:{voice:false,control:false}};live=token
   token.pipe=createDevicePipe29({scope:scoped,currentScope:()=>live===token&&same(o)?scoped:null,authorized:()=>live===token&&same(o),writeLine:l=>child.writeLine(l),captureVoiceScope:()=>captureVoiceScope(scoped,o),voiceAuthorized:v=>live===token&&same(o)&&voiceAuthorized(v,scoped,o),onPCM:(pcm,_scope,v)=>onPCM(pcm,scoped,v,o),onStatus:e=>{if(e.kind==='channel'&&Object.hasOwn(token.auth,e.role)){const connected=e.state==='connected';if(connected||token.auth[e.role])token.lastAuthAt=now();token.auth[e.role]=connected;}if(e.kind==='listening')syncNoticeConsent();onStatus(e,scoped)},onClosed:reason=>{if(live===token)close(reason)}})
   child.onData(chunk=>{if(live===token)token.pipe.read(chunk)})
   child.onExit(()=>{if(live===token)close('child-exited')})
   lastChecked=now();return finish()
  }finally{busy=false;stage='idle'}
 }
 function syncNoticeConsent(){const o=checkOwner(),p=live?.pipe;if(!o||!p||p.snapshot().state!=='listening')return false;return p.send({kind:'notice-consent',tasks:false,quota:consent(o).notifyQuotaRestored})}
 function notice(record){const b=quotaBinding();if(!b?.notifyQuotaRestored||record?.notice_type!=='quota-restored')return false;return b.pipe.send(record)}
 function quotaBinding(){const o=checkOwner();if(!o||!live)return null;return {pipe:live.pipe,scope:live.scope,authorized:true,...consent(o)}}
 return Object.freeze({action,status,quotaBinding,notice,syncNoticeConsent,close})
}
module.exports={createDeviceOwner29}
