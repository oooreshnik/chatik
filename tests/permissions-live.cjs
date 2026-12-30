'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {rpcProcess}=require('./office-mcp.cjs')
const cli=require('../main/codex'),agents=require('../main/agents')
const profile=path.join(process.env.APPDATA,'nestdesk-desktop')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-mode-'))
const work=fs.mkdtempSync(path.resolve(__dirname,'../Тест правок-')),home=path.join(root,'codex-home')
fs.mkdirSync(home)
const env=cli.environment(root,require('../main/engine').envFor('http://127.0.0.1:1'))
const config=path.join(home,'config.toml')
async function probe(label,dir,write,session,bridge){
 const args=agents.serverArgs(env,bridge?.config)
 const client=rpcProcess(cli.binary(profile),args,dir,env)
 try{
  await client.call('initialize',{capabilities:{experimentalApi:true},clientInfo:{name:'chatik',title:'Чатик',version:'1.8.1'}})
  await client.call('initialized',{},true)
  const opts={cwd:dir,sandbox:write?'workspace-write':'read-only',approvalPolicy:write?'on-request':'never'}
  const result=session?await client.call('thread/resume',{...opts,threadId:session}):await client.call('thread/start',opts)
  console.log(label,result.sandbox.type,result.approvalPolicy,'cwd:',path.relative(dir,result.cwd)==='','args:',args.includes('windows.sandbox="unelevated"'))
  agents.confirmThread(result,opts,session)
  if(label==='project-only'||label==='office'){
   await client.call('thread/inject_items',{threadId:result.thread.id,items:[{type:'message',role:'user',content:[{type:'input_text',text:'Тест продолжения в отдельном профиле'}]}]})
   await new Promise(resolve=>setTimeout(resolve,400))
  }
  if(label==='resumed-write'){
   assert.equal(result.sandbox.networkAccess,false)
   const r=await client.call('command/exec',{cwd:dir,sandboxPolicy:result.sandbox,command:[process.env.ComSpec,'/d','/c','echo ready>chatik-probe.txt'],timeoutMs:15000})
   assert.equal(r.exitCode,0)
   assert.equal(fs.readFileSync(path.join(dir,'chatik-probe.txt'),'utf8').trim(),'ready')
   console.log('command/exec: created test file in temporary project')
  }
  if(bridge){
   const list=await client.call('mcpServerStatus/list',{})
   assert(list.data.some(x=>x.name==='chatik_github'&&x.tools.github_read))
  }
  return result.thread.id
 }finally{await client.close()}
}
async function run(){
 let trust="[projects.'"+work+"']\ntrust_level = \"trusted\"\n"
 if(process.env.CHATIK_TEST_TRUST==='1'){
  const cfg=fs.readFileSync(path.join(profile,'codex-home','config.toml'),'utf8')
  assert(/^\s*\[projects\.[^\n]+\]\s*trust_level\s*=\s*["']trusted["']\s*$/.test(cfg))
  trust=cfg
  console.log('Isolated profile with a copy of the trust entry')
 }
 await probe('clean',work,true)
 fs.writeFileSync(config,trust)
 const first=await probe('project-only',work,true)
 await probe('resumed-write',work,true,first)
 await probe('resumed-read',work,false,first)
 await probe('read-to-write',work,true,first)
 assert.equal(fs.readFileSync(config,'utf8'),trust)
 const office=process.env.CHATIK_TEST_OFFICE
 if(office){
  const opts={root:office,id:'oooreshnik/NeuroOffice',env,active:()=>true,writable:true,confirm:()=>false,script:path.resolve(__dirname,'../main/github-mcp.cjs')}
  let session
  for(const name of ['office','office-resume']){
   const bridge=await require('../main/github-broker').broker(opts)
   try{session=await probe(name,office,true,session,bridge)}finally{bridge.close()}
  }
 }
 await probe('reading',work,false)
 fs.writeFileSync(config,trust+'\n[windows]\nsandbox = "unelevated"\n')
 await probe('explicit',work,true)
}
run().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>{
 const testFile=path.join(work,'chatik-probe.txt')
 if(fs.existsSync(testFile)&&fs.readFileSync(testFile,'utf8').trim()==='ready')fs.unlinkSync(testFile)
 if(!fs.readdirSync(work).length){
  try{fs.rmdirSync(work)}catch(e){if(e.code!=='EBUSY')throw e}
 }
})
