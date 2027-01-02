'use strict'
// Run only on an isolated candidate unpacked output. This reads artifacts; it
// does not launch the installer, app, native helpers, or any working profile.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const asar=require('@electron/asar'),pkg=require('../package.json'),config=require('../config.json'),contract=require('../main/release-contract'),catalog=require('../main/device-release-catalog-29')
const root=path.resolve(__dirname,'..'),out=path.resolve(root,pkg.build.directories.output),resources=path.join(out,'win-unpacked','resources'),archive=path.join(resources,'app.asar')
const installer=path.join(out,pkg.build.artifactName.replace('${ext}','exe')),sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const file=p=>{const stat=fs.lstatSync(p);assert(stat.isFile()&&!stat.isSymbolicLink(),'Not a regular artifact: '+p);return fs.readFileSync(p)}
assert(contract.verifyBuildIdentity(pkg,config));assert.equal(pkg.version,'3.0.0-preview.2');assert.equal(pkg.build.npmRebuild,false)
const packed=JSON.parse(asar.extractFile(archive,'package.json').toString('utf8'))
assert.equal(packed.version,pkg.version);assert.equal(packed.productName,pkg.build.productName);assert.equal(packed.main,pkg.main)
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
console.log(JSON.stringify({version:pkg.version,buildVersion:pkg.build.buildVersion,identity:contract.APP_ID,lineage:contract.LINEAGE,allowlistEntries:pkg.build.files.length,exactPayloadFiles:exact,asar:{path:archive,bytes:fs.statSync(archive).size,sha256:sha(file(archive))},installer:{path:installer,bytes:exe.length,sha256:sha(exe)},nativeHelperSha256:catalog.helperSha256,disclaimer:'Artifact and ASAR verification only; no install or live account/hardware tested'},null,2))
