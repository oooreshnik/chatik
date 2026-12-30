const fs=require('fs'),os=require('os'),path=require('path'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{createInterface}=require('node:readline')
const gh=require('../main/github'),{broker}=require('../main/github-broker')
function rpcProcess(bin,args,cwd,env){
 const child=spawn(bin,args,{cwd,env,windowsHide:true})
 let seq=0
 const pending=new Map()
 child.stderr.resume()
 createInterface({input:child.stdout}).on('line',line=>{
  let r;try{r=JSON.parse(line)}catch{return}
  if(pending.has(r.id)){pending.get(r.id)(r);pending.delete(r.id)}
 })
 return {close(){const closed=new Promise(ok=>child.once('close',ok));child.stdin.end();child.kill();return closed},call(method,params={},notify=false){
  return new Promise((ok,no)=>{
   const id=notify?undefined:++seq
   if(!notify){
    const t=setTimeout(()=>no(Error('timeout '+method)),35000)
    pending.set(id,r=>{clearTimeout(t);r.error?no(Error(method+' '+r.error.code+(method==='command/exec'?(' '+String(r.error.message).slice(0,350)):''))):ok(r.result)})
   }
   child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')
   if(notify)ok()
  })
 }}
}
module.exports=async function(copy,env,profile,report){
 const bridge=await broker({...copy,env,active:()=>true,writable:true,confirm:()=>false,script:path.resolve(__dirname,'../main/github-mcp.cjs')})
 let cli,server
 try{
  const {command,args}=bridge.config
  server=rpcProcess(command,args,copy.root,env)
  await server.call('initialize',{protocolVersion:'2025-06-18'})
  await server.call('notifications/initialized',{},true)
  const tools=await server.call('tools/list')
  assert.equal(tools.tools.length,5)
  for(const [name,input] of [['github_status',{}],['github_files',{prefix:'studio/'}],['github_read',{path:'README.md'}],['github_fetch',{}]]){
   const r=await server.call('tools/call',{name,arguments:input})
   if(r.isError)throw Error(name+' '+r.content[0].text)
   assert(r.content[0].text.length);report(name+' ok '+r.content[0].text.length)
  }
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-cli-'))
  const bin=require('../main/codex').binary(profile)
  const childEnv={...env,CODEX_HOME:home}
  cli=rpcProcess(bin,require('../main/agents').serverArgs(childEnv,bridge.config),copy.root,childEnv)
  const init=await cli.call('initialize',{clientInfo:{name:'chatik',title:'Чатик',version:'1.8.1'}})
  report('init '+init.userAgent?.split(' ')[0])
  await cli.call('initialized',{},true)
  const thread=await cli.call('thread/start',{cwd:copy.root,sandbox:'workspace-write',approvalPolicy:'on-request',ephemeral:true})
  assert.equal(thread.sandbox.type,'workspaceWrite')
  report('thread/start '+thread.sandbox.type)
  const result=await cli.call('mcpServerStatus/list',{})
  report('mcp '+JSON.stringify(result.data?.map(x=>[x.name,Object.keys(x.tools||{})])))
  assert(result.data.some(x=>x.name==='chatik_github'&&x.tools.github_read))
 }finally{server?.close();cli?.close();bridge.close()}
}

module.exports.rpcProcess=rpcProcess
