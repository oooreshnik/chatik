// Main-only DEV adapter. Construct only from immutable app-owned pins and a
// packaged helper path, never renderer-provided catalog/path/process selectors.
// Install is inactive; pairing and launch require separate owner confirmation.
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path').win32;
const {spawn}=require('node:child_process');
const {createHash,randomUUID}=require('node:crypto');
const {planManagedDeviceModule}=require('./device-module-29');
const {verifyExactManagedArchive}=require('./device-module-install-29');
const HEX=/^[a-f0-9]{64}$/,OWNER=/^[A-Za-z0-9._:-]{1,256}$/,OPAQUE=/^[A-Za-z0-9_-]{1,128}$/;
const MAX_ARCHIVE=128*1024*1024,MAX_EXE=64*1024*1024,MAX_HELPER=16*1024*1024;
const hash=b=>createHash('sha256').update(b).digest('hex');
const hex=s=>typeof s==='string'&&HEX.test(s),size=(n,max)=>Number.isSafeInteger(n)&&n>0&&n<=max;
const scopeOk=s=>hex(s),samePath=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
const safePath=p=>typeof p==='string'&&p.length<=400&&/^[A-Za-z]:\\/.test(p)&&path.normalize(p)===p&&!p.slice(2).includes(':')&&!p.includes('/')&&!p.includes('\0');
const inactive=(status,reason)=>({ok:false,status,reason,activation:'not-attempted'});
const alive=fn=>{try{return typeof fn==='function'&&fn()===true;}catch{return false;}};
function sameStat(a,b){return a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;}
// Caller-selected local ZIP or app-owned helper only, never raw renderer path.
// Reject symlinks/aliases/size before read and check handle identity after read.
// Same-account malicious process races are explicitly outside this DEV boundary;
// native helper independently validates embedded archive pins and the real stage.
async function readExactFile(file,n,max){
 if(!safePath(file)||!size(n,max))throw Error('Unsafe DEV input');
 const l=await fs.lstat(file);if(!l.isFile()||l.isSymbolicLink()||l.nlink!==1||l.size!==n||!samePath(await fs.realpath(file),file))throw Error('Unverified DEV input');
 const h=await fs.open(file,'r');try{const before=await h.stat();if(!before.isFile()||before.nlink!==1||!sameStat(l,before))throw Error('DEV input changed');const b=Buffer.alloc(n);let at=0;while(at<n){const {bytesRead}=await h.read(b,at,n-at,at);if(!bytesRead)throw Error('Truncated DEV input');at+=bytesRead;}const extra=Buffer.alloc(1);if((await h.read(extra,0,1,n)).bytesRead!==0||!sameStat(before,await h.stat()))throw Error('DEV input changed');return b;}finally{await h.close();}
}
function fixedEnvironment(){const env={};for(const k of ['SystemRoot','WINDIR','TEMP','TMP'])if(typeof process.env[k]==='string')env[k]=process.env[k];if(env.SystemRoot)env.PATH=path.join(env.SystemRoot,'System32');return env;}
function runNativeHelper({helperPath,mode,input,timeoutMs=120000}){
 if(!safePath(helperPath)||path.basename(helperPath)!=='ChatikDeviceStageNative.exe'||!['--install-dev','--verify-dev'].includes(mode)||!Buffer.isBuffer(input)||input.length>MAX_ARCHIVE+1024)return Promise.resolve({code:null,output:null});
 return new Promise(resolve=>{
  let done=false,child,timer,out=[],outBytes=0,errBytes=0;
  const finish=(code,output)=>{if(done)return;done=true;clearTimeout(timer);resolve({code,output});};
  const stop=()=>{try{child?.kill();}catch{};finish(null,null);};
  try{child=spawn(helperPath,[mode],{cwd:path.dirname(helperPath),env:fixedEnvironment(),stdio:['pipe','pipe','pipe'],shell:false,windowsHide:true});}catch{return finish(null,null);}
  timer=setTimeout(stop,timeoutMs);timer.unref?.();
  child.on('error',()=>finish(null,null));child.stdout.on('data',b=>{outBytes+=b.length;if(outBytes>4096)return stop();out.push(Buffer.from(b));});child.stderr.on('data',b=>{errBytes+=b.length;if(errBytes>4096)stop();});
  child.stdin.on('error',()=>{});child.on('close',code=>finish(code,Buffer.concat(out)));try{child.stdin.end(input);}catch{stop();}
 });
}
function parseReceipt(r,release){
 if(!r||!Buffer.isBuffer(r.output)||r.output.length>4096||![0,1,2].includes(r.code))return null;
 const line=r.output.toString('utf8');if(!line.endsWith('\n'))return null;const normalized=line.replace(/\r?\n$/,'');if(normalized.includes('\n')||normalized.includes('\r'))return null;
 try{const o=JSON.parse(normalized);if(JSON.stringify(o)!==normalized||!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).length!==10||o.version!==1||o.moduleId!=='chatik-bridge'||o.releaseVersion!==release.version||o.archiveSha256!==release.archiveSha256||typeof o.verified!=='boolean'||o.activation!=='not-attempted'||typeof o.scopeDigest!=='string'||typeof o.operationDigest!=='string'||!['staged','verified','not-installed','blocked','unknown'].includes(o.status)||!['pinned-package-committed-inactive','pinned-package-observed-inactive','active-package-absent','transaction-unconfirmed','no-overwrite-promotion-refused','consent-expired-before-promotion','package-unverified','invalid-or-unavailable-dev-request'].includes(o.reason))return null;return {...o,code:r.code};}catch{return null;}
}
function createNativeDeviceModuleAdapter29({localAppDataRoot,trustedRelease=null,executableSha256,executableBytes,helperPath,helperSha256,helperBytes,now=Date.now,id=randomUUID,readFile=readExactFile,runNative=runNativeHelper}={}){
 const release=trustedRelease&&Object.freeze({...trustedRelease}),request=release&&Object.freeze({moduleId:release.moduleId,version:release.version,platform:release.platform});
 const plan=planManagedDeviceModule({request,localAppDataRoot,release});
 const available=plan.ok===true&&hex(executableSha256)&&size(executableBytes,MAX_EXE)&&hex(helperSha256)&&size(helperBytes,MAX_HELPER)&&safePath(helperPath)&&path.basename(helperPath)==='ChatikDeviceStageNative.exe';
 async function invoke(mode,input,current){
  if(!available||!alive(current))return null;
  try{const b=await readFile(helperPath,helperBytes,MAX_HELPER);if(!Buffer.isBuffer(b)||b.length!==helperBytes||hash(b)!==helperSha256||!alive(current))return null;const r=await runNative({helperPath,mode,input});return alive(current)?parseReceipt(r,release):null;}catch{return null;}
 }
 async function verifyInstalled({scopeBinding,current=()=>true}={}){
  if(!available||!scopeOk(scopeBinding)||!alive(current))return inactive('unknown','module-unavailable');
  const r=await invoke('--verify-dev',Buffer.alloc(0),current);
  if(r?.code===0&&r.scopeDigest===''&&r.operationDigest===''){
   if(r.status==='not-installed'&&r.reason==='active-package-absent'&&!r.verified)return inactive('not-installed','active-package-absent');
   if(r.status==='verified'&&r.reason==='pinned-package-observed-inactive'&&r.verified)return {ok:true,status:'installed',path:path.join(plan.target,'ChatikBridge.exe'),sha256:executableSha256,bytes:executableBytes,activation:'not-attempted'};
  }
  return inactive('unknown','package-unverified');
 }
 async function inspectModule(args){return (await verifyInstalled(args)).status;}
 async function installFromPinnedArchive({archivePath,scopeBinding,profileId,ownerConfirmed,current}={}){
  if(!available||ownerConfirmed!==true||!scopeOk(scopeBinding)||typeof profileId!=='string'||!OWNER.test(profileId)||!alive(current)||!safePath(archivePath)||path.extname(archivePath).toLowerCase()!=='.zip')return inactive('blocked','owner-confirmation-or-pinned-module-required');
  const confirmed=now(),expires=confirmed+120000;if(!Number.isSafeInteger(confirmed)||confirmed<=0||!Number.isSafeInteger(expires))return inactive('blocked','invalid-confirmation-time');
  let archive,consentId,operationId;
  try{archive=await readFile(archivePath,release.archiveBytes,MAX_ARCHIVE);consentId=id();operationId=id();}catch{return inactive('blocked','candidate-unavailable');}
  if(!Buffer.isBuffer(archive)||typeof consentId!=='string'||!OPAQUE.test(consentId)||typeof operationId!=='string'||!OPAQUE.test(operationId)||consentId===operationId||!alive(current)||now()>=expires)return inactive('blocked','owner-confirmation-expired');
  archive=Buffer.from(archive);const verified=verifyExactManagedArchive({request,archive,localAppDataRoot,trustedRelease:release});if(!verified.ok||verified.executableSha256!==executableSha256)return inactive('blocked','candidate-pin-mismatch');
  const targetFingerprint=hash(Buffer.from(plan.target,'utf8')),scope=Object.freeze({action:'stage-managed-module',profileId,scopeBinding,moduleId:request.moduleId,version:request.version,platform:request.platform,protocol:release.protocol,archiveSha256:release.archiveSha256,manifestSha256:release.manifestSha256,targetFingerprint});
  const scopeDigest=hash(Buffer.from(JSON.stringify(scope),'utf8')),operationDigest=hash(Buffer.from('chatik-operation-v1|'+operationId,'ascii'));
  const header=Buffer.from(['CDI1',profileId,scopeBinding,consentId,operationId,scopeDigest,confirmed,expires,targetFingerprint,archive.length].join('|')+'\n','ascii');
  if(header.length>1024||!alive(current)||now()>=expires)return inactive('blocked','owner-confirmation-expired');
  const r=await invoke('--install-dev',Buffer.concat([header,archive]),current);
  if(!r||r.scopeDigest!==scopeDigest||r.operationDigest!==operationDigest)return inactive('unknown','transaction-unconfirmed');
  if(r.code===2&&r.status==='blocked'&&!r.verified)return inactive('blocked',r.reason);
  if(r.code!==0||r.status!=='staged'||r.reason!=='pinned-package-committed-inactive'||!r.verified)return inactive('unknown','transaction-unconfirmed');
  const proof=await verifyInstalled({scopeBinding,current});if(!proof.ok)return inactive('unknown','post-staging-verification-unconfirmed');
  return {ok:true,status:'staged',reason:'pinned-package-committed-inactive',activation:'not-attempted'};
 }
 return Object.freeze({available,verifyInstalled,inspectModule,installFromPinnedArchive});
}
module.exports={createNativeDeviceModuleAdapter29};
