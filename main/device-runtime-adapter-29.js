'use strict'
// Main-only launcher for the immutable locally verified DEV optional module.
// Native staging adapter is sole source of verified installed path; launch
// never accepts a renderer-selected executable or path. Same OS-user trust.
const {spawn}=require('node:child_process'),path=require('node:path')
const H=/^[a-f0-9]{64}$/,MAX_J=1024,MAX_LINE=16384
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x))
const pairStates=new Set(['pending','configured','paired'])
const safeScope=s=>typeof s==='string'&&H.test(s)
function envForChild(env=process.env){const out={};for(const k of ['SystemRoot','SYSTEMROOT','WINDIR','TEMP','TMP','LOCALAPPDATA','USERPROFILE'])if(typeof env[k]==='string'&&env[k])out[k]=env[k];return out}
function readStatus(o){
 if(exact(o,['kind','state'])&&o.kind==='runtime-state'&&['unpaired','verifying'].includes(o.state))return o.state
 if(exact(o,['kind','version','protocol','mode','host','voice_port','control_port','fingerprint','state'])&&o.kind==='pairing-status'&&o.version===1&&o.protocol==='chatik-v10/1'&&o.mode==='chatik'&&typeof o.host==='string'&&Number.isInteger(o.voice_port)&&o.control_port===o.voice_port+1&&H.test(o.fingerprint)&&pairStates.has(o.state))return o.state
 if(exact(o,['kind','role','state'])&&o.kind==='pairing-role'&&['voice','control'].includes(o.role)&&o.state==='verified')return 'role-'+o.role
 if(exact(o,['kind','code'])&&o.kind==='runtime-error')return 'error'
 return null
}
function createDevBridgeAdapter29({native,catalog,chooseArchive,spawnChild=spawn,childEnv=envForChild(),timeout=130000}={}){
 const ready=!!native&&typeof native.verifyInstalled==='function'&&typeof native.inspectModule==='function'&&typeof native.installFromPinnedArchive==='function'&&
  catalog?.moduleId==='chatik-bridge'&&typeof catalog.version==='string'&&H.test(catalog.executableSha256||'')&&H.test(catalog.providerPin||'')&&typeof chooseArchive==='function'
 let activePair=null
 function check(ctx){if(!ready||!safeScope(ctx?.scopeBinding)||typeof ctx.current!=='function'||ctx.current()!==true)throw Error('Verified Chatik device module unavailable')}
 async function verified(ctx){
  check(ctx);const v=await native.verifyInstalled({scopeBinding:ctx.scopeBinding,current:ctx.current});check(ctx)
  if(v?.ok!==true||typeof v.path!=='string'||!path.win32.isAbsolute(v.path)||path.win32.basename(v.path)!=='ChatikBridge.exe'||v.sha256!==catalog.executableSha256||v.bytes!==catalog.executableBytes)throw Error('Pinned Chatik Bridge missing or altered')
  return v
 }
 async function start(ctx,op,extra={}){
  const v=await verified(ctx);check(ctx)
  const child=spawnChild(v.path,['--dev-session'],{cwd:path.win32.dirname(v.path),windowsHide:true,shell:false,stdio:['pipe','pipe','pipe'],env:{...childEnv}})
  if(!child?.stdin||!child.stdout||!child.stderr||typeof child.on!=='function'||typeof child.kill!=='function')throw Error('Invalid private bridge pipe')
  child.stderr.resume?.()
  const boot={version:2,op,mode:'chatik',owner_confirmed:true,release_version:catalog.version,release_sha256:catalog.executableSha256,scope_binding:ctx.scopeBinding,...extra}
  return {child,boot}
 }
 function write(child,record){const b=Buffer.from(JSON.stringify(record)+'\n','utf8');if(b.length>MAX_LINE){b.fill(0);throw Error('Oversized private bridge request')}try{const ok=child.stdin.write(b,()=>b.fill(0));if(!ok)throw Error('Private bridge pipe busy')}catch(e){b.fill(0);throw e}}
 // Every finite operation is bounded by exact status sequence, owner scope
 // recheck, process exit and timeout. No raw CONFIG/TLS bytes leave it.
 async function channel(ctx,op,extra={}){
  const {child,boot}=await start(ctx,op,extra);const states=[];let buf=Buffer.alloc(0),closed=false,failed=false,exitCode=null,waiters=new Set()
  const pulse=()=>{for(const f of [...waiters])f()}
  const kill=()=>{if(closed)return;closed=true;failed=true;buf.fill(0);clearInterval(alive);try{child.stdin.end()}catch{};try{child.kill()}catch{};pulse()}
  const alive=setInterval(()=>{if(ctx.current()!==true)kill()},250);alive.unref?.()
  const finish=(code)=>{closed=true;exitCode=code;if(code!==0||buf.length)failed=true;clearInterval(alive);pulse()}
  child.on('error',()=>{failed=true;kill()});child.stdin.on('error',()=>{failed=true;kill()});child.on('close',finish)
  child.stdout.on('data',data=>{
   if(closed)return
   if(ctx.current()!==true||!Buffer.isBuffer(data)||data.length>65536){kill();return}
   buf=Buffer.concat([buf,data])
   try{while(buf.length>=3){const n=buf.readUInt16BE(1);if(buf[0]!==74||!n||n>MAX_J)throw Error();if(buf.length<n+3)break;const o=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(3,3+n)));const r=readStatus(o);if(!r||r==='error'||states.length>=12)throw Error();states.push(r);buf=buf.subarray(n+3);pulse()}}catch{kill()}
  })
  function wait(pred,{requireExit=false,ms=timeout}={}){
   return new Promise((resolve,reject)=>{
    const stop=()=>{clearTimeout(timer);waiters.delete(probe)}
    const probe=()=>{if(failed||ctx.current()!==true||closed&&(!pred(states)||exitCode!==0)){stop();reject(Error('Chatik device '+op+' not confirmed'));return}if(pred(states)&&(!requireExit||closed&&exitCode===0)){stop();resolve(states.slice())}}
    const timer=setTimeout(()=>{stop();kill();reject(Error('Chatik device '+op+' timed out'))},ms);timer.unref?.();waiters.add(probe);probe()
   })
  }
  try{write(child,boot)}catch{kill();throw Error('Private Chatik pipe unavailable')}
  return {send:r=>{if(closed||ctx.current()!==true)throw Error('Pairing scope ended');write(child,r)},end:()=>child.stdin.end(),wait,kill,scopeBinding:ctx.scopeBinding}
 }
 async function once(ctx,op,extra={}){const c=await channel(ctx,op,extra);try{const s=await c.wait(v=>v.length===1&&(['unpaired',...pairStates].includes(v[0])),{requireExit:true,ms:op==='status'?10000:timeout});return {pairing:s[0]}}catch(e){c.kill();throw e}}
 function cancelPending(){const c=activePair;activePair=null;c?.kill()}
 async function inspect(ctx){if(!ready)return {module:'unknown',pairing:'unpaired'};check(ctx)
  const module=await native.inspectModule({scopeBinding:ctx.scopeBinding,current:ctx.current});check(ctx)
  if(module!=='installed')return {module:['not-installed','unknown'].includes(module)?module:'unknown',pairing:'unpaired'}
  return {module,pairing:(await once(ctx,'status')).pairing}
 }
 async function install(ctx){check(ctx);const archivePath=await chooseArchive();check(ctx);if(!archivePath)return {cancelled:true}
  return native.installFromPinnedArchive({archivePath,scopeBinding:ctx.scopeBinding,profileId:ctx.owner.profileId,ownerConfirmed:true,current:ctx.current})
 }
 async function provision(ctx){return once(ctx,'provision',{host:ctx.host,voice_port:ctx.voicePort,provider_catalog:catalog.providerPin})}
 async function configure(ctx){
  check(ctx);if(activePair)throw Error('Pairing already in progress')
  const c=await channel(ctx,'pairing');activePair=c
  try{c.send({kind:'usb-configure',scope_binding:ctx.scopeBinding,owner_confirmed:true,selection:{port:ctx.port},physical_window:true,ssid:ctx.ssid,password:ctx.password});await c.wait(v=>v.includes('configured'));return {pairing:'configured'}}catch(e){cancelPending();throw e}
 }
 async function verify(ctx){
  check(ctx);if(activePair&&activePair.scopeBinding!==ctx.scopeBinding){cancelPending();throw Error('Pairing owner changed')}
  const c=activePair||await channel(ctx,'pairing');activePair=c
  try{c.send({kind:'verify',scope_binding:ctx.scopeBinding,owner_confirmed:true});await c.wait(v=>v.includes('role-control')&&v.includes('role-voice')&&v.at(-1)==='paired',{requireExit:true});activePair=null;return {pairing:'paired'}}catch(e){cancelPending();throw e}
 }
 async function openRun(ctx){
  const {child,boot}=await start(ctx,'run',{consumer_ready:true});let dataCb=null,exitCb=null,ended=false,buffered=[],byteCount=0
  const timer=setInterval(()=>{if(ctx.current()!==true){stop();exitCb?.()}},250);timer.unref?.()
  function stop(){if(ended)return;ended=true;clearInterval(timer);buffered=[];try{write(child,{kind:'stop'});child.stdin.end()}catch{};const t=setTimeout(()=>{try{child.kill()}catch{}},1200);t.unref?.()}
  child.stdout.on('data',b=>{if(ended)return;if(ctx.current()!==true||!Buffer.isBuffer(b)||b.length>65536){stop();exitCb?.();return}if(dataCb)dataCb(b);else if((byteCount+=b.length)<=65536)buffered.push(b);else{stop();exitCb?.()}})
  const exit=()=>{ended=true;clearInterval(timer);buffered=[];exitCb?.()}
  child.on('close',exit);child.on('error',exit);child.stdin.on('error',exit)
  try{write(child,boot)}catch{stop();throw Error('Private Chatik pipe unavailable')}
  return {writeLine:line=>{if(ended||ctx.current()!==true||typeof line!=='string'||Buffer.byteLength(line)>4096||!line.endsWith('\n'))return false;try{return child.stdin.write(line)===true}catch{return false}},onData:cb=>{dataCb=cb;for(const b of buffered)cb(b);buffered=[]},onExit:cb=>{exitCb=cb;if(ended)cb()},stop}
 }
 return Object.freeze({available:ready,inspect,install,provision,configure,verify,openRun,cancelPending})
}
module.exports={createDevBridgeAdapter29,envForChild}
