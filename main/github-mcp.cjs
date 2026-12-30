'use strict'
// A short-lived stdio adapter. The Electron broker owns the approved repository and Git.
const net=require('node:net'), readline=require('node:readline')
const pipe=process.argv[2], writable=process.argv[3]==='write'
const schema=(properties={},required=[])=>({type:'object',properties,required,additionalProperties:false})
const tools=[
 ['github_status','Inspect the connected GitHub checkout, HEAD, branch, pending changes and studio readiness.',schema()],
 ['github_files','List tracked paths in HEAD. Optional directory prefix.',schema({prefix:{type:'string',maxLength:240}})],
 ['github_read','Read a UTF-8 text file at HEAD in the connected repository. Use relative paths.',schema({path:{type:'string',maxLength:240}},['path'])],
 ['github_fetch','Fetch the remote default branch to origin and compare to HEAD. Does not change working files.',schema()]
]
if(writable)tools.push(['github_publish','Ask the desktop user to publish committed HEAD to a NEW review branch. Never push via shell. Requires explicit approval.',schema()])
const send=x=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...x})+'\n')
const ask=(name,args)=>new Promise((resolve,reject)=>{
 const socket=net.createConnection(pipe)
 let answer=''
 socket.setTimeout(180000,()=>socket.destroy(Error('timeout')))
 socket.on('connect',()=>socket.write(JSON.stringify({name,args})+'\n'))
 socket.on('error',()=>reject(Error('Канал Чатика закрыт')))
 socket.setEncoding('utf8').on('data',v=>{answer+=v;if(answer.length>500000)socket.destroy(Error('limit'))})
 socket.on('end',()=>{try{const r=JSON.parse(answer);if(r.error)reject(Error(r.error));else resolve(r.value)}catch{reject(Error('Ошибка ответа Чатика'))}})
})
readline.createInterface({input:process.stdin,crlfDelay:Infinity}).on('line',async line=>{
 let req
 try{req=JSON.parse(line)}catch{return send({id:null,error:{code:-32700,message:'Invalid JSON'}})}
 if(req?.id==null)return
 const {id,method,params={}}=req
 const ok=result=>send({id,result})
 if(method==='initialize')return ok({protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(params.protocolVersion)?params.protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'chatik-github',version:'1.0.0'}})
 if(method==='ping')return ok({})
 if(method==='tools/list')return ok({tools:tools.map(([name,description,inputSchema])=>({name,description,inputSchema}))})
 if(method!=='tools/call'||!tools.some(t=>t[0]===params.name))return send({id,error:{code:-32601,message:'Unsupported method or tool'}})
 try{ok({content:[{type:'text',text:await ask(params.name,params.arguments||{})}]})}
 catch(e){ok({isError:true,content:[{type:'text',text:e.message}]})}
})
