'use strict'
// Trusted main-only consumer of the private, pinned Chatik Bridge child.
// No spawn, network, automatic installation, provider calls or renderer input.
// A release-specific owner must supply the live authorized scope and write
// commands through its verified inherited pipe. PCM is forwarded only on a
// complete authenticated PTT release, never on a disconnect or source switch.
const {createM5DictationWindow,FRAME_BYTES,MAX_FRAMES}=require('./m5-pcm-ingress')
const MAX_CHUNK=65536,MAX_JSON=1024,MAX_LINE=4096
const ID=/^[A-Za-z0-9._:-]{1,256}$/
const FIELDS=['profileId','projectId','chatId','deviceSession','consumerSession','routeEpoch']
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const scopeOk=v=>exact(v,FIELDS)&&FIELDS.every(k=>typeof v[k]==='string'&&ID.test(v[k]))
const eq=(a,b)=>scopeOk(a)&&scopeOk(b)&&FIELDS.every(k=>a[k]===b[k])
const TASK_ID=/^m5-task:[0-9a-f]{64}$/;const TASK_TEXT=/^P[1-5] #[0-9A-F]{8} (?:RUNNING|THINKING|READING|EDITING|CHECKING|TOOL|CHECK PC|RESPONDING|PLANNING|TESTING|BUILDING|REVIEWING|DONE|ERROR)$/
const TASK_RESULTS=new Set(['unavailable','busy','accepted','unconfirmed','full','conflict','invalid'])
const QUOTA_RESULTS=new Set(['committed','failed','unconfirmed'])
const NOTICE_RESULTS=new Set(['queued','delivered','read','unconfirmed','expired','revoked','conflict','full','busy','denied','invalid','storage_error','ignored'])
const NOTICE_ID=/^m5-(task|quota):[a-f0-9]{64}$/
function createDevicePipe29({scope,currentScope,authorized,writeLine,onPCM,onStatus=()=>{},onClosed=()=>{},captureVoiceScope,voiceAuthorized,now=Date.now,maxFrames}={}){
 if(!scopeOk(scope)||![currentScope,authorized,writeLine,onPCM,onStatus,onClosed,now].every(x=>typeof x==='function')||(captureVoiceScope!==undefined&&typeof captureVoiceScope!=='function')||(voiceAuthorized!==undefined&&typeof voiceAuthorized!=='function')||((captureVoiceScope===undefined)!==(voiceAuthorized===undefined)))throw Error('Invalid device pipe owner')
 const bound=Object.freeze({...scope}), pending={task:null,quota:null}, channels={voice:false,control:false}, retired={task:new Set(),quota:new Set()},notices=new Map(),retiredNotices=new Set(),noticeConsent={tasks:false,quota:false}
 let closed=false,listening=false,buf=Buffer.alloc(0),window=null,capture=null,discarding=false,frameCount=0,lastTask=0,lastQuota=-1
 function permitted(){try{return !closed&&eq(currentScope(),bound)&&authorized(bound)===true}catch{return false}}
 function abort(){window?.abort();window=null;capture=null;discarding=false;frameCount=0}
 function canVoice(){try{return permitted()&&capture!==null&&(voiceAuthorized===undefined||voiceAuthorized(capture,bound)===true)}catch{return false}}
 function discardVoice(){window?.abort();window=null;capture=null;discarding=true}
 function retireNotice(id){notices.delete(id);retiredNotices.add(id);if(retiredNotices.size>128)retiredNotices.delete(retiredNotices.values().next().value)}
 function stop(reason='closed'){if(closed)return;closed=true;abort();notices.clear();retiredNotices.clear();buf.fill(0);buf=Buffer.alloc(0);pending.task=null;pending.quota=null;try{onClosed(reason)}catch{}}
 function fail(reason){stop(reason);return false}
 function status(obj){
  if(!obj||typeof obj.kind!=='string')return false
  if(obj.kind==='listening'){
   if(!exact(obj,['kind'])||listening)return false
   listening=true
  }else if(obj.kind==='channel'){
   if(!listening||!exact(obj,['kind','role','state'])||!Object.hasOwn(channels,obj.role)||!['connected','disconnected'].includes(obj.state))return false
   channels[obj.role]=obj.state==='connected'
   if(obj.role==='voice'&&!channels.voice)abort()
   if(obj.role==='control'&&!channels.control){for(const k of ['task','quota']){if(pending[k]!==null){retired[k].add(pending[k]);if(retired[k].size>32)retired[k].delete(retired[k].values().next().value)}pending[k]=null}for(const id of notices.keys())retireNotice(id)}
  }else if(obj.kind==='task-result'){
   if(!exact(obj,['kind','attempt_id','result'])||!Number.isSafeInteger(obj.attempt_id)||!TASK_RESULTS.has(obj.result))return false
   if(retired.task.has(obj.attempt_id))return true // expired connection: never report success
   if(pending.task!==obj.attempt_id)return false
   pending.task=null
  }else if(obj.kind==='quota-result'){
   if(!exact(obj,['kind','roster_revision','result'])||!Number.isSafeInteger(obj.roster_revision)||!QUOTA_RESULTS.has(obj.result))return false
   if(retired.quota.has(obj.roster_revision))return true // old connection result cannot acknowledge current roster
   if(pending.quota!==obj.roster_revision)return false
   pending.quota=null
  }else if(obj.kind==='notice-result'){
   if(!exact(obj,['kind','event_id','result'])||typeof obj.event_id!=='string'||!NOTICE_ID.test(obj.event_id)||!NOTICE_RESULTS.has(obj.result))return false
   if(retiredNotices.has(obj.event_id))return true
   if(!notices.has(obj.event_id))return false
   if(!['queued','delivered'].includes(obj.result))retireNotice(obj.event_id)
  }else return false
  try{onStatus(Object.freeze({...obj}),bound);return true}catch{return false}
 }
 function packet(tag,data){
  if(!permitted())return false
  if(tag===0x4a){try{const s=new TextDecoder('utf-8',{fatal:true}).decode(data),obj=JSON.parse(s);return JSON.stringify(obj)===s&&status(obj)}catch{return false}}
  if(!listening||!channels.voice)return false
  if(tag===0x42){if(window||discarding)return false;frameCount=0;try{capture=captureVoiceScope?captureVoiceScope(bound):bound}catch{capture=null}if(!canVoice()){discardVoice();return true}window=createM5DictationWindow({authorized:canVoice,...(maxFrames===undefined?{}:{maxFrames})});return true}
  if(tag===0x41){abort();return true}
  if(tag===0x46){if(!window&&!discarding)return false;if(++frameCount>(maxFrames??MAX_FRAMES))return false;if(discarding)return true;if(!canVoice()){discardVoice();return true}return window.push(data)}
  if(tag===0x45){
   if(discarding){abort();return true}
   if(!window)return false
   if(!canVoice()){abort();return true}
   const voiced=capture,pcm=window.finish({releaseConfirmed:true});abort()
   if(!pcm)return true // too short, no captured audio delivery
   if(!permitted()){new Float32Array(pcm).fill(0);return false}
   try{const accepted=onPCM(pcm,bound,voiced);if(accepted!==true){new Float32Array(pcm).fill(0);return false}return true}catch{new Float32Array(pcm).fill(0);return false}
  }
  return false
 }
 function read(chunk){
  if(!permitted()||!Buffer.isBuffer(chunk)||chunk.length>MAX_CHUNK)return fail('pipe-scope-or-bounds')
  // Only retain a bounded partial frame; incoming chunks are bounded first.
  let data=Buffer.concat([buf,chunk]);buf.fill(0);buf=Buffer.alloc(0)
  try{
   while(data.length>=3){
    const tag=data[0],n=data.readUInt16BE(1)
    if(tag===0x46?n!==FRAME_BYTES:tag===0x4a?n<1||n>MAX_JSON:![0x42,0x45,0x41].includes(tag)||n!==0)return fail('invalid-frame')
    if(data.length<3+n)break
    if(!packet(tag,data.subarray(3,3+n)))return fail('invalid-or-revoked-event')
    data.fill(0,0,3+n);data=data.subarray(3+n)
   }
   buf=Buffer.from(data);return true
  }finally{data.fill(0)}
 }
 function send(record){
  if(!permitted()||!listening||!record)return false
  if(record.kind==='notice-consent'){
   if(!exact(record,['kind','tasks','quota'])||typeof record.tasks!=='boolean'||typeof record.quota!=='boolean')return false
   for(const [id,type] of notices)if(!record[type])retireNotice(id)
   noticeConsent.tasks=record.tasks;noticeConsent.quota=record.quota
   try{if(writeLine(JSON.stringify(record)+'\n')===true)return true}catch{};return fail('uncertain-consent-write')
  }
  if(!channels.control||window||discarding)return false
  if(record.kind==='notice'){
   if(!exact(record,['kind','event_id','notice_type','slot','at','expires','roster_revision'])||typeof record.event_id!=='string'||!NOTICE_ID.test(record.event_id)||notices.size>=128||notices.has(record.event_id)||retiredNotices.has(record.event_id)||!Number.isInteger(record.slot)||record.slot<0||record.slot>4||!Number.isSafeInteger(record.at)||!Number.isSafeInteger(record.expires)||record.at<1704067200||record.expires<=Math.floor(now()/1000)||record.expires>2147483647||record.expires-record.at>86400)return false
   const type=record.notice_type==='quota-restored'&&record.event_id.startsWith('m5-quota:')&&Number.isSafeInteger(record.roster_revision)&&record.roster_revision>=0?'quota':record.notice_type==='task-completed'&&record.event_id.startsWith('m5-task:')&&record.roster_revision===null?'tasks':null
   if(!type||!noticeConsent[type]||!permitted())return false
   notices.set(record.event_id,type);try{if(writeLine(JSON.stringify(record)+'\n')===true)return true}catch{};return fail('uncertain-notice-write')
  }
  const task=record.kind==='task',quota=record.kind==='quota'
  if(task){
   if(pending.task!==null||!exact(record,['kind','attempt_id','event_id','text','state'])||!Number.isSafeInteger(record.attempt_id)||record.attempt_id<=lastTask||
    typeof record.event_id!=='string'||!TASK_ID.test(record.event_id)||typeof record.text!=='string'||!TASK_TEXT.test(record.text)||record.text.split(' ')[1]!=='#'+record.event_id.slice(-8).toUpperCase()||!['R','D','E'].includes(record.state)||(record.state==='D')!==record.text.endsWith(' DONE')||(record.state==='E')!==record.text.endsWith(' ERROR'))return false
  }else if(quota){
   if(pending.quota!==null||!exact(record,['kind','roster_revision','confirmed_at','rows'])||!Number.isSafeInteger(record.roster_revision)||record.roster_revision<=lastQuota||!Number.isSafeInteger(record.confirmed_at)||record.confirmed_at<1704067200||record.confirmed_at>2147483647||Math.floor(now()/1000)-record.confirmed_at>5||Math.floor(now()/1000)<record.confirmed_at||!Array.isArray(record.rows)||record.rows.length>5)return false
   const seen=new Set()
   for(const [index,r] of record.rows.entries()){
    if(!exact(r,['slot','observed_at','status','five_remaining','five_reset','week_remaining','week_reset'])||!Number.isInteger(r.slot)||r.slot!==index||seen.has(r.slot)||!['F','S','U'].includes(r.status)||!Number.isSafeInteger(r.observed_at)||r.observed_at<0)return false
    seen.add(r.slot)
    for(const k of ['five_remaining','week_remaining'])if(r[k]!==null&&(!Number.isInteger(r[k])||r[k]<0||r[k]>100))return false
    for(const k of ['five_reset','week_reset'])if(r[k]!==null&&(!Number.isSafeInteger(r[k])||r[k]<1704067200||r[k]>2147483647))return false
    if(r.status==='U'&&(r.observed_at!==0||[r.five_remaining,r.week_remaining,r.five_reset,r.week_reset].some(x=>x!==null)))return false
    if(r.status!=='U'&&(r.observed_at<1704067200||r.observed_at>Math.min(record.confirmed_at,2147483647)))return false
    if(r.status==='F'&&(record.confirmed_at-r.observed_at>90||r.five_remaining===null&&r.week_remaining===null))return false
   }
  }else return false
  const line=JSON.stringify(record)+'\n';if(Buffer.byteLength(line)>MAX_LINE||!permitted())return false
  if(task){lastTask=record.attempt_id;pending.task=lastTask}else{lastQuota=record.roster_revision;pending.quota=lastQuota}
  try{if(writeLine(line)===true)return true}catch{}
  return fail('uncertain-write')
 }
 function snapshot(){if(!permitted()){stop('scope-revoked');return {state:'unknown'}}return {state:listening?'listening':'starting',voice:channels.voice,control:channels.control,recording:!!window||discarding}}
 return Object.freeze({read,send,stop,snapshot})
}
module.exports={createDevicePipe29}
