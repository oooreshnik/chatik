'use strict'
// Ensure package allowlist cannot silently drop a new executable main-process
// module. This is a static closure check, not an ASAR/installer verification.
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {createRequire}=require('node:module')
const repo=path.resolve(__dirname,'..'),pkg=require('../package.json')
const relative=p=>path.relative(repo,p).split(path.sep).join('/')
test('all packaged main modules include their statically required local dependencies',t=>{
 const allowed=new Set(pkg.build.files.map(x=>x.replaceAll('\\','/'))),issues=[]
 let count=0
 for(const f of allowed){
  if(!f.startsWith('main/')||!f.endsWith('.js'))continue
  const file=path.join(repo,f);assert(fs.existsSync(file),'missing allowlisted '+f)
  const req=createRequire(file),source=fs.readFileSync(file,'utf8')
  for(const match of source.matchAll(/\brequire\(\s*(['"])(\.[^'"]+)\1\s*\)/g)){
   let resolved
   try{resolved=relative(req.resolve(match[2]))}catch{issues.push(f+' -> '+match[2]+' unresolved');continue}
   count++
   if(!allowed.has(resolved))issues.push(f+' -> omitted '+resolved)
  }
 }
 assert(count>=200,'expected substantial actual main-process dependency closure')
 assert.deepEqual(issues,[]);t.diagnostic(count+' local require edges covered by explicit build.files')
})
