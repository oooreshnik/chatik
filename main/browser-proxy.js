'use strict'
const http=require('node:http'),https=require('node:https'),net=require('node:net')
const path=require('node:path'),{execFile}=require('node:child_process')
const run=(exe,args)=>new Promise((resolve,reject)=>execFile(exe,args,{windowsHide:true,timeout:6000,maxBuffer:4194304},(err,out)=>err?reject(err):resolve(out)))

// Check the connecting endpoint, not the listener. Only the dedicated browser
// and its network service may consume this license's loopback tunnel.
function windowsOwner(rootPid){
 const sys=path.join(process.env.SystemRoot,'System32')
 let table
 const owners=new Map()
 return async socket=>{
  const pid=rootPid()
  if(!pid||!socket.remotePort)return false
  const from=socket.remoteAddress+':'+socket.remotePort,to=socket.localAddress+':'+socket.localPort
  const lines=await (table??=run(path.join(sys,'netstat.exe'),['-ano','-p','tcp']).finally(()=>{table=null}))
  const row=lines.split(/\r?\n/).map(x=>x.trim().split(/\s+/)).find(x=>x[1]===from&&x[2]===to)
  if(!row&& !socket.destroyed){
   // Connections accepted during the previous snapshot need a fresh one.
   const retry=await run(path.join(sys,'netstat.exe'),['-ano','-p','tcp'])
   return verify(retry.split(/\r?\n/).map(x=>x.trim().split(/\s+/)).find(x=>x[1]===from&&x[2]===to))
  }
  return verify(row)
  async function verify(cols){
   const id=Number(cols?.at(-1))
   if(!Number.isSafeInteger(id)||id<1||pid!==rootPid())return false
   if(id===pid)return true
   if(!owners.has(id)){
    const command='$w=Get-CimInstance Win32_Process -Filter "ProcessId='+id+'"; if($w.ParentProcessId -eq '+pid+' -and $w.ExecutablePath -and $w.ExecutablePath -eq (Get-Process -Id '+pid+').Path){"ok"}'
    const result=run(path.join(sys,'WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',command]).then(s=>s.trim()==='ok')
    owners.set(id,result)
    setTimeout(()=>owners.delete(id),10000).unref()
   }
   return await owners.get(id)&&pid===rootPid()
  }
 }
}
function allowed(target){
 if(typeof target!=='string'||!target.endsWith(':443'))return false
 const name=target.slice(0,-4)
 return name.length<=253&&name.includes('.')&&!net.isIP(name)&&!name.endsWith('.localhost')&&
  name.split('.').every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(x))&&/[a-z]$/i.test(name)
}
async function tunnel(proxy,owner,authorized){
 if(!proxy||!['http','https'].includes(proxy.type)||!proxy.host||!Number.isInteger(+proxy.port)||+proxy.port<1||+proxy.port>65535)throw Error('Нужен HTTP(S)-прокси')
 const transport=proxy.type==='https'?https:http
 const auth=proxy.login?'Basic '+Buffer.from(proxy.login+':'+(proxy.password||'')).toString('base64'):null
 let stopped=false,paused=false,passed=false,failed=false
 const sockets=new Set()
 const server=http.createServer((req,res)=>{res.writeHead(403,{Connection:'close'});res.end('Nest Browser requires HTTPS')})
 server.maxConnections=160
 server.on('connection',s=>{sockets.add(s);s.on('error',()=>s.destroy());s.on('close',()=>sockets.delete(s));s.setTimeout(30000,()=>s.destroy())})
 server.on('connect',async(req,client,head)=>{
  client.pause()
  if(paused||stopped){client.destroy();return}
  const deny=(code=502)=>{if(!client.destroyed)client.end('HTTP/1.1 '+code+' Unavailable\r\nConnection: close\r\n\r\n')}
  try{
   if(stopped||paused||!authorized()||!allowed(req.url)||!await owner(client)||client.destroyed||stopped||paused||!authorized())return deny(403)
   const headers={Host:req.url}
   if(auth)headers['Proxy-Authorization']=auth
   const upstream=transport.request({host:proxy.host,port:+proxy.port,method:'CONNECT',path:req.url,headers,agent:false,timeout:18000})
   const abort=()=>upstream.destroy()
   upstream.once('response',response=>{failed=true;response.destroy();deny()})
   client.once('close',abort)
   upstream.on('timeout',abort)
   upstream.on('error',()=>{failed=true;deny()})
   upstream.on('connect',(res,remote,extra)=>{
    remote.on('error',()=>client.destroy())
    if(stopped||paused||client.destroyed||!authorized()||res.statusCode!==200){failed=true;remote.destroy();deny();return}
    passed=true;failed=false
    client.removeListener('close',abort)
    client.once('close',()=>remote.destroy())
    remote.once('close',()=>client.destroy())
    client.setTimeout(0);remote.setTimeout(0)
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    if(head.length)remote.write(head)
    if(extra.length)client.write(extra)
    remote.pipe(client);client.pipe(remote)
   })
   upstream.end()
  }catch{failed=true;deny()}
 })
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
 return {port:server.address().port,status:()=>({passed,failed,paused}),pause(value){
  if(stopped||!authorized())throw Error('Сеанс завершён')
  paused=value
  if(paused)for(const s of sockets)s.destroy()
  passed=failed=false
 },stop(){
  if(stopped)return
  stopped=true;server.close()
  for(const s of sockets)s.destroy()
 }}
}
module.exports={tunnel,windowsOwner,allowed}
