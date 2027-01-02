'use strict'
// Run only on an isolated candidate unpacked output. This reads artifacts; it
// does not launch the installer, app, native helpers, or any working profile.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const asar=require('@electron/asar'),pkg=require('../package.json'),config=require('../config.json'),contract=require('../main/release-contract'),catalog=require('../main/device-release-catalog-29')
// QA-only selection of a direct project release directory. Never inspect an
// installed app or follow a reparse point outside the verified build.
function releaseOutput(root,manifest,disk){
 const name=process.env.QA_RELEASE_DIR??manifest.build.directories.output
 assert(typeof name==='string'&&/^release-310-preview1(?:-[A-Za-z0-9][A-Za-z0-9._-]{0,80})?$/.test(name),'QA_RELEASE_DIR must be a direct 3.1 release directory name')
 const realRoot=disk.realpathSync.native(root),out=path.join(realRoot,name)
 assert.equal(path.dirname(out),realRoot)
 for(const dir of [out,path.join(out,'win-unpacked'),path.join(out,'win-unpacked','resources')]){
  const st=disk.lstatSync(dir)
  assert(st.isDirectory()&&!st.isSymbolicLink(),'Invalid release directory: '+dir)
  assert.equal(disk.realpathSync.native(dir),dir,'Release path redirects through a link')
 }
 const archive=path.join(out,'win-unpacked','resources','app.asar'),st=disk.lstatSync(archive)
 assert(st.isFile()&&!st.isSymbolicLink()&&disk.realpathSync.native(archive)===archive,'Expected physical release ASAR')
 return out
}
const root=path.resolve(__dirname,'..'),out=releaseOutput(root,pkg,fs),resources=path.join(out,'win-unpacked','resources'),archive=path.join(resources,'app.asar')
const installer=path.join(out,pkg.build.artifactName.replace('${ext}','exe')),sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const file=p=>{const stat=fs.lstatSync(p);assert(stat.isFile()&&!stat.isSymbolicLink(),'Not a regular artifact: '+p);return fs.readFileSync(p)}
assert(contract.verifyBuildIdentity(pkg,config));assert.equal(pkg.version,'3.1.0-preview.1');assert.equal(pkg.build.npmRebuild,false)
const packed=JSON.parse(asar.extractFile(archive,'package.json').toString('utf8'))
assert.equal(packed.version,pkg.version);assert.equal(packed.productName,pkg.build.productName);assert.equal(packed.main,pkg.main)
const payload=a=>asar.listPackage(a).map(p=>p.slice(1)).filter(p=>!asar.statFile(a,p).files)
const files=payload(archive),deps=files.filter(p=>p.startsWith('node_modules'+path.sep)).sort()
assert.deepEqual(files.filter(p=>!deps.includes(p)).sort(),pkg.build.files.map(p=>path.normalize(p)).sort(),'Unexpected ASAR payload')
assert.deepEqual(files.filter(p=>asar.statFile(archive,p).unpacked),[path.normalize('main/voice-worker.js')])
for(const p of deps){
 const data=asar.extractFile(archive,p),source=file(path.join(root,p))
 if(path.basename(p)==='package.json'){
  const a=JSON.parse(data),b=JSON.parse(source);assert.equal(a.name,b.name);assert.equal(a.version,b.version)
 }else assert.equal(sha(data),sha(source),p)
}
const previous=process.env.QA_PREVIOUS_ASAR
if(previous){
 assert.equal(sha(file(previous)),'f6aff463176a35e4d22992887b7e1377a11c4ef39c6fb2fa13374737199efa71')
 assert.deepEqual(payload(previous).filter(p=>p.startsWith('node_modules'+path.sep)).sort(),deps)
 for(const p of deps)assert.equal(sha(asar.extractFile(archive,p)),sha(asar.extractFile(previous,p)),p)
}
let exact=0
for(const rel of pkg.build.files){
 // electron-builder rewrites package.json with extraMetadata and prunes fields.
 if(rel==='package.json')continue
 assert(!rel.includes('*'),'Unexpected allowlist wildcard: '+rel)
 assert.equal(sha(asar.extractFile(archive,path.normalize(rel))),sha(file(path.join(root,rel))),'Packed content differs from final candidate: '+rel);exact++
}
assert.equal(sha(file(path.join(resources,'ChatikDeviceStageNative.exe'))),catalog.helperSha256)
assert.equal(fs.statSync(path.join(resources,'ChatikDeviceStageNative.exe')).size,catalog.helperBytes)
for(const r of ['resource-tree.exe','github-mcp.cjs','subagent-mcp.cjs','pty/prebuilds/win32-x64/pty.node'])assert(fs.statSync(path.join(resources,r)).isFile(),'Missing resource '+r)
const exe=file(installer);assert(exe.subarray(0,2).equals(Buffer.from('MZ')),'Invalid PE signature')
const offset=exe.readUInt32LE(60);assert(offset>=64&&offset+24<=exe.length&&exe.subarray(offset,offset+4).equals(Buffer.from('50450000','hex')),'Invalid PE header')
console.log(JSON.stringify({version:pkg.version,buildVersion:pkg.build.buildVersion,identity:contract.APP_ID,lineage:contract.LINEAGE,totalFiles:files.length,dependencies:deps.length,comparedToPreview2:!!previous,allowlistEntries:pkg.build.files.length,exactPayloadFiles:exact,asar:{path:archive,bytes:fs.statSync(archive).size,sha256:sha(file(archive))},installer:{path:installer,bytes:exe.length,sha256:sha(exe)},nativeHelperSha256:catalog.helperSha256,disclaimer:'Artifact and ASAR verification only; no install or live account/hardware tested'},null,2))
