'use strict'
const net=require('node:net'),crypto=require('node:crypto'),os=require('node:os'),path=require('node:path')
const TOKEN_ENV='CHATIK_SUBAGENT_TOKEN'
async function createSubagentBroker({node,script,request,allowed,env}){
 if(typeof node!=='string'||!path.isAbsolute(node)||typeof script!=='string'||!path.isAbsolute(script)||typeof request!=='function'||typeof allowed!=='function'||!env)throw Error('Subagent broker unavailable')
 const name='chatik-child-'+crypto.randomUUID(),pipe=process.platform==='win32'?'\\\\.\\pipe\\'+name:path.join(os.tmpdir(),name),token=crypto.randomBytes(32).toString('hex'),sockets=new Set()
 let closed=false
 const auth=value=>typeof value==='string'&&value.length===64&&/^[a-f0-9]{64}$/.test(value)&&crypto.timingSafeEqual(Buffer.from(value),Buffer.from(token))
 const server=net.createServer(socket=>{
  if(closed||sockets.size>=4){socket.destroy();return}
  sockets.add(socket);socket.on('error',()=>socket.destroy());socket.on('end',()=>socket.destroy());socket.on('close',()=>sockets.delete(socket));socket.setTimeout(125000,()=>socket.destroy())
  let input='',handled=false
  socket.setEncoding('utf8').on('data',async data=>{
   if(handled){socket.destroy();return}input+=data;if(input.length>12000){socket.destroy();return}
   const end=input.indexOf('\n');if(end<0)return;if(input.slice(end+1).trim()){socket.destroy();return}handled=true
   try{
    const msg=JSON.parse(input.slice(0,end)),active=()=>!closed&&!socket.destroyed&&sockets.has(socket)&&allowed()
    if(!auth(msg.token)||!active()||!['request_subagent','subagent_status'].includes(msg.name)||!msg.args||typeof msg.args!=='object'||Array.isArray(msg.args))throw Error('Unavailable')
    const value=await request(msg.name,msg.args,active)
    if(active())socket.end(JSON.stringify({value}))
    else socket.destroy()
   }catch{if(!socket.destroyed)socket.end(JSON.stringify({error:'Subagent request was unavailable, declined, or scope changed.'}))}
  })
 })
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(pipe,resolve)})
 env[TOKEN_ENV]=token
 const config={command:node,args:[script,pipe],env_vars:[TOKEN_ENV],required:false,startup_timeout_sec:10,tool_timeout_sec:120}
 return {config,close(){if(closed)return;closed=true;delete env[TOKEN_ENV];server.close();for(const socket of sockets)socket.destroy();sockets.clear()}}
}
module.exports={createSubagentBroker,TOKEN_ENV}
