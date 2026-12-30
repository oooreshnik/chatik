'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const cli=require('../main/codex'),runtime=require('../main/codex-runtime'),{registry}=require('../main/working-profiles')
function fixture(t){const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik22-provenance-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}));const r=registry(root),p=r.handle('create',{name:'Fixture'},'primary',()=>true),secondary=r.profileDir(p.id);return {root,secondary}}
const put=(p,v='x')=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,v);return p}
test('unknown external CLI never executes or creates a profile credential home',async t=>{
 const {root,secondary}=fixture(t),bin=put(path.join(root,'untrusted','codex.exe'));let calls=0
 const info=await cli.status(secondary,{Path:path.dirname(bin),OPENAI_API_KEY:'synthetic-secret',HTTPS_PROXY:'http://fixture:secret@127.0.0.1:1'},{root,execute:async()=>{calls++;return {stdout:'codex-cli 0.180.0'}}})
 assert.equal(info.reason,'untrusted');assert.equal(calls,0);assert(!fs.existsSync(path.join(secondary,'codex-home')));assert(!JSON.stringify(info).includes('synthetic-secret'))
})
test('managed hardlink and unexpected nested sidecar are rejected before execution',async t=>{
 const {root,secondary}=fixture(t),p=path.join(root,'codex-'+runtime.version,runtime.vendor,'bin','codex.exe'),outside=put(path.join(root,'outside.exe'));fs.mkdirSync(path.dirname(p),{recursive:true});fs.linkSync(outside,p)
 let calls=0,execute=async()=>{calls++;return {stdout:'codex-cli 0.180.0'}}
 assert.equal((await cli.status(secondary,{Path:''},{root,execute})).reason,'unsafe');assert.equal(calls,0)
 fs.unlinkSync(p);put(p);put(path.join(path.dirname(path.dirname(p)),'codex-resources','voice','bin','unexpected.dll'))
 assert.equal((await cli.status(secondary,{Path:''},{root,execute})).reason,'damaged');assert.equal(calls,0)
})
test('actual installed pinned package verified completely and native CLI isolated in two empty homes',{skip:!process.env.CHATIK_TEST_CLI_EXE},async t=>{
 const {root,secondary}=fixture(t),bin=process.env.CHATIK_TEST_CLI_EXE
 assert(path.isAbsolute(bin)&&path.basename(bin)==='codex.exe')
 const stamps=await runtime.verifyManaged(bin);assert(stamps.length>=40,'all vendor files, including voice DLLs, verified')
 assert(stamps.some(([f])=>f.endsWith('gstreamer-1.0-0.dll')))
 for(const base of [root,secondary]){
  const dead='http://127.0.0.1:1',env={SystemRoot:process.env.SystemRoot,Path:path.dirname(bin),USERPROFILE:base,HOME:base,APPDATA:base,LOCALAPPDATA:base,HTTP_PROXY:dead,HTTPS_PROXY:dead,ALL_PROXY:dead}
  const info=await cli.status(base,env,{root});assert.equal(info.installed,true);assert.equal(info.signed,false);assert.equal(info.source,'path');assert.equal(info.version,runtime.version);assert.equal(info.reason,undefined)
  assert(!fs.existsSync(path.join(base,'codex-home','auth.json')))
 }
 t.diagnostic(stamps.length+' files independently pinned and validated; both native CLI homes confirmed logged out')
})
