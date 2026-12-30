const https=require('https'),http=require('http'),tls=require('tls')
function request(config,proxy,method,body){
 return new Promise((resolve,reject)=>{
  const p=new URL(proxy),host='api.telegram.org'
  const headers={Host:host+':443'}
  if(p.username)headers['Proxy-Authorization']='Basic '+Buffer.from(decodeURIComponent(p.username)+':'+decodeURIComponent(p.password)).toString('base64')
  const tunnel=(p.protocol==='https:'?https:http).request({hostname:p.hostname,port:p.port,method:'CONNECT',path:host+':443',headers,agent:false})
  const fail=()=>reject(Error('Проверьте токен Telegram и соединение через прокси'))
  tunnel.setTimeout(12000,()=>tunnel.destroy(Error()))
  tunnel.on('error',fail).on('connect',(res,socket)=>{
   if(res.statusCode!==200){socket.destroy();return fail()}
   const agent=new https.Agent({keepAlive:false})
   agent.createConnection=()=>tls.connect({socket,servername:host,rejectUnauthorized:true})
   const req=https.request({hostname:host,path:'/bot'+config.token+'/'+method,method:'POST',agent,headers:{'Content-Type':'application/json'}},response=>{
    let data=''
    response.setEncoding('utf8').on('error',fail).on('data',s=>{data+=s;if(data.length>1000000)response.destroy(Error())}).on('end',()=>{
     try{const r=JSON.parse(data);if(r.ok)resolve(r.result);else fail()}catch{fail()}
    })
   })
   req.setTimeout(12000,()=>req.destroy(Error()))
   req.on('error',fail).end(JSON.stringify(body))
  }).end()
 })
}
function command(msg,user,now=Date.now()){
 if(msg?.chat?.type!=='private'||String(msg.from?.id)!==user||String(msg.chat.id)!==user||!Number.isFinite(msg.date)||Math.abs(now/1000-msg.date)>60)return
 if(['/status','/stop','/start'].includes(msg.text))return msg.text
 if(msg.text?.startsWith('/task ')&&msg.text.trim().length>6)return {draft:msg.text.slice(6).trim().slice(0,2000)}
}
function connect(config,proxy,active,handle){
 let offset=0,busy=false
 const send=text=>request(config,proxy(),'sendMessage',{text,chat_id:config.user}).catch(()=>{})
 async function poll(){
  if(!active()||busy)return
  busy=true
  try{
   const batch=await request(config,proxy(),'getUpdates',{offset,limit:10,allowed_updates:['message']})
   for(const update of batch){
    if(!active())break
    offset=update.update_id+1
    const action=command(update.message,config.user)
    if(action)await send(handle(action))
   }
  }catch{}finally{busy=false}
 }
 const timer=setInterval(poll,7000)
 timer.unref()
 return {send,close(){clearInterval(timer)}}
}
module.exports={connect,command,request}
