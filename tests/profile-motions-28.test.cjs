const assert=require('node:assert/strict')
const test=require('node:test')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')

for(const id of ['orbit','forge','spark']){
 test('Profile '+id+' is an offline vector loop with a static first frame',async()=>{
  const data=JSON.parse(readFileSync(join(__dirname,'..','renderer','profile-'+id+'.json'),'utf8'))
  assert.deepEqual([data.w,data.h,data.fr,data.ip,data.op],[512,512,60,0,180])
  assert.equal((data.assets||[]).length,0)
  assert.ok(data.layers.every(layer=>layer.ty===4))
  let motion=false
  function visit(value){
   if(!value||typeof value!=='object')return
   if(value.a===1&&Array.isArray(value.k)){
    const first=value.k[0],last=value.k.at(-1)
    assert.equal(first.t,0)
    assert.ok(last.t<data.op)
    assert.deepEqual(first.s,last.s)
    if(value.k.some(k=>JSON.stringify(k.s)!==JSON.stringify(first.s)))motion=true
   }
   for(const child of Object.values(value))visit(child)
  }
  visit(data.layers)
  assert(motion)
  const {art}=await import('../renderer/profile-stills.mjs')
  assert.match(art[id],/<path /)
  assert.doesNotMatch(art[id],/href=|url\(|on\w+=|<(?!\/?(?:g|path|ellipse|rect|circle)\b)/i)
 })
}
