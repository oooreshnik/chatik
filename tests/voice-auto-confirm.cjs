'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {createVoiceAutoConfirm,safeAutoPreview,TTL,MAX_ACTIONS}=require('../main/voice-auto-confirm')
async function main(){
 let now=1000,s={profileId:'p',projectId:'pr',chatId:'c',root:'r',sessionId:'session',windowId:'w',accountStamp:'acct'},approved=false,events=[],dialogCount=0
 const p=createVoiceAutoConfirm({scope:()=>s,confirm:async()=>{dialogCount++;return approved},allowPreview:rel=>rel==='scene.png',emit:x=>events.push(x),now:()=>now})
 const session=()=>({liveSessionId:s.sessionId,root:s.root,chat:s.chatId})
 const draft={action:'draft_task',projectId:'pr',chatId:'c',agent:'codex',access:'read',prompt:'unsent'}
 assert.equal(p.state().enabled,false);assert.equal(p.permits(draft,session()),false)
 assert.equal((await p.enable(true)).enabled,false);assert.equal(dialogCount,1)
 approved=true;assert.equal((await p.enable(true)).enabled,true);assert.equal(p.state().expiresAt,now+TTL)
 for(const action of ['send_task','cancel_task','create_chat','select_project','remember','forget_memory','peer','publish','delete','pay'])assert.equal(p.permits({...draft,action},session()),false)
 assert.equal(p.permits({...draft,chatId:'other'},session()),false);assert.equal(p.permits({...draft,projectId:'other'},session()),false)
 assert.equal(p.permits({...draft,access:'write'},session()),false);assert.equal(p.permits({...draft,agent:'other'},session()),false)
 assert.equal(p.permits(draft,{...session(),liveSessionId:'fake'}),false);assert.equal(p.permits(draft,{...session(),dispatcher:true}),false)
 assert.equal(p.permits({...draft,action:'open_preview',path:'secret.png'},session()),false)
 assert.equal(p.permits({...draft,action:'open_preview',path:'scene.png'},session()),true)
 for(let i=0;i<MAX_ACTIONS;i++)assert.equal(p.use(draft,session()),true)
 assert.equal(p.state().enabled,false);assert.equal(p.state().reason,'limit-reached');assert.equal(p.use(draft,session()),false)
 await p.enable(true);now+=TTL;assert.equal(p.state().enabled,false);assert.equal(p.state().reason,'expired')
 await p.enable(true);s={...s,chatId:'other'};assert.equal(p.use(draft,session()),false);assert.equal(p.state().enabled,false)
 s={...s,chatId:'c'};await p.enable(true);s={...s,accountStamp:'new'};assert.equal(p.state().enabled,false)
 await p.enable(true);s={...s,windowId:'new-window'};assert.equal(p.state().enabled,false)
 await p.enable(true);p.revoke('ended');assert.equal(p.state().enabled,false)
 s={...s,dispatcher:true};assert.equal((await p.enable(true)).eligible,false)
 let resolve;const q=createVoiceAutoConfirm({scope:()=>s,confirm:()=>new Promise(r=>resolve=r)})
 s={...s,dispatcher:false};const pending=q.enable(true);q.revoke('scope-changed');resolve(true);assert.equal((await pending).enabled,false)
 const dir=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'voice-auto-test-')),root=path.join(dir,'root'),outside=path.join(dir,'outside');fs.mkdirSync(root);fs.mkdirSync(outside)
 const files=[]
 try{
  for(const name of ['scene.png','notes.md','private-key.txt','index.html','.env.txt']){const f=path.join(root,name);fs.writeFileSync(f,'fixture');files.push(f)}
  assert(safeAutoPreview(root,'scene.png'));assert(safeAutoPreview(root,'notes.md'))
  for(const x of ['private-key.txt','index.html','.env.txt','../outside/test.png','scene.png:stream','file:///scene.png','\\server\share\scene.png'])assert(!safeAutoPreview(root,x))
  const f=path.join(outside,'test.png');fs.writeFileSync(f,'fixture');files.push(f)
  const junction=path.join(root,'junction');fs.symlinkSync(outside,junction,process.platform==='win32'?'junction':'dir');files.push(junction);assert(!safeAutoPreview(root,'junction/test.png'))
  const hard=path.join(root,'hard.png');fs.linkSync(f,hard);files.push(hard);assert(!safeAutoPreview(root,'hard.png'))
 }finally{for(const f of files.reverse())try{fs.unlinkSync(f)}catch{};fs.rmdirSync(root);fs.rmdirSync(outside);fs.rmdirSync(dir)}
 assert(events.some(e=>e.state.enabled===true)&&events.some(e=>e.state.enabled===false))
 console.log('PASS voice auto-confirm default off, native denial, exact scope/action/session, bounded grant, expiry, revoke, no high-risk and safe local preview')
}
main().catch(e=>{console.error(e);process.exitCode=1})
