const test=require('node:test'),assert=require('node:assert/strict')
const p={head:'a'.repeat(40),root:'C:\\fixture',branch:'main',dirty:true,tracked:2,untracked:1,token:'aabbccdd-1111-4444-8888-0123456789ab'}
test('branch confirmation is explicit, shows original commit and dirty warning',async()=>{
 const {confirmBranch}=await import('../renderer/worktree-view.mjs')
 assert.equal(await confirmBranch(p,async()=>false),null)
 const out=await confirmBranch(p,async(title,message,accept)=>{assert.match(message,/a{40}/);assert.match(message,/2, новые/);assert.match(message,/Они останутся/);assert.match(accept,/из HEAD/);return true})
 assert.deepEqual(out,{worktreeToken:p.token,worktreeConfirmed:true,worktreeAcceptDirty:true})
 assert.equal((await confirmBranch({...p,dirty:false},async()=>true)).worktreeAcceptDirty,false)
 await assert.rejects(confirmBranch({...p,head:'fake'},async()=>true))
})
test('merge confirmation displays pinned destination and refuses ineligible preview',async()=>{
 const {confirmMerge}=await import('../renderer/worktree-view.mjs')
 const preview={canMerge:true,token:p.token,source:p,copy:{head:'b'.repeat(40)},diff:'file.txt',commits:1}
 assert.equal(await confirmMerge({...preview,canMerge:false},async()=>{throw Error('must not ask')}),null)
 assert.equal(await confirmMerge(preview,async()=>false),null)
 assert.deepEqual(await confirmMerge(preview,async(title,message)=>{assert.match(message,/b{40}/);assert.match(message,/file.txt/);return true}),{token:p.token,confirmed:true})
})
