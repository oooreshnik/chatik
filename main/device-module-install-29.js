// Main-only candidate staging protocol. No real filesystem/network/process API.
// A future reviewed native Windows adapter must implement the no-reparse,
// owner-only-ACL, handle-verification and durable transaction contract below.
// A downloaded candidate receipt/pin is NOT an app-trusted release: no default
// pin, no default adapter, no IPC route, no automatic approval or activation.
'use strict';
const {createHash,randomUUID}=require('node:crypto');
const {planManagedDeviceModule,verifyManagedDeviceModuleBundle}=require('./device-module-29');
const MODULE='chatik-bridge',MANIFEST='manifest.json',EXE='ChatikBridge.exe';
const MAX_PACKAGE=128*1024*1024,MAX_MANIFEST=64*1024,MAX_EXE=64*1024*1024;
const MAX_CONSENT_AGE=5*60*1000,ID=/^[A-Za-z0-9_-]{1,128}$/;
const sha=b=>createHash('sha256').update(b).digest('hex');
const strId=v=>typeof v==='string'&&ID.test(v);
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const bounded=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function crc32(buf){let c=0xffffffff;for(const byte of buf)c=crcTable[(c^byte)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function invalid(){throw Error('invalid package');}
function isX64PE(b){
 if(b.length<64||b.toString('ascii',0,2)!=='MZ')return false;
 const at=b.readUInt32LE(0x3c);if(at<64||at>b.length-26||b.readUInt32LE(at)!==0x4550)return false;
 const flags=b.readUInt16LE(at+22);
 return b.readUInt16LE(at+4)===0x8664&&b.readUInt16LE(at+24)===0x20b&&(flags&2)!==0&&(flags&0x2000)===0;
}
// Deliberately only the current offline producer's flat uncompressed ZIP32:
// exactly manifest.json then ChatikBridge.exe; no directory, compression, link,
// extra field, alternate local name, ambiguous offsets, extra bytes or archive
// comments. We do not delegate untrusted path extraction to a generic unzipper.
function parseExactZip(b){
 if(!Buffer.isBuffer(b)||!bounded(b.length,22,MAX_PACKAGE))invalid();
 const end=b.length-22;
 if(b.readUInt32LE(end)!==0x06054b50||b.readUInt16LE(end+4)!==0||b.readUInt16LE(end+6)!==0||b.readUInt16LE(end+8)!==2||b.readUInt16LE(end+10)!==2||b.readUInt16LE(end+20)!==0)invalid();
 const cdSize=b.readUInt32LE(end+12),cdOffset=b.readUInt32LE(end+16);
 if(cdOffset<1||cdOffset+cdSize!==end)invalid();
 let cd=cdOffset,local=0;const out={};
 for(const [name,max] of [[MANIFEST,MAX_MANIFEST],[EXE,MAX_EXE]]){
  const nameBytes=Buffer.from(name,'ascii');
  if(cd+46+nameBytes.length>end||b.readUInt32LE(cd)!==0x02014b50||b.readUInt16LE(cd+4)!==20||b.readUInt16LE(cd+6)!==20||b.readUInt16LE(cd+8)!==0||b.readUInt16LE(cd+10)!==0||b.readUInt16LE(cd+12)!==0||b.readUInt16LE(cd+14)!==33)invalid();
  const crc=b.readUInt32LE(cd+16),compressed=b.readUInt32LE(cd+20),n=b.readUInt32LE(cd+24);
  if(!bounded(n,1,max)||n!==compressed||b.readUInt16LE(cd+28)!==nameBytes.length||b.readUInt16LE(cd+30)!==0||b.readUInt16LE(cd+32)!==0||b.readUInt16LE(cd+34)!==0||b.readUInt16LE(cd+36)!==0||b.readUInt32LE(cd+38)!==0x20||b.readUInt32LE(cd+42)!==local||!b.subarray(cd+46,cd+46+nameBytes.length).equals(nameBytes))invalid();
  const dataAt=local+30+nameBytes.length,dataEnd=dataAt+n;
  if(dataEnd>cdOffset||b.readUInt32LE(local)!==0x04034b50||b.readUInt16LE(local+4)!==20||b.readUInt16LE(local+6)!==0||b.readUInt16LE(local+8)!==0||b.readUInt16LE(local+10)!==0||b.readUInt16LE(local+12)!==33||b.readUInt32LE(local+14)!==crc||b.readUInt32LE(local+18)!==n||b.readUInt32LE(local+22)!==n||b.readUInt16LE(local+26)!==nameBytes.length||b.readUInt16LE(local+28)!==0||!b.subarray(local+30,dataAt).equals(nameBytes))invalid();
  const data=b.subarray(dataAt,dataEnd);if(crc32(data)!==crc)invalid();out[name]=data;
  local=dataEnd;cd+=46+nameBytes.length;
 }
 if(cd!==end||local!==cdOffset)invalid();
 return out;
}
function prepare({request,archive,localAppDataRoot,trustedRelease}){
 const plan=planManagedDeviceModule({request,localAppDataRoot,release:trustedRelease});
 if(!plan.ok)return {ok:false,reason:plan.reason};
 if(!Buffer.isBuffer(archive)||archive.length!==plan.archiveBytes||archive.length>MAX_PACKAGE)return {ok:false,reason:'archive-pin-mismatch'};
 // Copy once before validating and never send the caller's mutable Buffer to a
 // write adapter. The snapshot is bounded; hash before interpreting its ZIP bytes.
 const bytes=Buffer.from(archive);if(sha(bytes)!==plan.archiveSha256)return {ok:false,reason:'archive-pin-mismatch'};
 try{
  const zip=parseExactZip(bytes),manifestBytes=zip[MANIFEST],executableBytes=zip[EXE];
  const verified=verifyManagedDeviceModuleBundle({request,release:trustedRelease,archive:bytes,manifestBytes});if(!verified.ok)invalid();
  const manifest=JSON.parse(manifestBytes.toString('utf8')),claimed=manifest.files[0];
  if(manifest.files.length!==1||claimed.name!==EXE||claimed.bytes!==executableBytes.length||claimed.sha256!==sha(executableBytes)||!isX64PE(executableBytes))invalid();
  return {ok:true,plan,manifestBytes,executableBytes,executableSha256:claimed.sha256,targetFingerprint:sha(Buffer.from(plan.target,'utf8'))};
 }catch{return {ok:false,reason:'invalid-pinned-package'};}
}
// Read-only validation of the *supplied* in-memory candidate and trusted app pin.
// Outputs only bounded facts, not file bytes, path, consent or any install status.
function verifyExactManagedArchive(input={}){
 const p=prepare(input);return p.ok?{ok:true,moduleId:MODULE,version:p.plan.version,archiveSha256:p.plan.archiveSha256,executableSha256:p.executableSha256}:p;
}
const result=(status,reason,version)=>({status,reason,moduleId:MODULE,...(version?{version}:{}),activation:'not-attempted'});
const denied=(reason,version)=>result('blocked',reason,version);
const unknown=(reason,version)=>result('unknown',reason,version);
const rollbackResult=(status,version)=>result(status,status==='rolled-back'?'staging-removed':'rollback-unconfirmed',version);
const safeRefusals=new Set(['already-present','consent-consumed','unsafe-root','foreign-acl','reparse','busy','unavailable']);
const methods=['begin','stageFile','seal','promote','rollback','close'];
// Native adapter is a trusted MAIN dependency, NOT a renderer/caller injection.
// No generic fs implementation or fake boolean fallback is shipped. Native begin
// must check owner-only ACL including inherited/foreign principals, hardlink and
// all reparse point types using handles relative to a certified canonical local
// AppData root. Reject symlinks/junctions/foreign ownership, ambiguous paths,
// cross-volume staging, any existing target, or Dot/legacy namespace. Atomically
// claim single-use consent+scope in a durable journal before creating privately
// owned unique stage; never discover or mutate other modules. Native methods must
// accept ONLY the opaque transaction handle issued by begin, not user paths.
// stageFile exclusive creates bounded bytes and fsyncs regular files; seal checks
// exact two entries, same identities and ACL, fsyncs files/directory, journals
// staged digest. promote must also revalidate the latest exact consent, its
// expiry/revocation and durable single-use claim atomically with the commit
// attempt; rename on same volume with destination MUST-NOT-EXIST and durable
// intent before rename, then durable commit receipt.
// No active pointer/service/IPC/credentials/cert/port permission or executable
// launch belongs to this API. Rollback may remove ONLY the exact still-owned
// staging directory identified by opaque handle and persist abort; NEVER target.
// On crash/ambiguous promote keep journal & both possibilities for explicit
// read-only reconciliation; never retry the consent or automatically delete.
function createManagedDeviceProvisioner({trustedRelease=null,adapter,authorizeOwner,now=Date.now,operationId=()=>randomUUID()}={}){
 // A copy of the app release is captured once; no pin is accepted from stage().
 const release=trustedRelease&&Object.freeze({...trustedRelease});
 function stage({request,archive,localAppDataRoot,profileId,consentId}={}){
  if(!strId(profileId)||!strId(consentId))return denied('invalid-consent-scope');
  const p=prepare({request,archive,localAppDataRoot,trustedRelease:release});
  if(!p.ok)return denied(p.reason);
  const version=p.plan.version;
  if(!adapter||methods.some(k=>typeof adapter[k]!=='function')||typeof authorizeOwner!=='function')return denied('no-reviewed-native-adapter',version);
  const scope=Object.freeze({action:'stage-managed-module',profileId,moduleId:MODULE,version,platform:p.plan.platform,protocol:p.plan.protocol,archiveSha256:p.plan.archiveSha256,manifestSha256:p.plan.manifestSha256,targetFingerprint:p.targetFingerprint});
  const scopeDigest=sha(Buffer.from(JSON.stringify(scope),'utf8'));
  function approval(phase){
   const t=now();if(!bounded(t,1,Number.MAX_SAFE_INTEGER))return null;
   const grant=authorizeOwner(Object.freeze({phase,scope,scopeDigest,consentId,now:t}));
   if(!exact(grant,['approved','consentId','scopeDigest','expiresAt'])||grant.approved!==true||grant.consentId!==consentId||grant.scopeDigest!==scopeDigest||!bounded(grant.expiresAt,t+1,Math.min(Number.MAX_SAFE_INTEGER,t+MAX_CONSENT_AGE)))return null;
   return Object.freeze({...grant});
  }
  let grant,id;
  try{grant=approval('prepare');id=operationId();}catch{return denied('consent-unverified',version);}
  if(!grant||!strId(id))return denied('consent-unverified',version);
  // Refusal must certify no mutation and no claim. If begin throws, a durable
  // claim/stage may exist: don't assume absent, require reconciliation.
  let begun;
  const context=Object.freeze({scope,scopeDigest,consent:grant,operationId:id,target:p.plan.target});
  try{begun=adapter.begin(context);}catch{return unknown('begin-unconfirmed',version);}
  if(begun?.state==='refused'&&begun.noMutation===true&&safeRefusals.has(begun.reason))return denied(begun.reason,version);
  const handle=begun?.handle;
  if(begun?.state!=='claimed'||!handle||typeof handle!=='object'||begun.scopeDigest!==scopeDigest||begun.targetFingerprint!==p.targetFingerprint||begun.ownerOnly!==true||begun.noReparse!==true||begun.linkFree!==true||begun.sameVolume!==true||begun.targetAbsent!==true||begun.exclusive!==true||begun.journaled!==true){
   // An unverifiable handle is never used for write, close or rollback.
   return unknown('begin-attestation-unverified',version);
  }
  function rollback(){
   try{const r=adapter.rollback(handle);return rollbackResult(r?.state==='rolled-back'&&r.ownedStageOnly===true&&r.journaled===true?'rolled-back':'unknown',version);}
   catch{return rollbackResult('unknown',version);}
  }
  let latest;
  try{
   try{
    for(const [name,bytes,digest] of [[MANIFEST,p.manifestBytes,p.plan.manifestSha256],[EXE,p.executableBytes,p.executableSha256]]){
     const r=adapter.stageFile(handle,Object.freeze({name,bytes:Buffer.from(bytes),sha256:digest}));
     if(r?.state!=='written'||r.bytes!==bytes.length||r.sha256!==digest||r.exclusive!==true||r.flushed!==true)return rollback();
    }
    const sealed=adapter.seal(handle);
    if(sealed?.state!=='sealed'||sealed.manifestSha256!==p.plan.manifestSha256||sealed.executableSha256!==p.executableSha256||sealed.ownerOnly!==true||sealed.noReparse!==true||sealed.linkFree!==true||sealed.exactFiles!==true||sealed.flushed!==true||sealed.journaled!==true)return rollback();
    // Recheck the exact approval immediately before the only final rename. A
    // revoked/expired/replaced grant cannot publish candidate files to target.
    latest=approval('before-promote');if(!latest||latest.expiresAt!==grant.expiresAt)return rollback();
   }catch{return rollback();}
   // After invoking promote, only an explicit verified not-promoted response
   // permits rollback. A throw or incomplete receipt may have committed; never
   // delete anything in this ambiguous state.
   try{
    const r=adapter.promote(handle,Object.freeze({scopeDigest,consent:latest}));
    if(r?.state==='promoted'&&r.committed===true&&r.journaled===true&&r.consentRevalidated===true&&r.targetFingerprint===p.targetFingerprint&&r.noOverwrite===true&&r.flushed===true)return result('staged','pinned-package-committed-inactive',version);
    if(r?.state==='not-promoted'&&r.targetUnchanged===true&&r.ownedStageOnly===true&&r.journaled===true)return rollback();
    return unknown('promotion-unconfirmed',version);
   }catch{return unknown('promotion-unconfirmed',version);}
  }finally{try{adapter.close(handle);}catch{}}
 }
 return Object.freeze({stage});
}
module.exports={verifyExactManagedArchive,createManagedDeviceProvisioner};
