'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {fork}=require('node:child_process'),{once}=require('node:events')
const {createRootLease}=require('../main/profile-command-broker')
const {createSharedTransportSafe}=require('../main/shared-profile-transport')
const {randomUUID}=require('node:crypto')

// Each worker has its own process cache. No keys or encrypted records in IPC.
// The local cipher is never needed for a fresh or valid shared ledger.
const safe={isEncryptionAvailable:()=>true,decryptString(){throw Error('unexpected legacy fallback')}}
if(process.argv[2]==='lease-worker'){
 const [, , ,base,profileId,canonicalRoot,blocked]=process.argv
 const acquire=createRootLease({base,safe,profileId,authorized:()=>true})
 const open=root=>acquire({canonicalRoot:root,profileId,readonly:false,kind:'send'})
 let release
 process.on('message',op=>{
  try{
   if(op==='start'){release=open(canonicalRoot);process.send('held')}
   if(op==='check'){
    assert.throws(()=>open(blocked),e=>e.code==='ROOT_OVERLAP'&&e.reason==='root-overlap')
    process.send('blocked')
   }
   if(op==='finish'){release();release();process.disconnect()}
  }catch(e){process.send(e.reason||'worker-failed');process.exitCode=1;process.disconnect()}
 })
 process.send('ready')
}else{
 test('Windows: simultaneous Unicode bootstrap, disjoint writers, overlapping roots, restart and key reuse',
 {skip:process.platform!=='win32',timeout:120000},async t=>{
  const tmp=fs.realpathSync.native(os.tmpdir()),prefix='Чатик Preview 2.3 lease-test-'
  const base=fs.mkdtempSync(path.join(tmp,prefix))
  const key=path.join(base,'profile-transport-key-v1','transport.dpapi')
  const store=path.join(base,'profile-root-lease-v1'),ledger=path.join(store,'leases.bin')
  fs.mkdirSync(store) // interrupted HF3 bootstrap, no key yet
  const a=path.join(base,'Проект А'),b=path.join(base,'Второй проект 🌍'),nested=path.join(a,'папка')
  fs.mkdirSync(nested,{recursive:true});fs.mkdirSync(b)
  const id=randomUUID(),children=new Set()
  t.after(async()=>{
   for(const c of children)if(c.exitCode===null&&c.signalCode===null){const closed=once(c,'close');c.kill();await closed}
   const root=fs.realpathSync.native(base)
   if(root===base&&path.dirname(root)===tmp&&path.basename(root).startsWith(prefix))fs.rmSync(root,{recursive:true,force:true})
  })
  async function launch(profileId,root,blocked){
   const c=fork(__filename,['lease-worker',base,profileId,root,blocked],{windowsHide:true,execArgv:[],stdio:['ignore','ignore','ignore','ipc']})
   children.add(c)
   assert.equal((await once(c,'message'))[0],'ready')
   return async(op,expected)=>{
    const result=once(c,op==='finish'?'exit':'message')
    c.send(op)
    const [value]=await result
    assert.equal(value,expected)
   }
  }
  const [first,second]=await Promise.all([launch('primary',a,b),launch(id,b,nested)])
  await Promise.all([first('start','held'),second('start','held')])
  await Promise.all([first('check','blocked'),second('check','blocked')])
  const blob=fs.readFileSync(key),wire=createSharedTransportSafe({base})
  const leases=()=>JSON.parse(wire.decryptString(fs.readFileSync(ledger))).leases
  assert.equal(leases().length,2)
  assert(!fs.readFileSync(ledger).includes(Buffer.from(base)))
  await Promise.all([first('finish',0),second('finish',0)])
  assert.deepEqual(leases(),[])
  const restart=await launch(id,b,a)
  await restart('start','held')
  assert.equal(leases()[0].root,b)
  await restart('finish',0)
  assert.deepEqual(leases(),[])
  assert(fs.readFileSync(key).equals(blob))
  assert.equal(fs.statSync(key).nlink,1)
  assert.deepEqual(fs.readdirSync(path.dirname(key)),['transport.dpapi'])
 })
}
