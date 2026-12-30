const fs=require('fs'),path=require('path'),crypto=require('crypto')
const MAX=32*1024*1024
function verifyArtifact(root,relative){
 if(typeof relative!=='string'||!relative||relative.includes('\\')||relative.includes(':')||/[\0\r\n]/.test(relative)||relative.split('/').some(s=>!s||s==='.'||s==='..'||s.toLowerCase()==='.git'))throw Error('Invalid artifact path')
 const canon=fs.realpathSync.native(root)
 if(path.resolve(canon).toLowerCase()!==path.resolve(root).toLowerCase())throw Error('Project root changed')
 let file=root
 for(const part of relative.split('/')){
  file=path.join(file,part)
  if(fs.lstatSync(file).isSymbolicLink())throw Error('Linked artifact')
 }
 const resolved=fs.realpathSync.native(file),rel=path.relative(canon,resolved).split(path.sep).join('/')
 if(rel!==relative)throw Error('Artifact alias')
 const fd=fs.openSync(resolved,'r')
 try{
  const before=fs.fstatSync(fd)
  if(!before.isFile()||before.nlink!==1||before.size>MAX)throw Error('Artifact unavailable or too large')
  const h=crypto.createHash('sha256'),buf=Buffer.alloc(64*1024)
  let n,total=0
  while((n=fs.readSync(fd,buf,0,buf.length,null))>0){total+=n;if(total>MAX)throw Error('Artifact size changed');h.update(buf.subarray(0,n))}
  const after=fs.fstatSync(fd),named=fs.statSync(resolved)
  if(total!==before.size||before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs||named.ino!==before.ino||named.dev!==before.dev||named.nlink!==1||fs.realpathSync.native(file)!==resolved)throw Error('Artifact changed')
  return {path:relative,sha256:h.digest('hex'),bytes:total}
 }finally{fs.closeSync(fd)}
}
function createDispatch({snapshot,scope,send,verify=verifyArtifact}){
 return async ref=>{
  const proof=await snapshot(),actual=scope(ref)
  if(proof.identity!==ref.identity||actual.profile!==ref.profile||actual.projectId!==ref.projectId||actual.chatId!==ref.chatId||actual.root!==ref.root||actual.stamp!==ref.stamp||actual.busy||actual.authorized!==true)throw Error('Workflow context changed')
  for(const entry of ref.inputs){const current=verify(ref.root,entry.path);if(current.sha256!==entry.sha256||current.bytes!==entry.bytes)throw Error('Workflow input changed')}
  return send(ref)
 }
}
module.exports={verifyArtifact,createDispatch}
