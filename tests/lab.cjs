'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {potential,plan,changes,commit,createLab}=require('../main/lab')
const home=fs.realpathSync.native(os.tmpdir())
function fixture(t){
 const root=fs.mkdtempSync(path.join(home,'nd-copies-'))
 t.after(()=>{if(path.dirname(root)===home&&path.basename(root).startsWith('nd-copies-'))fs.rmSync(root,{recursive:true,force:true})})
 fs.writeFileSync(path.join(root,'a.txt'),'\ufeffA\r\nA')
 fs.writeFileSync(path.join(root,'b.txt'),'B')
 return root
}
const req={kind:'literal',find:'A',replace:'X'}
test('source scope and size limits',t=>{
 const root=fixture(t)
 for(const rel of ['.env','../a.txt','.git/example.txt','a.txt:hidden.txt','secret.js','token.txt','private.key','x\\a.txt','dist/x.js','passwords.md','node_modules/a.js','/.hidden/ok.html'])assert(!potential(rel),rel)
 assert.throws(()=>plan(root,['a.txt','a.txt'],req))
 fs.writeFileSync(path.join(root,'large.md'),'x'.repeat(98000))
 assert.throws(()=>plan(root,['large.md'],req))
 fs.writeFileSync(path.join(root,'bin.txt'),Buffer.from([0,5]))
 assert.throws(()=>plan(root,['bin.txt'],req))
 fs.linkSync(path.join(root,'a.txt'),path.join(root,'copy.txt'))
 assert.throws(()=>plan(root,['copy.txt'],req))
})
test('AI prompt rejects obvious secrets and excludes unselected files',t=>{
 const root=fixture(t),r={kind:'claude',task:'test'}
 fs.writeFileSync(path.join(root,'b.txt'),'password = "example-test-only"')
 assert.throws(()=>plan(root,['b.txt'],r),/секрет/)
 assert(!plan(root,['a.txt'],r).prompt.includes('example-test-only'))
})
test('BOM, CRLF and selective commit',t=>{
 const root=fixture(t)
 const draft=plan(root,['a.txt','b.txt'],req)
 changes(draft,{next:['X\nX','Y']})
 let saved
 commit(root,[draft.list[0]],list=>saved=list)
 assert.equal(saved.length,1)
 assert.equal(fs.readFileSync(path.join(root,'a.txt'),'utf8'),'\ufeffX\r\nX')
 assert.equal(fs.readFileSync(path.join(root,'b.txt'),'utf8'),'B')
})
test('a conflict in the second file blocks all writes',t=>{
 const root=fixture(t),draft=plan(root,['a.txt','b.txt'],req)
 changes(draft,{next:['Y','Z']})
 fs.writeFileSync(path.join(root,'b.txt'),'external')
 assert.throws(()=>commit(root,draft.list,()=>assert.fail()),/Конфликт/)
 assert.equal(fs.readFileSync(path.join(root,'a.txt'),'utf8'),'\ufeffA\r\nA')
})
test('failed journal and failed second write leave originals intact',t=>{
 const root=fixture(t),draft=plan(root,['a.txt','b.txt'],req)
 changes(draft,{next:['Y','Z']})
 assert.throws(()=>commit(root,draft.list,()=>{throw Error('journal')}),/journal/)
 const rename=fs.renameSync
 try{
  fs.renameSync=(a,b)=>{if(path.basename(b)==='b.txt')throw Error('file busy');return rename(a,b)}
  assert.throws(()=>commit(root,draft.list,()=>{}),/file busy/)
 }finally{fs.renameSync=rename}
 assert.equal(fs.readFileSync(path.join(root,'a.txt'),'utf8'),'\ufeffA\r\nA')
 assert.equal(fs.readFileSync(path.join(root,'b.txt'),'utf8'),'B')
})
test('expired, cancelled or stale proposal cannot write',async t=>{
 const root=fixture(t)
 let active=true
 const lab=createLab({authorized:()=>active,rootNow:()=>root,core:async()=>({next:['x']})})
 const gen=()=>lab.handle(root,'lab:prepare',{...req,paths:['a.txt']})
 const old=await gen()
 const cur=await gen()
 await assert.rejects(lab.handle(root,'lab:run',old))
 await lab.handle(root,'lab:run',cur)
 await assert.rejects(lab.handle(root,'lab:apply',{...cur,paths:['b.txt']}))
 lab.reset()
 await assert.rejects(lab.handle(root,'lab:apply',{...cur,paths:['a.txt']}))
 const after=await gen()
 active=false
 await assert.rejects(lab.handle(root,'lab:run',after))
})

