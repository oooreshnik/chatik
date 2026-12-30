'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const agents=require('../main/agents')
const {PassThrough,Writable}=require('node:stream')
const {EventEmitter}=require('node:events')

test('Windows project trust does not disable sandbox initialization or modify config',t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-policy-'))
 const file=path.join(home,'config.toml')
 t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(home)})
 const defaults=agents.windowsDefaults(home)
 assert(defaults.includes('windows.sandbox="unelevated"'))
 assert(defaults.includes('features.prefer_mxc=true'))
 for(const config of ['',"[projects.'C:\\Users\\Me\\Нейроофис']\r\ntrust_level = \"trusted\"\r\n",'# [windows]\nmodel = "sample"\n[features]\nother = true']){
  fs.writeFileSync(file,config)
  assert.deepEqual(agents.windowsDefaults(home),defaults)
  assert.equal(fs.readFileSync(file,'utf8'),config)
 }
})
test('Windows explicit sandbox and permissions are preserved',t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-custom-'))
 const file=path.join(home,'config.toml')
 t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(home)})
 for(const config of ['[windows]\nsandbox="elevated"', '["windows"]\nsandbox="unelevated"', 'windows.sandbox="elevated"', 'sandbox_mode="read-only"', '[permissions.tight]', 'features.prefer_mxc=false','[features]\nprefer_mxc=false','windows = {sandbox="elevated"}']){
  fs.writeFileSync(file,config)
  assert.deepEqual(agents.windowsDefaults(home),[])
  assert.equal(fs.readFileSync(file,'utf8'),config)
 }
})
const cwd=process.cwd()
for(const [what,patch,pattern] of [
 ['unexpected read-only',{sandbox:{type:'readOnly'}},/только чтение/],
 ['excessive permissions',{sandbox:{type:'dangerFullAccess'}},/Режим доступа/],
 ['different session',{thread:{id:'unrelated'}},/сессию/],
 ['different directory',{cwd:path.dirname(cwd)},/папку/],
 ['missing directory',{cwd:undefined},/папку/],
 ['wrong approval policy',{approvalPolicy:'never'},/согласования/]
]){
 test('blocks turn/start for '+what,async()=>{
  const child=new EventEmitter(),sent=[]
  child.stdout=new PassThrough();child.stderr=new PassThrough()
  child.stdin=new Writable({write(data,_,cb){
   const req=JSON.parse(data)
   sent.push(req.method)
   if(req.id)setImmediate(()=>child.stdout.write(JSON.stringify({id:req.id,result:req.method==='initialize'?{}:
    {thread:{id:'existing'},cwd,sandbox:{type:'workspaceWrite'},approvalPolicy:'on-request',...patch}})+'\n'))
   cb()
  }})
  child.kill=()=>child.stdout.end()
  const run=agents.codex({cwd,env:{},prompt:'test',session:'existing',writable:true,emit:()=>{},bin:'test',launch:()=>child})
  assert.match(await run.done,pattern)
  assert.deepEqual(sent,['initialize','initialized','thread/resume'])
  child.emit('close')
 })
}
