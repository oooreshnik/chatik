const {test}=require('node:test'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {create,track}=require('../main/resources')
test('worker tree is linked to an owned process and removed after exit',{skip:process.platform!=='win32'},async()=>{
 const app={getAppMetrics:()=>[1,2].map(n=>({cpu:{percentCPUUsage:n},memory:{workingSetSize:512}}))}
 const read=create(app)
 assert.throws(()=>read('fake'))
 const child=spawn(process.execPath,['-e',`const c=require('child_process').spawn(process.execPath,['-e','process.stdin.resume()'],{windowsHide:true}); console.log(c.pid);process.stdin.on('end',()=>c.stdin.end());process.stdin.resume();setTimeout(()=>c.stdin.end(),45000).unref()`],{windowsHide:true})
 track(child,'Claude')
 try {
  const pid=Number((await once(child.stdout,'data'))[0])
  const s=await read(true)
  assert.equal(s.ram,1048576);assert.equal(s.trees.length,1)
  const owned=s.trees[0].processes.map(x=>x.pid)
  assert.ok(owned.includes(child.pid)&&owned.includes(pid)&&!owned.includes(process.pid))
  assert.equal(owned.length,new Set(owned).size)
  assert.ok(s.trees[0].ram>0)
  await new Promise(r=>setTimeout(r,2150))
  const second=await read(true);assert.equal(second.cpu,3);assert.ok(Number.isFinite(second.trees[0].cpu))
 }finally{child.stdin.end();await once(child,'close')}
 assert.deepEqual((await create(app)(true)).trees,[])
})
