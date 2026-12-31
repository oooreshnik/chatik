const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process')
const {createWorktreeService}=require('../main/worktree-service.js')
const S={profileId:'fixture',projectId:'source',chatId:'test'}
const git=(p,...args)=>execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-C',p,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
function fixture(t){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-worktree-fixture-')),src=path.join(tmp,'source'),home=path.join(tmp,'home')
 fs.mkdirSync(src);fs.mkdirSync(home);git(src,'init','-b','main');fs.writeFileSync(path.join(src,'main.txt'),'base');fs.writeFileSync(path.join(src,'.gitignore'),'secret.txt\n');git(src,'add','.');git(src,'commit','-m','base')
 t.after(()=>{const root=fs.realpathSync(os.tmpdir()),target=fs.realpathSync(tmp);if(path.dirname(target)===root&&path.basename(target).startsWith('chatik-worktree-fixture-'))fs.rmSync(target,{recursive:true,force:true})})
 return {src,home,head:git(src,'rev-parse','HEAD')}
}
test('dirty originals untouched, explicit confirmation and independent worktrees',async t=>{
 const {src,home,head}=fixture(t),s=createWorktreeService({home})
 fs.writeFileSync(path.join(src,'main.txt'),'dirty');fs.writeFileSync(path.join(src,'extra.txt'),'untracked');fs.writeFileSync(path.join(src,'secret.txt'),'ignored')
 const a=await s.prepare(src,S);assert.equal(a.head,head);assert.equal(a.tracked,1);assert.equal(a.untracked,1);assert.equal(a.dirty,true)
 await assert.rejects(s.create({token:a.token,scope:S,confirmed:false}))
 await assert.rejects(s.create({token:a.token,scope:S,confirmed:true}))
 const b=await s.prepare(src,S);await assert.rejects(s.create({token:b.token,scope:{...S,projectId:'other'},confirmed:true,acceptDirty:true}))
 const creating=s.create({token:b.token,scope:S,confirmed:true,acceptDirty:true})
 assert.equal(s.isPending(),true);assert.equal(s.isPending(src),true);assert.equal(s.isPending(home),false)
 const copy=await creating;assert.equal(s.isPending(),false)
 assert.equal(fs.readFileSync(path.join(copy.root,'main.txt'),'utf8'),'base');assert.equal(fs.existsSync(path.join(copy.root,'extra.txt')),false);assert.equal(fs.existsSync(path.join(copy.root,'secret.txt')),false)
 assert.equal(fs.readFileSync(path.join(src,'main.txt'),'utf8'),'dirty');assert.equal(git(src,'rev-parse','HEAD'),head)
 await assert.rejects(s.create({token:b.token,scope:S,confirmed:true,acceptDirty:true}))
 const c=await s.prepare(src,S),copy2=await s.create({token:c.token,scope:S,confirmed:true,acceptDirty:true});assert.notEqual(copy.root,copy2.root)
 assert.equal((await s.inspect(copy,S)).copy.head,head)
})
test('changed source and expired capabilities fail',async t=>{
 const {src,home}=fixture(t);let now=1;const s=createWorktreeService({home,now:()=>now,ttl:10})
 const a=await s.prepare(src,S);fs.writeFileSync(path.join(src,'new.txt'),'change')
 await assert.rejects(s.create({token:a.token,scope:S,confirmed:true,acceptDirty:true}))
 const b=await s.prepare(src,S);now=12
 await assert.rejects(s.create({token:b.token,scope:S,confirmed:true,acceptDirty:true}))
})
test('fast-forward only on fresh explicit approval; no implicit commit',async t=>{
 const {src,home,head}=fixture(t);let busy=false;const s=createWorktreeService({home,isBusy:()=>busy,allowMerge:()=>true})
 const a=await s.prepare(src,S),record=await s.create({token:a.token,scope:S,confirmed:true})
 fs.writeFileSync(path.join(record.root,'main.txt'),'changed')
 assert.equal((await s.mergePreview(record,S)).canMerge,false)
 git(record.root,'add','main.txt');git(record.root,'commit','-m','worktree')
 busy=true;assert.equal((await s.mergePreview(record,S)).canMerge,false);busy=false
 const p=await s.mergePreview(record,S);assert.equal(p.canMerge,true);assert.equal(p.commits,1);assert.match(p.diff,/main.txt/)
 await assert.rejects(s.merge({record,scope:S,token:p.token,confirmed:false}));assert.equal(git(src,'rev-parse','HEAD'),head)
 const merging=s.merge({record,scope:S,token:p.token,confirmed:true})
 assert.equal(s.isPending(src),true);assert.equal(s.isPending(record.root),true)
 const m=await merging;assert.equal(s.isPending(),false);assert.equal(m.merged,true);assert.equal(fs.readFileSync(path.join(src,'main.txt'),'utf8'),'changed');assert.equal(fs.existsSync(record.root),true)
 await assert.rejects(s.merge({record,scope:S,token:p.token,confirmed:true}))
})
test('diverged source cannot merge and detached source cannot branch',async t=>{
 const {src,home,head}=fixture(t);const s=createWorktreeService({home,allowMerge:()=>true})
 const a=await s.prepare(src,S),record=await s.create({token:a.token,scope:S,confirmed:true})
 fs.writeFileSync(path.join(record.root,'copy.txt'),'copy');git(record.root,'add','.');git(record.root,'commit','-m','copy')
 fs.writeFileSync(path.join(src,'src.txt'),'source');git(src,'add','.');git(src,'commit','-m','source')
 assert.equal((await s.mergePreview(record,S)).canMerge,false)
 git(src,'checkout','--detach',head);await assert.rejects(s.prepare(src,S))
})

