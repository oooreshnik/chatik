// Main-only read-only candidate for the optional, separately packaged Chatik Bridge.
// This catalog must be populated by a trusted app release, never by renderer,
// downloaded manifest, device or user data. No release artifact exists yet.
// No process, network, extraction, writes, discovery, Dot integration or autostart.
// The production Windows no-follow handle adapter is intentionally not implemented.
'use strict';
const path = require('node:path').win32;
const {createHash} = require('node:crypto');
const MODULE_ID = 'chatik-bridge', NAMESPACE = 'ChatikDeviceBridge-V10';
const PROTOCOL = 'chatik-v10/1', PLATFORM = 'win32-x64', ENTRY = 'ChatikBridge.exe';
const TRUSTED_RELEASE = null;
const MANIFEST_FILE = 'manifest.json';
const MAX_MANIFEST = 64 * 1024, MAX_FILE = 64 * 1024 * 1024, MAX_PACKAGE = 128 * 1024 * 1024, MAX_FILES = 64;
const PROFILE = /^[A-Za-z0-9_-]{1,128}$/, VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[a-z][a-z0-9-]{0,19})?$/;
const DIGEST = /^[a-f0-9]{64}$/, DOS = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|conin\$|conout\$)(?:\.|$)/i;
// Exactly the current candidate's tested protocol surface; inbox is not yet a
// durable host capability. A future release schema/catalog review must explicitly
// change this allowlist; no arbitrary subset or claim based on hardware alone.
const CAPABILITIES = ['ptt-pcm','task-status','codex-quotas'];
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const exact = (o,keys) => !!o && (Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null) && Object.keys(o).length === keys.length && keys.every(k=>own(o,k));
const size = (n,max) => Number.isSafeInteger(n) && n > 0 && n <= max;
const digest = s => typeof s === 'string' && DIGEST.test(s);
const hash = b => createHash('sha256').update(b).digest('hex');
const safePart = s => typeof s === 'string' && s.length > 0 && s.length <= 255 && !/[<>:"/\\|?*\x00-\x1f]/.test(s) && !/[ .]$/.test(s) && !DOS.test(s) && s !== '.' && s !== '..';
const safeFile = s => safePart(s) && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(s) && s.toLowerCase() !== MANIFEST_FILE;
const samePath = (a,b) => typeof a === 'string' && a === b;
const sameList = (a,b) => Array.isArray(a) && a.length === b.length && a.every((v,i)=>v===b[i]);
// v1 is deliberately Windows-only, rooted in trusted main's actual local app-data
// base (not an arbitrary selected directory or renderer string). Restrict to the
// canonical per-user layout and reject UNC/extended/device/ADS/relative aliases.
function validBase(s){
 if(typeof s!=='string'||s.length>240||!(/^[A-Za-z]:\\/.test(s))||path.normalize(s)!==s)return false;
 const pieces=s.slice(3).split('\\');
 return pieces.length>=3&&pieces.every(safePart)&&pieces.slice(-2).join('\\').toLowerCase()==='appdata\\local'&&
  !pieces.some(x=>/^(?:dot(?:[ _-]?voice)?[ _-]?bridge|dot|m5mic|bridge|chatikdevicebridge-v10)$/i.test(x));
}
function validRelease(r){
 return exact(r,['moduleId','version','platform','protocol','archiveSha256','archiveBytes','manifestSha256'])&&r.moduleId===MODULE_ID&&typeof r.version==='string'&&VERSION.test(r.version)&&r.platform===PLATFORM&&r.protocol===PROTOCOL&&digest(r.archiveSha256)&&size(r.archiveBytes,MAX_PACKAGE)&&digest(r.manifestSha256);
}
function matches(request,release){
 return validRelease(release)&&exact(request,['moduleId','version','platform'])&&request.moduleId===MODULE_ID&&request.version===release.version&&request.platform===PLATFORM;
}
function deny(reason){return {ok:false,reason};}
// There is exactly one pinned active version in this slice. No scan or arbitrary
// release selectors. Plan is MAIN-ONLY; never send target or pin path to renderer.
function planManagedDeviceModule({request,localAppDataRoot,release=TRUSTED_RELEASE}={}){
 if(!validRelease(release))return deny('no-trusted-release');
 if(!matches(request,release))return deny('release-not-allowlisted');
 if(!validBase(localAppDataRoot))return deny('invalid-managed-root');
 const managedBase=path.join(localAppDataRoot,NAMESPACE,'packages',MODULE_ID),target=path.join(managedBase,release.version);
 if(target.length>400||path.dirname(target)!==managedBase)return deny('invalid-managed-root');
 return {ok:true,moduleId:MODULE_ID,version:release.version,platform:PLATFORM,protocol:PROTOCOL,target,archiveSha256:release.archiveSha256,archiveBytes:release.archiveBytes,manifestSha256:release.manifestSha256};
}
function validateManifest(b,release){
 if(!validRelease(release)||!Buffer.isBuffer(b)||!size(b.length,MAX_MANIFEST)||hash(b)!==release.manifestSha256)return null;
 // A trusted release emits compact UTF-8 JSON, exactly JSON.stringify(manifest).
 // Reject duplicate-key/alternate parser ambiguity rather than trust last-key wins.
 let m;try{m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));if(!Buffer.from(JSON.stringify(m),'utf8').equals(b))return null;}catch{return null;}
 if(!exact(m,['schema','moduleId','version','platform','protocol','entrypoint','models','files'])||m.schema!==1||m.moduleId!==MODULE_ID||m.version!==release.version||m.platform!==PLATFORM||m.protocol!==PROTOCOL||m.entrypoint!==ENTRY)return null;
 if(!Array.isArray(m.models)||m.models.length!==2)return null;
 const models=m.models;
 if(!models.every(x=>exact(x,['model','support','capabilities']))||models[0].model!=='m5stickc-plus2'||models[0].support!=='supported'||!sameList(models[0].capabilities,CAPABILITIES)||models[1].model!=='m5sticks3'||models[1].support!=='unverified'||!sameList(models[1].capabilities,[]))return null;
 if(!Array.isArray(m.files)||m.files.length<1||m.files.length>MAX_FILES)return null;
 const names=new Set();let total=0;
 for(const f of m.files){
  // Flat one-file package + optional pinned auxiliary files; no dirs, aliases,
  // traversal, ADS, symlink entries, duplicate case aliases or arbitrary entrypoint.
  if(!exact(f,['name','bytes','sha256'])||!safeFile(f.name)||!size(f.bytes,MAX_FILE)||!digest(f.sha256))return null;
  const name=f.name.toLowerCase();if(names.has(name))return null;names.add(name);total+=f.bytes;if(total>MAX_PACKAGE)return null;
 }
 if(!m.files.some(f=>f.name===ENTRY))return null;
 return m;
}
// Optional pure preflight for already supplied in-memory bytes. This does not
// download, unpack, trust archive paths, install or prove extracted content.
function verifyManagedDeviceModuleBundle({request,release=TRUSTED_RELEASE,archive,manifestBytes}={}){
 if(!matches(request,release))return deny('release-not-allowlisted');
 if(!Buffer.isBuffer(archive)||archive.length!==release.archiveBytes||hash(archive)!==release.archiveSha256)return deny('archive-digest-mismatch');
 if(!validateManifest(manifestBytes,release))return deny('manifest-invalid');
 return {ok:true,moduleId:MODULE_ID,version:release.version,protocol:PROTOCOL};
}
const invalid = () => { throw Error('unverified'); };
// Trusted fsAdapter contract (all synchronous, read-only):
// inspectPath(p) => {kind:'directory'|'file'|'missing'|'link'|'other',realPath,
//   identity,bytes?}. Must classify all reparse/junction/alias types as unsafe.
// readValidatedFile(p,{expectedIdentity,maxBytes}) => Buffer, opened by handle
//   with verified exact canonical parent chain/file identity, rejecting links,
//   hardlink aliases, reparse points, changes and bytes beyond bound *before* read.
// listValidatedDirectory(p,{expectedIdentity,maxEntries}) => names, same handle
//   and bounded complete list, without resolving/sampling child entries.
// No Node fs fallback: a path-based stat + readFile is not TOCTOU-safe on Windows.
// Future production adapter needs independently reviewed actual handle/ACL checks.
function checked(fs,p,kind){
 const s=fs.inspectPath(p);
 if(!s||s.kind!=='missing'&&s.kind!==kind)invalid();
 if(s.kind==='missing')return null;
 if(!samePath(s.realPath,p)||typeof s.identity!=='string'||s.identity.length===0||s.identity.length>256)invalid();
 if(kind==='file'&&(!Number.isSafeInteger(s.bytes)||s.bytes<1||s.bytes>MAX_FILE))invalid();
 return s;
}
function directoryChain(fs,base,target){
 const pieces=target.slice(3).split('\\'),root=target.slice(0,3),dirs=[root];let current=root;
 for(const piece of pieces){current=path.join(current,piece);dirs.push(current);}
 const results=[];
 for(const d of dirs){
  const s=checked(fs,d,'directory');
  if(!s){if(d.length<=base.length)invalid();return {missing:true,missingPath:d,results};}
  results.push({path:d,identity:s.identity});
 }
 return {missing:false,results};
}
function chainStable(fs,chain){for(const d of chain.results)if(checked(fs,d.path,'directory')?.identity!==d.identity)invalid();}
function readPinned(fs,p,maxBytes,expectedBytes){
 const before=checked(fs,p,'file');
 if(!before||before.bytes>maxBytes||expectedBytes!==undefined&&before.bytes!==expectedBytes)invalid();
 const b=fs.readValidatedFile(p,{expectedIdentity:before.identity,maxBytes:before.bytes});
 if(!Buffer.isBuffer(b)||b.length!==before.bytes)invalid();
 const after=checked(fs,p,'file');if(!after||after.identity!==before.identity||after.bytes!==before.bytes)invalid();
 return b;
}
function checkContents(fs,target,id,names){
 const got=fs.listValidatedDirectory(target,{expectedIdentity:id,maxEntries:MAX_FILES+1});
 if(!Array.isArray(got)||got.length!==names.length||got.some(v=>typeof v!=='string')||new Set(got).size!==got.length||!got.every(v=>names.includes(v)))invalid();
}
const unknown = reason => ({status:'unknown',reason,dto:null});
function observed(installed,profileId,now){
 // This is package presence/integrity only: no attestation of any actual device.
 return {status:installed?'installed':'not-installed',reason:installed?'pinned-active-package-verified':'active-package-absent',dto:{version:1,source:'chatik-main-devices',profileId,observedAt:now,module:{managed:true,installed},devices:[]}};
}
function inspectManagedDeviceModule({request,localAppDataRoot,release=TRUSTED_RELEASE,fsAdapter,profileId,now=Date.now()}={}){
 if(typeof profileId!=='string'||!PROFILE.test(profileId)||!Number.isSafeInteger(now)||now<1)return unknown('invalid-profile-observation');
 const plan=planManagedDeviceModule({request,localAppDataRoot,release});
 if(!plan.ok)return unknown(plan.reason);
 if(!fsAdapter||typeof fsAdapter.inspectPath!=='function'||typeof fsAdapter.readValidatedFile!=='function'||typeof fsAdapter.listValidatedDirectory!=='function')return unknown('no-safe-read-adapter');
 try{
  const chain=directoryChain(fsAdapter,localAppDataRoot,plan.target);
  chainStable(fsAdapter,chain);
  if(chain.missing){if(checked(fsAdapter,chain.missingPath,'directory'))invalid();return observed(false,profileId,now);}
  const dirId=chain.results[chain.results.length-1].identity;
  const manifest=readPinned(fsAdapter,path.join(plan.target,MANIFEST_FILE),MAX_MANIFEST);
  const m=validateManifest(manifest,release);if(!m)invalid();
  const names=[MANIFEST_FILE,...m.files.map(f=>f.name)];checkContents(fsAdapter,plan.target,dirId,names);
  for(const f of m.files){chainStable(fsAdapter,chain);if(hash(readPinned(fsAdapter,path.join(plan.target,f.name),f.bytes,f.bytes))!==f.sha256)invalid();}
  checkContents(fsAdapter,plan.target,dirId,names);chainStable(fsAdapter,chain);
  // Recheck manifest after payload verification to reject changes during snapshot.
  if(hash(readPinned(fsAdapter,path.join(plan.target,MANIFEST_FILE),MAX_MANIFEST))!==release.manifestSha256)invalid();
  chainStable(fsAdapter,chain);
  return observed(true,profileId,now);
 }catch{return unknown('package-unsafe-or-unverified');}
}
module.exports={planManagedDeviceModule,verifyManagedDeviceModuleBundle,inspectManagedDeviceModule};
