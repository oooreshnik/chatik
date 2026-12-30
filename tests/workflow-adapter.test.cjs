const {verifyArtifact,createDispatch}=require('../main/workflow-adapter')
const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path')
;(async()=>{
 const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'chatik-workflow-')))
 const source=path.join(root,'first.txt')
 try{
  fs.writeFileSync(source,'original')
  const artifact=verifyArtifact(root,'first.txt');assert.equal(artifact.bytes,8);assert.match(artifact.sha256,/^[a-f0-9]{64}$/)
  assert.throws(()=>verifyArtifact(root,'../first.txt'));assert.throws(()=>verifyArtifact(root,'./first.txt'));assert.throws(()=>verifyArtifact(root,'C:/first.txt'))
  fs.linkSync(source,path.join(root,'hard.txt'));assert.throws(()=>verifyArtifact(root,'first.txt'));fs.unlinkSync(path.join(root,'hard.txt'))
  const ref={root,profile:'primary',projectId:'project',chatId:'chat',identity:'account',stamp:'scope',inputs:[artifact]}
  let proof={identity:'account'},actual={...ref,authorized:true,busy:false},sent=0
  const send=createDispatch({snapshot:async()=>proof,scope:()=>actual,send:()=>++sent})
  await send(ref);assert.equal(sent,1)
  proof={identity:'other'};await assert.rejects(send(ref));proof={identity:'account'}
  actual.busy=true;await assert.rejects(send(ref));actual.busy=false
  fs.writeFileSync(source,'modified');await assert.rejects(send(ref));assert.equal(sent,1)
  console.log('workflow adapter: path, hardlink, identity, busy, changed input guards passed')
 }finally{for(const n of fs.readdirSync(root))fs.unlinkSync(path.join(root,n));fs.rmdirSync(root)}
})().catch(e=>{console.error(e);process.exitCode=1})