test('release merge disabled, and mock opt-in cannot overwrite ignored local files',async t=>{
 const {src,home,head}=fixture(t),s=createWorktreeService({home,allowMerge:()=>true})
 const a=await s.prepare(src,S),record=await s.create({token:a.token,scope:S,confirmed:true})
 fs.writeFileSync(path.join(src,'secret.txt'),'local only')
 fs.writeFileSync(path.join(record.root,'secret.txt'),'branch committed')
 git(record.root,'add','-f','secret.txt');git(record.root,'commit','-m','ignored collision')
 const release=createWorktreeService({home})
 assert.equal((await release.mergePreview(record,S)).canMerge,false)
 await assert.rejects(release.merge({record,scope:S,token:'invalid',confirmed:true}))
 const p=await s.mergePreview(record,S);assert.equal(p.canMerge,true)
 await assert.rejects(s.merge({record,scope:S,token:p.token,confirmed:true}))
 assert.equal(fs.readFileSync(path.join(src,'secret.txt'),'utf8'),'local only')
 assert.equal(git(src,'rev-parse','HEAD'),head)
})
test('revocation after consumed token blocks creation; partial clone is refused',async t=>{
 const {src,home,head}=fixture(t);let current=true;const s=createWorktreeService({home,isCurrent:()=>current})
 const a=await s.prepare(src,S),creating=s.create({token:a.token,scope:S,confirmed:true});s.clear()
 await assert.rejects(creating);assert.equal(git(src,'rev-parse','HEAD'),head)
 assert.equal(git(src,'worktree','list','--porcelain').split('\n').filter(x=>x.startsWith('worktree ')).length,1)
 const b=await s.prepare(src,S);current=false
 await assert.rejects(s.create({token:b.token,scope:S,confirmed:true}))
 git(src,'config','remote.fixture.promisor','true')
 await assert.rejects(s.prepare(src,S))
})

test('two writers from one base retain divergent edits and report same-path review',async t=>{
 const {src,home,head}=fixture(t),s=createWorktreeService({home})
 const fork=async chatId=>{
  const scope={...S,chatId},p=await s.prepare(src,scope)
  return s.create({scope,token:p.token,confirmed:true,acceptDirty:true})
 }
 fs.writeFileSync(path.join(src,'main.txt'),'unsaved owner data')
 const one=await fork('one'),two=await fork('two')
 for(const record of [one,two]){
  assert.equal(record.baseHead,head)
  fs.writeFileSync(path.join(record.root,'main.txt'),record.scope.chatId)
  const report=await s.mergePreview(record,record.scope)
  assert.equal(report.canMerge,false);assert.deepEqual(report.conflicts,['main.txt'])
  assert.match(report.diff,/main\.txt/)
 }
 assert.equal(fs.readFileSync(path.join(src,'main.txt'),'utf8'),'unsaved owner data')
 assert.equal(fs.readFileSync(path.join(one.root,'main.txt'),'utf8'),'one')
 assert.equal(fs.readFileSync(path.join(two.root,'main.txt'),'utf8'),'two')
})
