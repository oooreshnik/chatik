'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs')
const {EventEmitter}=require('node:events')
const {PassThrough,Writable}=require('node:stream')
const cli=require('../main/codex'),runtime=require('../main/codex-runtime')
const {inventory}=require('../main/download-center')
const {registry}=require('../main/working-profiles')
const platform=process.platform==='win32'&&process.arch==='x64'
const win=(name,fn)=>test(name,{skip:!platform},fn)
const auth=base=>path.join(base,'codex-home','auth.json')
const put=(file,data)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,data);return file}
const managed=(dir,name='codex-'+runtime.version)=>path.join(dir,name,runtime.vendor,'bin','codex.exe')
const fresh=()=>new AbortController().signal
function fixture(t,{stubPackage=true}={}){
 // Tiny textual stand-ins never run natively. Keep integrity tests separate.
 if(stubPackage)t.mock.method(runtime,'verifyManaged',async()=>[])
 const root=fs.mkdtempSync(path.join(__dirname,'cli-профиль 22-'))
 t.after(()=>{assert.equal(path.dirname(root),__dirname);fs.rmSync(root,{recursive:true,force:true,maxRetries:4})})
 const r=registry(root)
 const id=r.handle('create',{name:'Работа'},'primary',()=>true).id
 const second=r.profileDir(id)
 const calls=[]
 const env={Path:'',CODEX_HOME:'foreign',OPENAI_API_KEY:'synthetic-secret',BROWSER:'foreign',ChatGPT_token:'foreign',HTTPS_PROXY:'http://127.0.0.1:1'}
 async function execute(bin,args,opts){
  const {cwd,env:child}=opts
  assert.equal(opts.shell,false)
  assert.equal(child.CODEX_HOME,path.join(cwd,'codex-home'))
  assert.equal(child.HTTPS_PROXY,env.HTTPS_PROXY)
  assert.equal(child.OPENAI_API_KEY,undefined);assert.equal(child.ChatGPT_token,undefined);assert.equal(child.BROWSER,undefined)
  calls.push({bin,args,cwd,child})
  const text=fs.readFileSync(bin,'utf8')
  if(args[0]==='--version'){
   if(text==='EACCES'||text==='ETIMEDOUT')throw Object.assign(Error('synthetic-secret'),{code:text})
   return {stdout:text}
  }
  assert.deepEqual(args.slice(0,2),['-c','cli_auth_credentials_store="file"'])
  if(args[2]==='app-server')return {stdout:'--listen stdio://'}
  if(args[2]==='logout'){fs.unlinkSync(auth(cwd));return {}}
  assert.deepEqual(args.slice(2),['login','status'])
  if(!fs.existsSync(auth(cwd)))throw Object.assign(Error('synthetic-secret'),{code:1,stderr:'Not logged in'})
  return {stdout:'',stderr:'Logged in using ChatGPT'}
 }
 const state=(base=root)=>cli.status(base,env,{root,execute})
 const catalog=(base=root)=>inventory({base,root,env,home:root,dirs:()=>[]}).find(x=>x.id==='codex')
 return {root,second,id,calls,env,execute,state,catalog}
}
win('2.1 layout: second userData has no package or PATH. Reuse root CLI, never credentials',async t=>{
 const {root,second,env,calls,state,catalog,execute}=fixture(t)
 const bin=put(managed(root),'codex-cli 0.180.0')
 const tools=path.join(path.dirname(path.dirname(bin)),'codex-path')
 fs.mkdirSync(tools)
 put(auth(root),'primary-only')
 assert(!fs.existsSync(managed(second)));assert.equal(env.Path,'')
 assert.equal(catalog(second).status,'detected')
 const wizard=require('../main/onboarding-environment').inspectEnvironment({base:second,root,env,scan:options=>inventory({...options,home:root,dirs:()=>[]})})
 assert.equal(wizard.providers[0].checks[0].state,'detected')
 assert.equal(calls.length,0,'passive inventory must not run files')
 const [a,b]=await Promise.all([state(),state(second)])
 assert(a.signed)
 assert.deepEqual(b,{installed:true,managed:true,source:'shared',version:'0.180.0',signed:false})
 assert(!fs.existsSync(auth(second)));assert.equal(fs.readFileSync(auth(root),'utf8'),'primary-only')
 assert(calls.every(c=>c.bin===bin&&c.child.Path===tools))
 assert(calls.filter(c=>c.cwd===second).every(c=>c.child.CODEX_HOME!==path.dirname(auth(root))))
 assert.match(catalog(second).note,/Проверен запуск/)
 let downloads=0
 await cli.install(second,fresh(),()=>{},async()=>{downloads++},{root,env,execute})
 assert.equal(downloads,0)
 assert.equal(env.Path,'');assert.equal(env.CODEX_HOME,'foreign')
 assert.doesNotMatch(JSON.stringify(b),/primary-only|synthetic-secret|codex-home|\.exe/)
})
win('real integrity check rejects modified managed executable, even when also listed in PATH',async t=>{
 const {root,second,state,calls,env}=fixture(t,{stubPackage:false})
 const bin=put(managed(root),'codex-cli 0.180.0')
 const vendor=path.dirname(path.dirname(bin))
 for(const name of ['codex-path','codex-resources'])fs.mkdirSync(path.join(vendor,name))
 env.Path=path.dirname(bin)
 assert.equal((await state(second)).reason,'damaged')
 assert.equal(calls.length,0)
})
win('missing, incompatible, invalid, denied and timed out have distinct bounded diagnostics',async t=>{
 const {root,state,catalog}=fixture(t)
 assert.equal((await state()).reason,'missing')
 for(const [text,reason] of [['codex-cli 0.100.0','incompatible'],['other-tool 0.180.0','invalid'],['EACCES','permission'],['ETIMEDOUT','timeout']]){
  put(managed(root),text)
  const result=await state()
  assert.equal(result.installed,false);assert.equal(result.reason,reason)
  assert.equal(catalog().status,'unusable')
  assert.doesNotMatch(JSON.stringify(result),/synthetic-secret|codex-home|\.exe/)
 }
})
win('broken managed package falls through to a compatible quoted PATH, supports native npm vendor, no shell',async t=>{
 const {root,env,calls,execute,catalog}=fixture(t)
 put(managed(root),'codex-cli 0.42.0')
 const old=path.join(root,'old bin'),npm=path.join(root,'npm')
 put(path.join(old,'codex.exe'),'codex-cli 0.179.9')
 put(path.join(npm,'codex.cmd'),'must never execute')
 const bin=put(path.join(npm,'node_modules','@openai','codex','node_modules','@openai','codex-win32-x64','vendor','x86_64-pc-windows-msvc','bin','codex.exe'),'codex-cli 0.181.0')
 env.Path=['.','relative','"'+old+'"',npm].join(path.delimiter)
 put(auth(root),'fixture')
 const child=cli.environment(root,env)
 const info=await cli.status(root,child,{execute})
 assert.equal(info.source,'npm');assert.equal(info.signed,true)
 assert(calls.every(c=>c.bin.endsWith('codex.exe')))
 assert.equal(cli.binary(root,child),bin);assert.equal(catalog().status,'detected')
 put(bin,'replaced')
 assert.throws(()=>cli.binary(root,child),/изменились/)
 assert.throws(()=>cli.binary(root,env),/изменились/)
})
win('auth errors and unrelated stored credentials cannot pass for login, file store or installation failure',async t=>{
 const {root,env,execute}=fixture(t)
 put(managed(root),'codex-cli 0.180.0')
 for(const fn of [()=>{throw Object.assign(Error('synthetic-secret'),{code:1,stderr:'config broken'})},()=>({stderr:'Logged in using ChatGPT'}),()=>({stderr:'Logged in using an API key: synthetic-secret'})]){
  const result=await cli.status(root,env,{execute:(bin,args,opts)=>args[2]==='login'?fn():execute(bin,args,opts)})
  assert(result.installed);assert(!result.signed);assert.equal(result.reason,'auth')
  assert(!JSON.stringify(result).includes('synthetic-secret'))
 }
})
win('junction, hard-linked auth file and wrong registry root fail before executing any program',async t=>{
 const {root,env,calls,second,execute,state}=fixture(t)
 put(managed(root),'codex-cli 0.180.0');put(auth(root),'private')
 fs.symlinkSync(path.dirname(auth(root)),path.dirname(auth(second)),'junction')
 assert.equal((await state(second)).reason,'home')
 fs.unlinkSync(path.dirname(auth(second)))
 fs.mkdirSync(path.dirname(auth(second)))
 fs.linkSync(auth(root),auth(second))
 assert.equal((await state(second)).reason,'home')
 assert.equal((await cli.status(second,env,{execute,root:path.dirname(root)})).reason,'home')
 assert.equal(calls.length,0)
 assert.equal(fs.readFileSync(auth(root),'utf8'),'private')
})
win('corrupt installed file triggers real repair attempt, rejects tampered download, cancellation and concurrent install',async t=>{
 const {root,env,second,execute}=fixture(t)
 put(managed(root),'broken')
 const opts={root,env,execute}
 let downloads=0
 await assert.rejects(cli.install(second,fresh(),()=>{},async()=>{downloads++;return {ok:false}},opts),{code:'download'})
 assert.equal(downloads,1)
 const ctrl=new AbortController()
 let start
 const started=new Promise(resolve=>{start=resolve})
 const task=cli.install(second,ctrl.signal,()=>{},async(_url,{signal})=>{
  start();return new Promise((_res,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}))
 },opts)
 await started
 await assert.rejects(cli.install(root,fresh(),()=>{},()=>{downloads++},opts),{code:'busy'})
 ctrl.abort();await assert.rejects(task,{name:'AbortError'})
 assert.equal(downloads,1)
 await assert.rejects(cli.install(root,fresh(),()=>{},async()=>({ok:true,body:[Buffer.from('bad')]}),opts),{code:'integrity'})
 assert.equal(fs.readdirSync(root).some(x=>x.startsWith('cli-download-')||x.endsWith('.lock')),false)
 assert.equal(fs.readFileSync(managed(root),'utf8'),'broken')
})
win('official login protocol fixture, two independent accounts, logout, same account and restart',async t=>{
 const {root,env,second,id,execute,state}=fixture(t)
 const bin=put(managed(root),'codex-cli 0.180.0')
 put(auth(root),'alpha')
 const opens=[]
 let chosen='beta'
 function launch(exe,args,opts){
  assert.equal(exe,bin);assert.equal(opts.cwd,second);assert.equal(opts.shell,false)
  assert.equal(opts.env.CODEX_HOME,path.dirname(auth(second)))
  assert(args.includes('cli_auth_credentials_store="file"'))
  const child=new EventEmitter()
  child.stdout=new PassThrough();child.stderr=new PassThrough()
  const reply=msg=>child.stdout.write(JSON.stringify(msg)+'\n')
  child.stdin=new Writable({write(data,_enc,cb){
   const m=JSON.parse(data)
   if(m.id===1)setImmediate(()=>reply({id:1,result:{}}))
   if(m.id===2)setImmediate(()=>{
    reply({id:2,result:{type:m.params.type,loginId:'fixture',userCode:'TEST-ONLY',verificationUrl:'https://auth.openai.com/codex/device'}})
    setImmediate(()=>{put(auth(second),chosen);reply({method:'account/login/completed',params:{loginId:'fixture',success:true}})})
   })
   cb()
  }})
  child.kill=()=>child.stdout.end()
  return child
 }
 const make=()=>cli.controller({base:registry(root).profileDir(id),root,env:()=>({...env}),execute,launch,inform:()=>{},isAuthorized:()=>true,prepareLogin:async()=>async url=>opens.push(url)})
 const c=make()
 assert.equal((await c.handle('codex:status')).signed,false)
 assert((await c.handle('codex:login',{device:true})).signed)
 assert.equal(fs.readFileSync(auth(second),'utf8'),'beta')
 assert.equal((await c.handle('codex:logout')).signed,false)
 assert(!fs.existsSync(auth(second)));assert((await state()).signed)
 chosen='alpha'
 assert((await c.handle('codex:login',{device:true})).signed)
 assert.deepEqual(opens,Array(2).fill('https://auth.openai.com/codex/device'))
 const restart=make()
 assert((await restart.handle('codex:status')).signed)
 await restart.handle('codex:logout')
 assert((await state()).signed);assert.equal(fs.readFileSync(auth(root),'utf8'),'alpha')
})
test('optional real PATH executable with two empty homes, no provider calls',{skip:!process.env.CHATIK_TEST_CLI_EXE},async t=>{
 const {root,second}=fixture(t)
 const bin=process.env.CHATIK_TEST_CLI_EXE
 assert(path.isAbsolute(bin)&&path.basename(bin)==='codex.exe')
 for(const base of [root,second]){
  const dead='http://127.0.0.1:1'
  const env={SystemRoot:process.env.SystemRoot,Path:path.dirname(bin),USERPROFILE:base,HOME:base,APPDATA:base,LOCALAPPDATA:base,HTTP_PROXY:dead,HTTPS_PROXY:dead,ALL_PROXY:dead}
  const info=await cli.status(base,env,{root})
  assert.equal(info.installed,true);assert.equal(info.signed,false);assert.equal(info.source,'path')
  assert.equal(info.reason,undefined);assert(!fs.existsSync(auth(base)))
  t.diagnostic('Native CLI '+info.version+' / '+(base===root?'primary':'secondary')+' logged out')
 }
})
