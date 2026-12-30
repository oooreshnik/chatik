'use strict'
// Fixed official vendor stdio transport. No shell, caller-controlled binary/env/args or raw config.
const {spawn}=require('node:child_process'),path=require('node:path'),os=require('node:os'),fs=require('node:fs')
const REQUIRED=['device_list','space_open','code_run','code_poll','code_kill']
const ENV=['systemroot','windir','userprofile','localappdata','appdata','temp','tmp','path','homedrive','homepath','programdata','programfiles','comspec','programfiles(x86)']
const ERROR='Ego Browser MCP недоступен или вернул неподтверждённый результат.'
function executable(home=os.homedir()){return path.join(home,'.local','share','ego','active_version_dir','ego-browser-mcp.exe')}
function client({launch=spawn,home=os.homedir(),platform=process.platform,stat=fs.statSync,environment=process.env}={}){
 const bin=executable(home)
 if(platform!=='win32'||!stat(bin).isFile())throw Error(ERROR)
 const env=Object.fromEntries(Object.entries(environment).filter(([k])=>ENV.includes(k.toLowerCase())))
 const proc=launch(bin,[],{env,stdio:['pipe','pipe','pipe'],windowsHide:true,shell:false})
 let closed=false,seq=0,pending=new Map(),buffer=''
 function close(){
  if(closed)return
  closed=true
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error(ERROR))}
  pending.clear();proc.stdin?.end();proc.kill()
 }
 proc.stderr?.resume() // no vendor stderr/credential logging
 proc.stdin?.on('error',close);proc.on('error',close);proc.on('exit',close)
 proc.stdout.setEncoding('utf8');proc.stdout.on('data',chunk=>{
  if(closed)return
  buffer+=chunk
  if(buffer.length>512*1024)return close()
  let at
  while((at=buffer.indexOf('\n'))>=0){
   const line=buffer.slice(0,at);buffer=buffer.slice(at+1)
   if(!line.trim())continue
   let msg
   try{msg=JSON.parse(line)}catch{return close()}
   if(msg?.jsonrpc!=='2.0')return close()
   const p=pending.get(msg.id)
   if(!p)continue
   pending.delete(msg.id);clearTimeout(p.timer)
   if(msg.error||!Object.hasOwn(msg,'result'))p.reject(Error(ERROR));else p.resolve(msg.result)
  }
 })
 function write(message){
  if(closed)throw Error(ERROR)
  proc.stdin.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n')
 }
 function req(method,params,timeout=20000){
  if(closed||pending.size>=1)return Promise.reject(Error(ERROR))
  return new Promise((resolve,reject)=>{
   const id=++seq,timer=setTimeout(close,timeout)
   pending.set(id,{resolve,reject,timer})
   try{write({id,method,params})}catch{close()}
  })
 }
 let ready=false
 async function initialize(){
  if(ready)throw Error(ERROR)
  const init=await req('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'chatik-ego-limited',version:'1.0'}})
  if(init?.serverInfo?.name!=='ego-browser'||init?.serverInfo?.version!=='0.1.7'||!['2025-11-25','2025-06-18','2024-11-05'].includes(init.protocolVersion))throw Error(ERROR)
  write({method:'notifications/initialized'})
  const result=await req('tools/list',{})
  if(!Array.isArray(result?.tools)||!REQUIRED.every(n=>result.tools.some(t=>t.name===n)))throw Error(ERROR)
  ready=true
  return {version:init.serverInfo.version,protocolVersion:init.protocolVersion,toolCount:result.tools.length}
 }
 async function call(name,args,timeout){
  if(!ready||!REQUIRED.includes(name))throw Error(ERROR)
  const result=await req('tools/call',{name,arguments:args},timeout)
  if(!result||result.isError||!Array.isArray(result.content)||result.content.some(x=>x.type!=='text'||typeof x.text!=='string'))throw Error(ERROR)
  return result.content.map(x=>x.text)
 }
 return {initialize,call,close,isOpen:()=>!closed&&ready}
}
module.exports={client,executable,ERROR}

