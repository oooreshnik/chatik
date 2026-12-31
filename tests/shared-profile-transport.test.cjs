'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process')
const modulePath=require.resolve('../main/shared-profile-transport'),{createSharedTransportSafe}=require(modulePath),{createRootLease}=require('../main/profile-command-broker')
function fixture(t,prefix='chatik-shared-transport-'){const tmp=fs.realpathSync.native(os.tmpdir()),root=fs.mkdtempSync(path.join(tmp,prefix));t.after(()=>{const q=fs.realpathSync.native(root);if(path.dirname(q)===tmp&&path.basename(q).startsWith(prefix))fs.rmSync(q,{recursive:true,force:true})});return root}
function mockNative(mark='user-a'){return {protect:b=>Buffer.concat([Buffer.from(mark+':'),b]),unprotect:b=>{const prefix=Buffer.from(mark+':');if(!b.subarray(0,prefix.length).equals(prefix))throw Error('wrong user');return Buffer.from(b.subarray(prefix.length))},aclInit(){},aclDir(){},aclFile(){}}}
test('real Windows DPAPI key, separate Node processes decrypt the same synthetic transport ciphertext',{skip:process.platform!=='win32'},t=>{
 const root=fixture(t,'Чатик Preview 2.3 · 漢字 🚀-'),s=createSharedTransportSafe({base:root}),sealed=s.encryptString('synthetic cross-process message')
 assert(!sealed.includes(Buffer.from('synthetic cross-process message')))
 const child=execFileSync(process.execPath,['-e',"const fs=require('fs');const s=require(process.env.MODULE).createSharedTransportSafe({base:process.env.FIXTURE});process.stdout.write(s.decryptString(Buffer.from(fs.readFileSync(0,'utf8'),'base64')))"],{input:sealed.toString('base64'),encoding:'utf8',env:{...process.env,MODULE:modulePath,FIXTURE:root},windowsHide:true,timeout:60000})
 assert.equal(child,'synthetic cross-process message')
 const bad=Buffer.from(sealed);bad[bad.length-1]^=1;assert.throws(()=>s.decryptString(bad))
})
test('wrong-user mock, ACL denial and changed protected key fail closed without replacement',t=>{
 const root=fixture(t),good=createSharedTransportSafe({base:root,native:mockNative()}),keyFile=path.join(root,'profile-transport-key-v1','transport.dpapi'),original=fs.readFileSync(keyFile)
 assert.equal(good.decryptString(good.encryptString('fixture')),'fixture')
 delete require.cache[modulePath];const fresh=require(modulePath).createSharedTransportSafe
 assert.throws(()=>fresh({base:root,native:mockNative('wrong-user')}),/wrong user/)
 assert.deepEqual(fs.readFileSync(keyFile),original)
 const deny={...mockNative(),aclFile(){throw Error('ACL denied')}}
 assert.throws(()=>fresh({base:root,native:deny}),/ACL denied/)
 fs.writeFileSync(keyFile,Buffer.from('invalid key'));assert.throws(()=>createSharedTransportSafe({base:root,native:mockNative()}),/changed/);assert.equal(fs.readFileSync(keyFile,'utf8'),'invalid key')
})
function fakeSafe(tag){return {isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(tag+':'+s),decryptString:b=>{const s=b.toString();if(!s.startsWith(tag+':'))throw Error('wrong transport');return s.slice(tag.length+1)}}}
test('legacy root ledger migrates only proven empty, nonempty or unreadable stays byte-identical',t=>{
 const root=fixture(t),work=path.join(root,'project'),shared=path.join(root,'profile-root-lease-v1'),ledger=path.join(shared,'leases.bin');fs.mkdirSync(work);fs.mkdirSync(shared)
 const local=fakeSafe('local'),wire=fakeSafe('shared'),make=()=>createRootLease({base:root,safe:local,transportSafe:wire,profileId:'primary',authorized:()=>true})
 fs.writeFileSync(ledger,local.encryptString(JSON.stringify({version:1,leases:[]})))
 const release=make()({canonicalRoot:work,profileId:'primary',kind:'fixture',readonly:false});release()
 assert.deepEqual(JSON.parse(wire.decryptString(fs.readFileSync(ledger))).leases,[])
 const occupied=local.encryptString(JSON.stringify({version:1,leases:[{leaseId:crypto.randomUUID(),profileId:'primary',root:work,readonly:false,createdAt:Date.now()}]}))
 fs.writeFileSync(ledger,occupied);assert.throws(()=>make()({canonicalRoot:work,profileId:'primary',kind:'fixture',readonly:false}),e=>e.code==='LEASE_UNAVAILABLE');assert.deepEqual(fs.readFileSync(ledger),occupied)
 const unknown=Buffer.from('unreadable');fs.writeFileSync(ledger,unknown);assert.throws(()=>make()({canonicalRoot:work,profileId:'primary',kind:'fixture',readonly:false}),e=>e.code==='LEASE_UNAVAILABLE'&&e.reason==='lease-uncertain');assert.deepEqual(fs.readFileSync(ledger),unknown)
})
test('bootstrap, unsafe paths and key hardlinks fail closed without leaking paths or replacing files',t=>{
 const base=fixture(t),project=path.join(base,'private-project')
 fs.mkdirSync(project)
 const open=createRootLease({base,safe:{isEncryptionAvailable:()=>false},profileId:'primary',authorized:()=>true})
 const acquire=canonicalRoot=>open({canonicalRoot,profileId:'primary',readonly:false})
 assert.throws(()=>acquire(project),e=>e.reason==='lease-bootstrap'&&!e.message.includes(base))
 assert.throws(()=>acquire(project+path.sep+'..'),e=>e.reason==='lease-root')
 createSharedTransportSafe({base,native:mockNative()})
 const keyFile=path.join(base,'profile-transport-key-v1','transport.dpapi')
 const original=fs.readFileSync(keyFile)
 fs.linkSync(keyFile,path.join(base,'second-link'))
 assert.throws(()=>createSharedTransportSafe({base,native:mockNative()}),/Unsafe transport key file/)
 assert(fs.readFileSync(keyFile).equals(original))
 assert(!fs.existsSync(path.join(base,'profile-root-lease-v1','leases.bin')))
})
