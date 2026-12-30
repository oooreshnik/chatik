'use strict'
const {test}=require('node:test'),a=require('assert/strict'),crypto=require('crypto'),fs=require('fs'),os=require('os'),path=require('path')
const {payload,verifyUpdateManifest,verifyInstallerFile}=require('../main/update-manifest')
test('signed version, HTTPS origin, hash; tamper and downgrade reject',async()=>{
 const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519'),key=publicKey.export({type:'spki',format:'pem'}),bytes=Buffer.alloc(1536,7)
 const m={schemaVersion:1,channel:'stable',version:'2.0.1',url:'https://example.invalid/releases/2.0.1/Chatik-Setup-2.0.1.exe',bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),createdAt:Date.now()};m.signature=crypto.sign(null,Buffer.from(payload(m)),privateKey).toString('base64')
 const opts={publicKey:key,allowedOrigin:'https://example.invalid',currentVersion:'2.0.0'}
 const v=verifyUpdateManifest(m,opts);a.equal(v.verified,true)
 a.throws(()=>verifyUpdateManifest({...m,bytes:1024},opts),/Подпись/)
 a.throws(()=>verifyUpdateManifest(m,{...opts,currentVersion:'2.0.1'}),/новее/)
 a.throws(()=>verifyUpdateManifest({...m,url:'https://evil.invalid/releases/Chatik-Setup-2.0.1.exe'},opts),/адрес/)
 const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-manifest-fixture-')),file=path.join(home,'fixture.exe')
 try{fs.writeFileSync(file,bytes);a.equal((await verifyInstallerFile(home,file,v)).ok,true);fs.writeFileSync(file,Buffer.alloc(1536,9));await a.rejects(verifyInstallerFile(home,file,v),/сумма|изменил/)}
 finally{fs.rmSync(home,{recursive:true,force:true})}
})
