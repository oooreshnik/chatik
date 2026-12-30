'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const dir=path.join(__dirname,'../renderer/mode-heroes'),bytes=f=>fs.readFileSync(path.join(dir,f)),sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const manifest=JSON.parse(bytes('manifest.original.json')),integrity=JSON.parse(bytes('integrity.json'))
test('all 30 exact vector source assets, local rendered PNGs and catalog IDs match source manifest',()=>{
 assert.equal(manifest.records.length,30);assert.equal(integrity.entries.length,30);assert.equal(sha(bytes('manifest.original.json')),integrity.originalManifestSha256)
 const mode=require('../main/mode-catalog'),publicIds=mode.publicCatalog({neuroofficeEnabled:true}).modes.map(m=>m.id).sort()
 assert.deepEqual(integrity.entries.map(x=>x.id).sort(),publicIds)
 const source=new Map(manifest.records.map(x=>[x.id,x]))
 for(const row of integrity.entries){
  const m=source.get(row.id),a=bytes(row.animation),p=bytes(row.preview),v=JSON.parse(a)
  assert.equal(row.animation,'mode-'+row.id+'-hero.json');assert.equal(row.preview,'mode-'+row.id+'-hero-preview.png')
  assert.equal(sha(a),m.sha256);assert.equal(sha(a),row.sha256);assert.equal(a.length,row.bytes);assert.equal(sha(p),row.previewSha256);assert.equal(p.length,row.previewBytes)
  assert.deepEqual([v.w,v.h,v.fr,v.ip,v.op],[512,512,60,0,180]);assert.equal(v.assets?.length??0,0);assert(v.layers.every(x=>x.ty===4))
  assert.equal(p.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(p.subarray(12,16).toString(),'IHDR');assert.deepEqual([p.readUInt32BE(16),p.readUInt32BE(20)],[512,512])
  assert(row.poster>=0&&row.poster<180)
 }
 const loader=fs.readFileSync(path.join(dir,'../mode-heroes-loader.mjs'),'utf8'),ids=[...loader.matchAll(/"([a-z0-9-]+)":\(\)=>import\('\.\/mode-heroes\/mode-([a-z0-9-]+)-hero\.json'\)/g)]
 assert.equal(ids.length,30);assert(ids.every(m=>m[1]===m[2]));assert.deepEqual(ids.map(m=>m[1]).sort(),publicIds)
})
test('art does not change integrated selection or expose internal mode',()=>{
 const mode=require('../main/mode-catalog'),external=mode.publicCatalog({neuroofficeEnabled:false}).modes,internal=mode.publicCatalog({neuroofficeEnabled:true}).modes
 assert.equal(external.length,29);assert.equal(internal.length,30)
 assert.equal(external.filter(m=>m.selectable===true).length,29)
 assert.equal(internal.filter(m=>m.selectable===true).length,30)
 assert.equal(external.some(m=>m.id==='neurooffice'),false)
})
