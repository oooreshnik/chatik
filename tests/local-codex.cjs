// Real CLI with a local synthetic Responses stream. Never uses the user's Codex home.
const fs=require('fs'),http=require('http'),os=require('os'),path=require('path'),assert=require('node:assert/strict')
const cli=require('../main/codex'),agents=require('../main/agents')
const temp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'nd-local-'))
const cwd=path.join(temp,'project')
fs.mkdirSync(cwd)
const env=cli.environment(temp,{...process.env,HTTP_PROXY:'http://127.0.0.1:1',HTTPS_PROXY:'http://127.0.0.1:1',ALL_PROXY:'http://127.0.0.1:1'})
let count=0
const server=http.createServer((req,res)=>{
 if(req.method!=='POST'||!req.url.endsWith('/responses')){res.writeHead(404);res.end();return}
 req.resume()
 req.on('end',()=>{
  count++
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'})
  const event=(type,data)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...data})+'\n\n')
  const id='response'+count,item=count===2?{type:'function_call',name:'exec_command',call_id:'call-2',id:'cmd2',arguments:JSON.stringify({cmd:"Set-Content -LiteralPath 'example.txt' -Value 'NestDesk verification' -Encoding ASCII"})}:{type:'message',role:'assistant',id:'msg'+count,content:[{type:'output_text',text:'Local fixture '+count}]}
  event('response.created',{response:{id,status:'in_progress'}})
  event('response.output_item.added',{output_index:0,item:count===2?{...item,arguments:''}:{...item,content:[]}})
  if(count!==2)event('response.output_text.delta',{output_index:0,item_id:item.id,content_index:0,delta:item.content[0].text})
  event('response.output_item.done',{output_index:0,item})
  event('response.completed',{response:{id,status:'completed',output:[item],usage:{input_tokens:15,output_tokens:5,total_tokens:20}}})
  res.end()
 })
})
server.listen(0,'127.0.0.1',async()=>{
 try{
  fs.writeFileSync(path.join(env.CODEX_HOME,'config.toml'),'model_provider="fixture"\nmodel="gpt-5.4"\n[windows]\nsandbox="unelevated"\n[model_providers.fixture]\nname="Fixture"\nbase_url="http://127.0.0.1:'+server.address().port+'/v1"\nwire_api="responses"\n')
  let session
  for(const writable of [false,true]){
   const seen=[]
   const job=agents.codex({bin:cli.binary(process.env.ND_CLI_FIXTURE||temp),env,cwd,prompt:'Local fixture test',session,writable,emit:m=>{seen.push(m);if(m.kind==='ask')job.respond(m.id,false)}})
   const timeout=setTimeout(()=>job.stop(),45000)
   const err=await job.done;clearTimeout(timeout)
   console.log(writable?'workspace-write':'read-only',seen.map(m=>m.kind),count)
   assert.equal(err,'')
   const totals=seen.filter(x=>x.kind==='tokens').at(-1)
   assert.equal(totals?.input,writable?30:15)
   assert.equal(totals?.output,writable?10:5)
   const example=path.join(cwd,'example.txt')
   if(writable)assert.equal(fs.readFileSync(example,'utf8').trim(),'NestDesk verification')
   else assert(!fs.existsSync(example))
   const id=seen.find(m=>m.kind==='session').value
   if(session)assert.equal(session,id)
   session=id
   assert.equal(seen.filter(m=>m.kind==='text').map(m=>m.value).join(''),'Local fixture '+count)
  }
  const review=[]
  const job=agents.codex({bin:cli.binary(process.env.ND_CLI_FIXTURE||temp),env,cwd,prompt:'Local fixture review',ephemeral:true,emit:m=>review.push(m)})
  const deadline=setTimeout(()=>job.stop(),45000)
  try{assert.equal(await job.done,'')}finally{clearTimeout(deadline)}
  assert.notEqual(review.find(m=>m.kind==='session')?.value,session)
  assert.equal(review.filter(m=>m.kind==='text').map(m=>m.value).join(''),'Local fixture 4')
  console.log('PASS ephemeral review in a separate thread')
  console.log('PASS real app-server, isolated fixture, stream, resume and permission mode change and real file creation')
 }catch(e){console.error(e.message.slice(0,480));process.exitCode=1}
 finally{
  server.closeAllConnections();server.close()
  if(path.dirname(temp)===fs.realpathSync.native(os.tmpdir())&&path.basename(temp).startsWith('nd-local-'))await fs.promises.rm(temp,{recursive:true,force:true,maxRetries:12})
 }
})


