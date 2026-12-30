'use strict'
// A local synthetic Messages endpoint, blank home and fake API key.
const http=require('node:http'),path=require('node:path'),os=require('node:os'),fs=require('node:fs'),assert=require('node:assert/strict')
const engine=require('../main/engine')
const base=fs.realpathSync.native(os.tmpdir()),home=fs.mkdtempSync(path.join(base,'nd-claude-test-'))
const answer=JSON.stringify({edits:[{file:0,find:'old value',replace:'new value'}]})
let requests=0,tools=0
const server=http.createServer((req,res)=>{
 let raw=''
 req.setEncoding('utf8');req.on('data',s=>raw+=s)
 req.on('end',()=>{
  if(!req.url.startsWith('/v1/messages')||req.url.includes('count_tokens')){res.writeHead(404);res.end();return}
  const body=JSON.parse(raw)
  if(JSON.stringify(body.messages).includes('old value')){
   requests++;tools+=body.tools?.length||0
  }
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'})
  const msg={type:'message',role:'assistant',id:'msg_test',model:body.model,content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:100,output_tokens:1}}
  function event(type,data){res.write('event: '+type+'\ndata: '+JSON.stringify({type,...data})+'\n\n')}
  event('message_start',{message:msg})
  event('content_block_start',{index:0,content_block:{type:'text',text:''}})
  event('content_block_delta',{index:0,delta:{type:'text_delta',text:answer}})
  event('content_block_stop',{index:0})
  event('message_delta',{delta:{stop_reason:'end_turn',stop_sequence:null},usage:{input_tokens:100,output_tokens:19}})
  event('message_stop',{})
  res.end()
 })
})
server.listen(0,'127.0.0.1',async()=>{
 try{
  const cwd=path.join(home,'empty');fs.mkdirSync(cwd)
  const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,ComSpec:process.env.ComSpec,HOME:home,USERPROFILE:home,TEMP:home,TMP:home,LOCALAPPDATA:home,APPDATA:home,
   CLAUDE_CONFIG_DIR:path.join(home,'config'),ANTHROPIC_API_KEY:'synthetic-local-only',ANTHROPIC_BASE_URL:'http://127.0.0.1:'+server.address().port,
   CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1',NO_PROXY:'localhost,127.0.0.1',HTTPS_PROXY:'http://127.0.0.1:1',HTTP_PROXY:'http://127.0.0.1:1'}
  let text=''
  const job=engine.start({cwd,env,model:'auto',prompt:'Change old value to new value. Return JSON.',usageOnly:true,proposal:true,emit:m=>{if(m.kind==='text')text+=m.value}})
  const timer=setTimeout(()=>job.stop(),35000)
  try{assert.equal(await job.done,'')}finally{clearTimeout(timer)}
  assert.equal(requests,1);assert.equal(tools,0)
  assert.equal(text,answer)
  console.log('PASS real Claude CLI, isolated config, one synthetic edit request and no model tools')
 }catch(e){console.error(e.message.slice(0,480));process.exitCode=1}
 finally{
  server.closeAllConnections();server.close()
  if(path.dirname(home)===base&&path.basename(home).startsWith('nd-claude-test-'))fs.rmSync(home,{recursive:true,force:true,maxRetries:10})
 }
})
