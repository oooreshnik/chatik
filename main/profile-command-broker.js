'use strict'
// Main-only same-OS-user transport. DPAPI does not isolate malicious native
// processes of that OS user; renderer/CLI never receives keys or spool access.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {isId}=require('./working-profiles')
const TTL=120000,FRESH=20000,MAX=1024*1024,CAP=300,RETENTION=86400000
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x),uuid=x=>typeof x==='string'&&UUID.test(x)
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))
const req=(v,msg='Invalid or unauthorized profile command')=>{if(!v)throw Error(msg)}
const clock=x=>Number.isSafeInteger(x)&&x>=0
const equalPath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
const canonical=p=>fs.realpathSync.native(p)
const states=new Set(['queued','accepted','started','finished','rejected','unknown'])
const unavailableReasons=new Set(['private-root-required','profile-busy','write-steer-disabled','identity-unverified','quota-unavailable'])
const terminal=s=>['finished','rejected','unknown'].includes(s)
const code=x=>typeof x==='string'&&/^[a-z0-9_-]{1,48}$/.test(x)?x:undefined
const auth=x=>{try{return x()===true}catch{return false}}
function dir(p,create=false){
 req(path.isAbsolute(p));if(create)fs.mkdirSync(p,{recursive:true})
 const s=fs.lstatSync(p);req(s.isDirectory()&&!s.isSymbolicLink()&&equalPath(canonical(p),path.resolve(p)),'Unsafe broker directory');return p
}
function regular(f,max=MAX){
 const s=fs.lstatSync(f);req(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=max&&equalPath(canonical(f),path.resolve(f)),'Unsafe broker file');return s
}
function atomic(f,b){
 dir(path.dirname(f));req(Buffer.isBuffer(b)&&b.length<=MAX,'Broker storage limit')
 try{regular(f)}catch(e){if(e.code!=='ENOENT')throw e}
 const tmp=f+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,b,{flag:'wx',mode:0o600})
 try{fs.renameSync(tmp,f)}finally{try{fs.unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}
}
function encryption(safe){
 req(safe&&safe.isEncryptionAvailable()===true&&safe.getSelectedStorageBackend?.()!=='basic_text','Secure local encryption unavailable')
}
function writeEncrypted(f,safe,x){encryption(safe);atomic(f,safe.encryptString(JSON.stringify(x)))}
function readEncrypted(f,safe){encryption(safe);regular(f);return JSON.parse(safe.decryptString(fs.readFileSync(f)))}
function signed(body,key){return {body,sig:crypto.sign(null,Buffer.from(JSON.stringify(body)),key).toString('base64')}}
function pubKey(value){
 req(typeof value==='string'&&value.length<=512&&/^[a-zA-Z0-9+/=]+$/.test(value))
 const key=crypto.createPublicKey({key:Buffer.from(value,'base64'),format:'der',type:'spki'});req(key.asymmetricKeyType==='ed25519');return key
}
function signature(x,key){
 try{return exact(x,['body','sig'])&&plain(x.body)&&typeof x.sig==='string'&&x.sig.length<=128&&crypto.verify(null,Buffer.from(JSON.stringify(x.body)),key,Buffer.from(x.sig,'base64'))}catch{return false}
}
function display(v){
 if(typeof v!=='string')return ''
 const s=v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,100)
 return /(?:[a-z]:[\\/]|\\\\|https?:\/\/|(?:api[_ -]?key|token|password|secret|bearer)\s*[:=])/i.test(s)?'':s
}
function describeView(value){
 const projects=[]
 for(const p of (Array.isArray(value?.projects)?value.projects:[]).slice(0,20)){
  if(!id(p?.projectId)||projects.some(x=>x.projectId===p.projectId))continue
  const chats=[]
  for(const c of (Array.isArray(p.chats)?p.chats:[]).slice(0,30)){
   if(!id(c?.chatId)||chats.some(x=>x.chatId===c.chatId))continue
   chats.push({chatId:c.chatId,title:display(c.title),access:['read','write'].includes(c.access)?c.access:'unknown',...(id(c.turnId)?{turnId:c.turnId}:{}),canStart:c.canStart===true&&!id(c.turnId)&&['read','write'].includes(c.access),canSteer:c.canSteer===true&&id(c.turnId)&&c.access==='read',canStop:c.canStop===true&&id(c.turnId),...(unavailableReasons.has(c.unavailableReason)?{unavailableReason:c.unavailableReason}:{}),status:c.status==='running'?'working':['idle','working','preparing','thinking','reading','editing','checking','approval','responding','completed','cancelled','error','unknown'].includes(c.status)?c.status:'unknown'})
  }
  const createAccess=['read','write'].filter(a=>Array.isArray(p.createAccess)&&p.createAccess.includes(a))
  projects.push({projectId:p.projectId,name:display(p.name),canCreate:p.canCreate===true&&createAccess.length>0,createAccess,chats})
 }
 // Read-only signed task summaries; omitted for older peers or unknown data.
 const activeTasks=[]
 if(value?.tasksKnown===true){
  for(const t of (Array.isArray(value.activeTasks)?value.activeTasks:[]).slice(0,4)){
   if(!id(t?.projectId)||!id(t.chatId)||!id(t.turnId)||activeTasks.some(x=>x.chatId===t.chatId&&x.turnId===t.turnId)||!['codex','claude','light'].includes(t.provider)||!['preparing','working','thinking','reading','editing','checking','tool','approval','responding'].includes(t.status))continue
   activeTasks.push({projectId:t.projectId,projectName:display(t.projectName),chatId:t.chatId,chatTitle:display(t.chatTitle),turnId:t.turnId,provider:t.provider,status:t.status,providerStarted:t.providerStarted===true,...(clock(t.startedAt)?{startedAt:t.startedAt}:{})})
  }
  if(Array.isArray(value.activeTasks)&&activeTasks.length===value.activeTasks.length)return {projects,busy:value?.busy===true,tasksKnown:true,activeTasks}
 }
 return {projects,busy:value?.busy===true}
}
function validDescriptor(d,at){
 return exact(d,['version','profileId','epoch','identity','at','expiresAt','senders','publicKey','view'])&&d.version===1&&isId(d.profileId)&&uuid(d.epoch)&&id(d.identity)&&clock(d.at)&&clock(d.expiresAt)&&d.at<=at&&d.expiresAt===d.at+FRESH&&d.expiresAt>at&&Array.isArray(d.senders)&&d.senders.length<=5&&d.senders.every(isId)&&new Set(d.senders).size===d.senders.length&&!d.senders.includes(d.profileId)&&typeof d.publicKey==='string'&&JSON.stringify(describeView(d.view))===JSON.stringify(d.view)
}
function capability(view,intent){
 const project=view.projects.find(p=>p.projectId===intent.projectId)
 if(intent.kind==='create-chat')return project?.canCreate===true&&project.createAccess.includes(intent.access)&&view.busy!==true
 const chat=project?.chats.find(c=>c.chatId===intent.chatId)
 if(!chat)return false
 if(intent.kind==='start')return chat.canStart===true&&chat.access===intent.access&&!chat.turnId
 if(intent.kind==='steer')return chat.canSteer===true&&chat.turnId===intent.turnId&&chat.access==='read'
 return intent.kind==='stop'&&chat.canStop===true&&chat.turnId===intent.turnId
}
const fields=['targetProfileId','targetEpoch','identity','projectId','chatId','kind','access']
function validateIntent(x){
 req(plain(x)&&isId(x.targetProfileId)&&uuid(x.targetEpoch)&&id(x.identity)&&id(x.projectId)&&['start','steer','stop','create-chat'].includes(x.kind)&&['read','write'].includes(x.access),'Invalid command scope')
 if(x.kind==='create-chat'){
  req(x.chatId===null&&typeof x.title==='string'&&x.title.trim()&&Buffer.byteLength(x.title,'utf8')<=256&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(x.title),'Invalid title')
  req(exact(x,[...fields,'title',...(Object.hasOwn(x,'prompt')?['prompt']:[])]))
 }else{
  req(id(x.chatId))
  const extra=x.kind==='start'?['prompt']:x.kind==='steer'?['prompt','turnId']:['turnId'];req(exact(x,[...fields,...extra]))
  if(x.kind!=='start')req(id(x.turnId)&&x.access==='read','Invalid turn scope')
 }
 if(x.kind==='start'||x.kind==='steer'||x.kind==='create-chat'&&Object.hasOwn(x,'prompt'))req(typeof x.prompt==='string'&&x.prompt.trim()&&Buffer.byteLength(x.prompt,'utf8')<=12000&&!/[\u0000\u202a-\u202e\u2066-\u2069]/.test(x.prompt),'Invalid prompt')
 return x
}
function validCommand(b,at){
 try{
  req(exact(b,['version','commandId','sourceProfileId','sourceEpoch','sourceIdentity','createdAt','expiresAt','intent'])&&b.version===1&&uuid(b.commandId)&&isId(b.sourceProfileId)&&uuid(b.sourceEpoch)&&id(b.sourceIdentity)&&clock(b.createdAt)&&clock(b.expiresAt)&&b.createdAt<=at&&b.expiresAt===b.createdAt+TTL&&b.expiresAt>at)
  validateIntent(b.intent);return b.sourceProfileId!==b.intent.targetProfileId
 }catch{return false}
}
function meta(b){const x=b.intent;return {commandId:b.commandId,sourceProfileId:b.sourceProfileId,targetProfileId:x.targetProfileId,targetEpoch:x.targetEpoch,projectId:x.projectId,chatId:x.chatId,...(x.turnId?{turnId:x.turnId}:{}),expiresAt:b.expiresAt,kind:x.kind}}
function createProfileCommandBroker({base,home,profileId,safe,transportSafe,profiles,authorized,identity,describe=()=>({}),execute,now=Date.now}={}){
 req(isId(profileId)&&typeof profiles==='function'&&typeof authorized==='function'&&typeof identity==='function'&&typeof execute==='function')
 const epoch=crypto.randomUUID(),shared=path.join(path.resolve(base),'profile-command-v2'),local=path.join(path.resolve(home),'profile-command-local-v2')
 const ledger=path.join(local,'ledger.bin'),peers=path.join(shared,'peers'),inboxes=path.join(shared,'inboxes'),receipts=path.join(shared,'receipts')
 let data,key,healthy=true,closed=false,polling=false,sharedCipher=transportSafe;const restartReceipts=new Set()
 const wire=()=>sharedCipher??=require('./shared-profile-transport').createSharedTransportSafe({base:path.resolve(base)})
 const own=()=>!closed&&healthy&&auth(authorized)
 const current=()=>{try{const x=identity();return id(x)?x:null}catch{return null}}
 const member=p=>{try{return isId(p)&&(profiles()||[]).some(x=>x.id===p&&x.status==='active'&&x.running===true)}catch{return false}}
 function init(){
  req(healthy&&!closed,'Broker unavailable');if(data)return
  try{
   encryption(safe);dir(path.resolve(base));dir(path.resolve(home));dir(local,true);dir(shared,true);dir(peers,true);dir(inboxes,true);dir(receipts,true);dir(path.join(inboxes,profileId),true);dir(path.join(receipts,profileId),true)
   try{data=readEncrypted(ledger,safe)}catch(e){
    if(e.code!=='ENOENT')throw e
    const pair=crypto.generateKeyPairSync('ed25519')
    data={version:1,profileId,enabled:false,senders:[],privateKey:pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64'),out:[],incoming:[]}
   }
   req(data.version===1&&data.profileId===profileId&&typeof data.enabled==='boolean'&&Array.isArray(data.senders)&&data.senders.every(isId)&&data.senders.length<=5&&Array.isArray(data.out)&&data.out.length<=CAP&&Array.isArray(data.incoming)&&data.incoming.length<=CAP&&typeof data.privateKey==='string'&&data.privateKey.length<=512)
   key=crypto.createPrivateKey({key:Buffer.from(data.privateKey,'base64'),format:'der',type:'pkcs8'});req(key.asymmetricKeyType==='ed25519')
   req(new Set(data.out.map(r=>r.commandId)).size===data.out.length&&new Set(data.incoming.map(r=>r.commandId)).size===data.incoming.length&&data.out.every(r=>r.sourceProfileId===profileId)&&data.incoming.every(r=>r.targetProfileId===profileId))
   for(const r of [...data.out,...data.incoming])req(uuid(r.commandId)&&states.has(r.state)&&clock(r.expiresAt)&&isId(r.sourceProfileId)&&isId(r.targetProfileId)&&uuid(r.targetEpoch)&&id(r.projectId)&&['start','steer','stop','create-chat'].includes(r.kind)&&(id(r.chatId)||r.kind==='create-chat'&&r.chatId===null))
   // Unfinished receiver journal from a previous process is uncertain, never replay.
   for(const r of data.incoming){if(!terminal(r.state)){r.state='unknown';r.code='receiver-restarted'}if(r.state==='unknown'&&r.code==='receiver-restarted')restartReceipts.add(r.commandId)}
   for(const r of data.out)if(!terminal(r.state)&&r.expiresAt<=now()){r.state='unknown';r.code='expired'}
   save()
  }catch{healthy=false;data=null;key=null;throw Error('Broker secure storage unavailable')}
 }
 function save(){try{writeEncrypted(ledger,safe,data)}catch{healthy=false;throw Error('Broker secure storage unavailable')}}
 function publicKey(){return crypto.createPublicKey(key).export({format:'der',type:'spki'}).toString('base64')}
 function peerFile(p){req(isId(p));return path.join(peers,p+'.bin')}
 function inboxFile(p,c){req(isId(p)&&uuid(c));return path.join(inboxes,p,c+'.bin')}
 function receiptFile(p,c){req(isId(p)&&uuid(c));return path.join(receipts,p,c+'.bin')}
 function removePeer(){try{const f=peerFile(profileId);regular(f);fs.unlinkSync(f)}catch{}}
 function getPeer(p){
  try{if(!member(p))return null;const item=readEncrypted(peerFile(p),wire()),d=item.body
   if(!validDescriptor(d,now())||d.profileId!==p||!signature(item,pubKey(d.publicKey)))return null;return d
  }catch{return null}
 }
 function enabled(){try{return own()&&data?.enabled===true&&!!current()&&member(profileId)&&wire().isEncryptionAvailable()===true}catch{return false}}
 function publicStatus(r){return {commandId:r.commandId,state:r.state,sourceProfileId:r.sourceProfileId,targetProfileId:r.targetProfileId,projectId:r.projectId,chatId:r.chatId,kind:r.kind,...(r.turnId?{turnId:r.turnId}:{}),...(r.code?{code:r.code}:{})}}
 function prune(rows){const at=now();while(rows.length>=CAP){const i=rows.findIndex(r=>terminal(r.state)&&r.expiresAt+RETENTION<at);req(i>=0,'Broker journal is full; wait for retention');rows.splice(i,1)}}
 function receipt(r){
  try{const body={version:1,...publicStatus(r),targetEpoch:r.targetEpoch,at:now()};dir(path.join(receipts,r.sourceProfileId),true);writeEncrypted(receiptFile(r.sourceProfileId,r.commandId),wire(),signed(body,key));return true}catch{return false}
 }

 function configure({enabled:next,senders}={}){
  req(own()&&typeof next==='boolean'&&Array.isArray(senders)&&senders.length<=5&&senders.every(x=>isId(x)&&x!==profileId)&&new Set(senders).size===senders.length)
  init();data.enabled=next;data.senders=[...senders];save()
  if(!next)removePeer();else heartbeat()
  return {enabled:data.enabled,senders:[...data.senders]}
 }
 function config(){try{if(!own())return {enabled:false,senders:[],available:false};init();return {enabled:data.enabled,senders:[...data.senders],available:enabled(),configurable:true}}catch{return {enabled:false,senders:[],available:false}}}
 function heartbeat(){
  if(!own()){removePeer();return false}
  try{init();if(!enabled()){removePeer();return false}
   const at=now(),body={version:1,profileId,epoch,identity:current(),at,expiresAt:at+FRESH,senders:[...data.senders],publicKey:publicKey(),view:describeView(describe())}
   req(validDescriptor(body,at));writeEncrypted(peerFile(profileId),wire(),signed(body,key))
   for(const r of data.incoming)if(restartReceipts.has(r.commandId)&&receipt(r))restartReceipts.delete(r.commandId)
   return true
  }catch{return false}
 }
 function targets(){
  try{if(!own())return [];init();if(!enabled())return []
   const out=[]
   for(const p of profiles()||[]){if(p.id===profileId)continue;const d=getPeer(p.id)
    if(d?.senders.includes(profileId))out.push({profileId:d.profileId,epoch:d.epoch,identity:d.identity,asOf:d.at,...d.view})
   }
   return out
  }catch{return []}
 }
 function submit(intent,{confirmed=false}={}){
  req(confirmed===true&&own(),'Explicit main-owned confirmation required');init();req(enabled(),'Profile command sharing disabled')
  validateIntent(intent);req(intent.targetProfileId!==profileId)
  const target=getPeer(intent.targetProfileId)
  req(target&&target.senders.includes(profileId)&&target.epoch===intent.targetEpoch&&target.identity===intent.identity,'Target scope changed; confirm anew')
  req(capability(target.view,intent),'Target chat scope changed; confirm anew')
  prune(data.out);const at=now(),body={version:1,commandId:crypto.randomUUID(),sourceProfileId:profileId,sourceEpoch:epoch,sourceIdentity:current(),createdAt:at,expiresAt:at+TTL,intent:{...intent}}
  const r={...meta(body),state:'queued',targetKey:target.publicKey}
  data.out.push(r);save()
  try{dir(path.join(inboxes,intent.targetProfileId),true);writeEncrypted(inboxFile(intent.targetProfileId,body.commandId),wire(),signed(body,key))}
  catch{r.state='unknown';r.code='delivery-uncertain';save()}
  return publicStatus(r)
 }
 function update(r,result){
  if(terminal(r.state)||closed)return false
  const next=result?.state??result?.status
  if(!['accepted','started','finished','rejected','unknown'].includes(next)||next==='accepted'&&r.state!=='accepted'||next==='started'&&r.state!=='accepted'||next==='finished'&&!['accepted','started'].includes(r.state)||next==='rejected'&&r.state==='started')return false
  const created=r.kind==='create-chat'&&r.chatId===null&&id(result?.chatId)
  if(result?.chatId!==undefined&&result.chatId!==r.chatId&&!created||result?.turnId!==undefined&&(!id(result.turnId)||r.turnId&&result.turnId!==r.turnId))return false
  if(r.kind==='create-chat'&&['started','finished'].includes(next)&&!id(result?.chatId??r.chatId))return false
  if(next==='started'&&!id(result?.turnId??r.turnId))return false
  if(created)r.chatId=result.chatId
  r.state=next;if(result?.turnId)r.turnId=result.turnId
  const c=code(result?.code);if(c)r.code=c;else delete r.code
  save();receipt(r);return true
 }
 async function poll(){
  if(polling||!own())return 0
  polling=true;let handled=0
  try{
   init();if(!enabled())return 0
   const box=dir(path.join(inboxes,profileId))
   for(const name of fs.readdirSync(box).filter(x=>x.endsWith('.bin')).slice(0,100)){
    if(!enabled())break
    const commandId=name.slice(0,-4);if(!uuid(commandId))continue
    const file=inboxFile(profileId,commandId)
    let item,b
    try{item=readEncrypted(file,wire());b=item.body}catch{continue}
    const existing=data.incoming.find(r=>r.commandId===commandId)
    if(existing){receipt(existing);try{regular(file);fs.unlinkSync(file)}catch{};continue}
    if(!validCommand(b,now())||b.commandId!==commandId||b.intent.targetProfileId!==profileId){try{regular(file);fs.unlinkSync(file)}catch{};continue}
    const source=getPeer(b.sourceProfileId)
    if(!source||source.epoch!==b.sourceEpoch||source.identity!==b.sourceIdentity||!data.senders.includes(b.sourceProfileId)||!signature(item,pubKey(source.publicKey)))continue
    prune(data.incoming);const r={...meta(b),state:'accepted'}
    if(b.intent.targetEpoch!==epoch||b.intent.identity!==current()){
     r.state='rejected';r.code='target-scope-changed'
    }else{
     let permitted=false
     try{permitted=capability(describeView(describe()),b.intent)}catch{}
     if(!permitted){r.state='rejected';r.code='target-capability-changed'}
    }
    data.incoming.push(r);save();receipt(r);try{regular(file);fs.unlinkSync(file)}catch{}
    handled++
    if(r.state!=='accepted')continue
    // Journal commit and accepted receipt precede any side effect. Never replay.
    const report=result=>{try{return update(r,result)}catch{return false}}
    if(!enabled()||b.intent.identity!==current()||b.intent.targetEpoch!==epoch||b.expiresAt<=now()){report({state:'rejected',code:'scope-changed'});continue}
    try{Promise.resolve(execute({...b.intent,commandId:b.commandId,sourceProfileId:b.sourceProfileId,expiresAt:b.expiresAt},report)).then(v=>{if(v)report(v)},()=>report({state:'unknown',code:'execution-uncertain'}))}
    catch{report({state:'unknown',code:'execution-uncertain'})}
   }
   return handled
  }finally{polling=false}
 }
 function status(commandId){
  req(uuid(commandId)&&own());init();const r=data.out.find(x=>x.commandId===commandId);req(r,'Command not found')
  try{
   const x=readEncrypted(receiptFile(profileId,commandId),wire()),b=x.body
   if(signature(x,pubKey(r.targetKey))&&b.version===1&&b.commandId===r.commandId&&b.sourceProfileId===profileId&&b.targetProfileId===r.targetProfileId&&b.targetEpoch===r.targetEpoch&&b.projectId===r.projectId&&b.kind===r.kind&&(b.chatId===r.chatId||r.kind==='create-chat'&&r.chatId===null&&id(b.chatId))&&states.has(b.state)&&b.state!=='queued'&&clock(b.at)&&b.at<=now()&&(!r.turnId||!b.turnId||r.turnId===b.turnId)&&(!b.turnId||id(b.turnId))){
    const progression={queued:['accepted','started','finished','rejected','unknown'],accepted:['started','finished','rejected','unknown'],started:['finished','unknown'],unknown:['finished','rejected']}
    const bind=r.kind==='create-chat'&&r.chatId===null&&id(b.chatId)
    if(progression[r.state]?.includes(b.state)||bind&&r.state==='accepted'&&b.state==='accepted'){
     if(bind)r.chatId=b.chatId;r.state=b.state;if(b.turnId)r.turnId=b.turnId;r.code=code(b.code);save()
    }else if(bind&&r.state==='unknown'){r.chatId=b.chatId;if(b.turnId)r.turnId=b.turnId;save()}
   }
  }catch{}
  const target=getPeer(r.targetProfileId)
  if(!terminal(r.state)&&((r.state==='queued'&&r.expiresAt<=now())||(r.state!=='queued'&&(!target||target.epoch!==r.targetEpoch)))){r.state='unknown';r.code='receipt-uncertain';save()}
  return publicStatus(r)
 }
 function close(){if(closed)return;closed=true;removePeer()}
 return {configure,config,heartbeat,targets,submit,poll,status,close,epoch}
}
// Shared, synchronous lease ledger. Every cooperating workspace writer must
// participate; external OS programs are not controlled. Crash-stale lease or
// mutex is never automatically stolen because work may continue in subprocesses.
function createRootLease({base,safe,transportSafe,profileId,authorized}={}){
 req(isId(profileId)&&typeof authorized==='function')
 const shared=path.join(path.resolve(base),'profile-root-lease-v1'),ledger=path.join(shared,'leases.bin'),mutex=path.join(shared,'mutex')
 let sharedCipher=transportSafe;const wire=()=>sharedCipher??=require('./shared-profile-transport').createSharedTransportSafe({base:path.resolve(base)})
 const fail=(msg,code)=>Object.assign(Error(msg),{code})
 const overlap=(a,b)=>{if(equalPath(a,b))return true;const rel=(x,y)=>{const r=path.relative(x,y);return r!==''&&!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep)};return rel(a,b)||rel(b,a)}
 function transact(fn){
  let held=false
  try{
   encryption(safe);dir(path.resolve(base));dir(shared,true)
   // DPAPI/ACL bootstrap may take seconds; never hold the shared ledger mutex
   // while it runs. Retry only acquisition, before reading or mutating ledger.
   const sharedSafe=wire()
   const deadline=Date.now()+1000
   for(;;){
    try{fs.mkdirSync(mutex);held=true;break}
    catch(e){if(e.code!=='EEXIST')throw e;if(Date.now()>=deadline)throw fail('Another profile is checking root leases or a previous lock is uncertain','ROOT_OVERLAP');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,25)}
   }
   dir(mutex)
   let value
   try{value=readEncrypted(ledger,sharedSafe)}catch(e){
    if(e.code==='ENOENT')value={version:1,leases:[]}
    else{
     // A legacy profile-local OSCrypt ledger is migrated only when this
     // profile can actually decrypt it AND it demonstrably contains no leases.
     // Unreadable/corrupt/nonempty ledgers remain untouched, fail closed.
     const legacy=readEncrypted(ledger,safe)
     req(legacy.version===1&&Array.isArray(legacy.leases)&&legacy.leases.length===0,'Legacy lease ledger requires review')
     value=legacy
    }
   }
   req(value.version===1&&Array.isArray(value.leases)&&value.leases.length<=1000&&value.leases.every(r=>uuid(r.leaseId)&&isId(r.profileId)&&typeof r.root==='string'&&path.isAbsolute(r.root)&&typeof r.readonly==='boolean'&&clock(r.createdAt)))
   const result=fn(value)
   writeEncrypted(ledger,sharedSafe,value);return result
  }catch(e){if(e.code==='ROOT_OVERLAP')throw e;throw fail('Profile root lease unavailable; no remote write may proceed','LEASE_UNAVAILABLE')}
  finally{if(held)try{fs.rmdirSync(mutex)}catch{}}
 }
 return function acquireRoot({canonicalRoot,profileId:claimed,kind,readonly}={}){
  if(!auth(authorized)||claimed!==profileId||typeof readonly!=='boolean'||typeof canonicalRoot!=='string')throw fail('Profile root lease unavailable','LEASE_UNAVAILABLE')
  let root
  try{root=dir(path.resolve(canonicalRoot));req(equalPath(root,canonicalRoot))}catch{throw fail('Invalid canonical project root','LEASE_UNAVAILABLE')}
  const leaseId=crypto.randomUUID()
  transact(value=>{
   if(value.leases.some(r=>overlap(r.root,root)&&(!r.readonly||!readonly)))throw fail('Another profile is using an overlapping project root','ROOT_OVERLAP')
   req(value.leases.length<1000);value.leases.push({leaseId,profileId,root,readonly,createdAt:Date.now()})
  })
  let released=false
  return ()=>{if(released)return;transact(value=>{const i=value.leases.findIndex(r=>r.leaseId===leaseId&&r.profileId===profileId);req(i>=0);value.leases.splice(i,1)});released=true}
 }
}
module.exports={createProfileCommandBroker,createRootLease,validateIntent,describeView,TTL,FRESH}

