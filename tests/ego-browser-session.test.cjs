'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {session,localDevice,checkSpace,publicURL}=require('../main/ego-browser-session')
const id='11111111-2222-3333-4444-555555555555',space='sp_'+'a'.repeat(32),run='run_'+'b'.repeat(32)
const local='scheduling_mode=fallback devices=1\n- id='+id+' name="Local Ego Lite" online=true enabled=true active_runs=0 free_slots=64 max_sessions=64 os=windows arch=x86_64 ego_version="0.6.6.28" hostname="fixture" weight=1 note="" profiles=[{"id":"Default","name":"private"}] last_seen_at=null'
const opened='space_id='+space+' device_id='+id+' device_name="Local Ego Lite" space_name="Chatik dedicated fixture" scheduling_mode=fallback task_space_name="fixture"\ndevice: id='+id+' hostname="localhost" profiles=[] last_seen_at=null'
const meta=(status='completed',exit=0)=>'space_id='+space+' run_id='+run+' status='+status+(status==='completed'?' exit_code='+exit:'')
const completed=p=>[meta()+'\n--- stdout ---\nCHATIK_EGO_RESULT='+JSON.stringify(p)+'\n']
function fixture(){
 let calls=[],auth=true,profile='primary',nextURL=null,failNavigate=false,blockRead=false,pollResolve=null
 const transport={initialize:async()=>({version:'0.1.7'}),close:()=>calls.push(['close']),call:async(name,args)=>{
  calls.push([name,args])
  if(name==='device_list')return [local]
  if(name==='space_open')return [opened,'createTaskSpace']
  if(name==='code_run'){
   assert.equal(args.space_id,space)
   if(args.code.includes('createTaskSpace('))return completed({kind:'ready'})
   if(args.code.includes('task.finish('))return completed({kind:'finished'})
   if(args.code.includes('page.goto(')){
    const match=/const expected=([^\n]+);/.exec(args.code)
    nextURL=JSON.parse(match[1]);return failNavigate?[meta('completed',1)]:completed({kind:'navigated',url:nextURL})
   }
   if(args.code.includes('page.snapshot()')){
    if(blockRead)return [meta('running')]
    return completed({kind:'read',url:nextURL,title:'Fixture',snapshot:'untrusted page content'})
   }
   throw Error('unexpected script')
  }
  if(name==='code_poll')return new Promise(r=>pollResolve=r)
  if(name==='code_kill')return ['status=killed']
  throw Error('unexpected tool')
 }}
 const s=session({authorized:()=>auth,profileId:()=>profile,makeClient:()=>transport,now:()=>123,uuid:()=>'fixture'})
 return {s,calls,deny:()=>{auth=false},secondary:()=>{profile='secondary'},redirect:()=>{failNavigate=true},block:()=>{blockRead=true},hasPoll:()=>!!pollResolve,unblock:()=>pollResolve([meta('running')])}
}
const consent={profile:'Default',route:'external-direct',confirmed:true}
test('device and URL contract fail closed',()=>{
 assert.equal(localDevice(local).profile,'Default')
 for(const v of [local.replace('devices=1','devices=2'),local.replace('Local Ego Lite','Cloud Device'),local.replace('"Default"','"Other"')])assert.throws(()=>localDevice(v))
 assert.equal(checkSpace(opened,localDevice(local)),space)
 assert.throws(()=>checkSpace(opened.replace('hostname="localhost"','hostname="remote"'),localDevice(local)))
 for(const u of ['http://example.com','https://127.0.0.1/','https://[::1]/','https://localhost/','https://local.internal','https://user:pass@example.com/','https://example.com:8443/','file:///C:/test','javascript:alert(1)'])assert.throws(()=>publicURL(u))
 assert.equal(publicURL('https://example.com'),'https://example.com/')
})
test('explicit session only, fixed operations, no raw config or arbitrary script, no auto read',async()=>{
 const f=fixture(),s=f.s
 assert.equal(s.state().connected,false);assert.equal(f.calls.length,0)
 await assert.rejects(s.connect({profile:'Default',route:'external-direct',confirmed:false}));assert.equal(f.calls.length,0)
 await s.discover()
 assert.equal(f.calls.filter(c=>c[0]==='space_open').length,0)
 const connected=await s.connect(consent);assert.equal(connected.connected,true);assert.equal(connected.protectedRoute,false)
 assert.throws(()=>s.navigate({url:'https://example.com',confirmed:false}))
 assert.throws(()=>s.navigate({url:'https://example.com',confirmed:true,code:'require(...)'}))
 assert.throws(()=>s.read())
 await s.navigate({url:'https://example.com',confirmed:true})
 assert.equal(f.calls.filter(c=>c[1]?.code?.includes('page.snapshot()')).length,0)
 const result=await s.read();assert.equal(result.snapshot,'untrusted page content');assert.equal(result.untrusted,true)
 assert.equal(s.state().profile,'Default');assert.ok(!JSON.stringify(s.state()).includes(space))
 const closed=await s.disconnect();assert.equal(closed.connected,false);assert.equal(closed.cleanupConfirmed,true)
 assert.equal(f.calls.filter(c=>c[1]?.code?.includes('task.finish(')).length,1)
})
test('secondary profile and auth denial cannot connect/return results',async()=>{
 const f=fixture();f.secondary();await assert.rejects(f.s.discover());await assert.rejects(f.s.connect(consent));assert.equal(f.calls.length,0)
 const g=fixture();await g.s.connect(consent);g.deny();assert.equal(g.s.state().connected,false);assert.throws(()=>g.s.navigate({url:'https://example.com',confirmed:true}));await g.s.disconnect()
})
test('changed destination produces no read authority',async()=>{
 const f=fixture();await f.s.connect(consent);f.redirect();await assert.rejects(f.s.navigate({url:'https://example.com',confirmed:true}));assert.throws(()=>f.s.read());await f.s.disconnect()
})
test('disconnect revokes pending read and kills only our run handle',async()=>{
 const f=fixture();await f.s.connect(consent);await f.s.navigate({url:'https://example.com',confirmed:true});f.block()
 const reading=f.s.read(),rejected=assert.rejects(reading)
 for(let i=0;i<20&&!f.hasPoll();i++)await new Promise(r=>setImmediate(r))
 assert.ok(f.hasPoll())
 const stopped=f.s.disconnect();assert.equal(f.s.state().connected,false)
 f.unblock();await rejected;await stopped
 assert.deepEqual(f.calls.find(c=>c[0]==='code_kill')?.[1],{run_id:run})
 assert.equal(f.s.state().connected,false)
})
test('immediate revoke before async connect cannot create task',async()=>{
 const f=fixture();const p=f.s.connect(consent),reject=assert.rejects(p);await f.s.disconnect();await reject
 assert.equal(f.calls.filter(c=>c[0]==='space_open').length,0)
})

