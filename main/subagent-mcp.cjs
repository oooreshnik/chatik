'use strict'
// A local-only stdio MCP bridge bound to one actual parent turn. No arbitrary
// commands, paths, files, account data, or cross-profile actions.
const net=require('node:net'),readline=require('node:readline')
const pipe=process.argv[2],token=process.env.CHATIK_SUBAGENT_TOKEN
if(typeof pipe!=='string'||!pipe||!(/^[a-f0-9]{64}$/.test(token||'')))process.exit(1)
delete process.env.CHATIK_SUBAGENT_TOKEN
const roles=['research','review','test','design','analysis','helper']
const tools=[
 {name:'request_subagent',description:'Ask the Chatik user to approve a real independent read-only Codex child worker in this exact chat/turn. Explicit native confirmation required; never assume approval or bypass limits. Child is not a native Codex collab agent.',inputSchema:{type:'object',properties:{role:{type:'string',enum:roles},prompt:{type:'string',minLength:1,maxLength:8000}},required:['role','prompt'],additionalProperties:false}},
 {name:'subagent_status',description:'Read the actual status and, only if provider completion was verified, result of a Chatik child requested by this parent turn. No other child or project access.',inputSchema:{type:'object',properties:{id:{type:'string',minLength:1,maxLength:128}},required:['id'],additionalProperties:false}}
]
const send=x=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...x})+'\n')
const ask=(name,args)=>new Promise((resolve,reject)=>{
 const socket=net.createConnection(pipe);let output=''
 socket.setTimeout(118000,()=>socket.destroy(Error('timeout')))
 socket.on('connect',()=>socket.write(JSON.stringify({token,name,args})+'\n'))
 socket.on('error',()=>reject(Error('Local subagent bridge unavailable')))
 socket.setEncoding('utf8').on('data',v=>{output+=v;if(output.length>100000)socket.destroy(Error('limit'))})
 socket.on('end',()=>{try{const r=JSON.parse(output);if(r.error)reject(Error(r.error));else resolve(r.value)}catch{reject(Error('Invalid local response'))}})
})
readline.createInterface({input:process.stdin,crlfDelay:Infinity}).on('line',async line=>{
 if(line.length>20000)return
 let req;try{req=JSON.parse(line)}catch{return send({id:null,error:{code:-32700,message:'Invalid JSON'}})}
 if(req?.id==null)return
 const {id,method,params={}}=req,ok=result=>send({id,result})
 if(method==='initialize')return ok({protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(params.protocolVersion)?params.protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'chatik-subagents',version:'1.0.0'}})
 if(method==='ping')return ok({})
 if(method==='tools/list')return ok({tools})
 if(method!=='tools/call'||!tools.some(t=>t.name===params.name))return send({id,error:{code:-32601,message:'Unsupported method or tool'}})
 try{ok({content:[{type:'text',text:JSON.stringify(await ask(params.name,params.arguments||{}))}]})}
 catch(e){ok({isError:true,content:[{type:'text',text:e.message}]})}
})
