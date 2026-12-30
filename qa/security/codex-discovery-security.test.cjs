'use strict'
// Independent adversarial Codex discovery check: synthetic files, injected executor.
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const runtime=require('../../main/codex-runtime')
const fixture=t=>{
 const root=fs.mkdtempSync(path.join(__dirname,'codex-security-'))
 t.after(()=>{assert.equal(path.dirname(root),__dirname);fs.rmSync(root,{recursive:true,force:true})})
 const base=path.join(root,'profile');fs.mkdirSync(base)
 const home=path.join(base,'codex-home');fs.mkdirSync(home);fs.writeFileSync(path.join(home,'auth.json'),'synthetic local account fixture')
 const bin=path.join(root,process.platform==='win32'?'codex.exe':'codex');fs.writeFileSync(bin,'synthetic executable NEVER RUN')
 return {root,base,home,bin,env:{Path:'',HTTPS_PROXY:'http://synthetic-user:synthetic-proxy-secret@127.0.0.1:1',HTTP_PROXY:'http://synthetic-user:synthetic-proxy-secret@127.0.0.1:1',OPENAI_API_KEY:'synthetic-provider-key',GEMINI_API_KEY:'synthetic-other-provider-key',CODEX_HOME:home}}
}
test('untrusted external candidate discovery cannot receive private profile home or proxy secrets',async t=>{
 const x=fixture(t),calls=[]
 const execute=async(_bin,args,opts)=>{calls.push({args,env:opts.env});return {stdout:args[0]==='--version'?'codex-cli 0.181.0':'--listen stdio://'}}
 try{await runtime.probe({bin:x.bin,managed:false,source:'path'},x.base,x.env,{execute})}catch{}
 for(const call of calls){
  assert.notEqual(call.env.CODEX_HOME,x.home)
  assert.doesNotMatch(JSON.stringify(call.env),/synthetic-proxy-secret|synthetic-provider-key|synthetic-other-provider-key/)
 }
})
test('hard-linked managed executable cannot enter verified probe even if pin verifier is stubbed',async t=>{
 const x=fixture(t);const link=path.join(x.root,'linked.exe');fs.linkSync(x.bin,link)
 t.mock.method(runtime,'verifyManaged',async()=>[])
 let calls=0
 await assert.rejects(runtime.probe({bin:link,managed:true,source:'local'},x.base,x.env,{execute:async()=>{calls++;return {stdout:'codex-cli 0.180.0'}}}))
 assert.equal(calls,0)
})
