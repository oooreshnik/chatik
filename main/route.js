'use strict'
const http=require('node:http'),https=require('node:https'),tls=require('node:tls'),net=require('node:net')
const {Readable}=require('node:stream')
const unavailable=()=>Error('Прокси недоступен. Прямое подключение запрещено.')
const proxyAuth=Symbol('CONNECT 407')
function check(proxy){
 if(!proxy||!['http','https'].includes(proxy.type)||typeof proxy.host!=='string'||(!net.isIP(proxy.host)&&!/^[a-z0-9][a-z0-9.-]{0,251}[a-z0-9]$/i.test(proxy.host))||!Number.isInteger(+proxy.port)||+proxy.port<1||+proxy.port>65535)throw unavailable()
 return proxy
}
// CONNECT is always established first. Never send provider data or proxy
// credentials to a second endpoint after a redirect or failure.
function via(p,url,{method='GET',headers={},body,signal,publicRedirect=false}={}){
 if(publicRedirect===true&&(method!=='GET'||Object.keys(headers).length||body!==undefined))throw unavailable()
 const proxy=check(p),dest=new URL(url)
 if(dest.protocol!=='https:'||dest.port||dest.username||dest.password)throw unavailable()
 return new Promise((ok,no)=>{
  const host=dest.hostname,authority=host+':443',h={Host:authority}
  if(proxy.login)h['Proxy-Authorization']='Basic '+Buffer.from(proxy.login+':'+(proxy.password||'')).toString('base64')
  let pending,socket,agent,inner,response,done=false
  const fail=reason=>{
   if(done)return
   done=true;signal?.removeEventListener('abort',fail)
   pending?.destroy();socket?.destroy();agent?.destroy();inner?.destroy();response?.destroy()
   const error=unavailable();if(reason===proxyAuth)error.code='PROXY_AUTH_REQUIRED';no(error)
  }
  if(signal?.aborted)return fail()
  signal?.addEventListener('abort',fail,{once:true})
  const transport=proxy.type==='https'?https:http
  pending=transport.request({host:proxy.host,port:+proxy.port,method:'CONNECT',path:authority,headers:h,agent:false})
  pending.on('error',fail).on('response',r=>fail(r?.statusCode===407?proxyAuth:undefined))
  pending.setTimeout(18000,fail)
  pending.once('connect',(r,s,head)=>{
   if(done||r.statusCode!==200||head.length){s.destroy();fail(r.statusCode===407?proxyAuth:undefined);return}
   socket=s
   socket.setTimeout(0);socket.on('error',fail)
   agent=new https.Agent({keepAlive:false,maxSockets:1})
   agent.createConnection=()=>tls.connect({socket,servername:host,rejectUnauthorized:true})
   try{
    inner=https.request(dest,{method,headers,agent},res=>{
     response=res
     if(res.statusCode>=300&&res.statusCode<400&&publicRedirect!==true){fail();return}
     res.on('error',fail).on('aborted',fail).on('end',()=>{done=true;signal?.removeEventListener('abort',fail);agent.destroy()})
     const data=Readable.toWeb(res)
     ok({status:res.statusCode,ok:res.statusCode>=200&&res.statusCode<300,contentType:typeof res.headers['content-type']==='string'?res.headers['content-type']:'',...(publicRedirect===true?{location:res.headers.location}:{}),body:data,text:()=>new Response(data).text(),arrayBuffer:()=>new Response(data).arrayBuffer()})
    })
    inner.on('error',fail);inner.setTimeout(dest.pathname.endsWith('/light/chat')?68000:30000,fail);inner.end(body)
   }catch{fail()}
  })
  pending.end()
 })
}
const pendingSettings=Symbol('validated route')
const noSecond='Сервер не подтвердил отдельный маршрут для второго профиля. Повторите проверку или обратитесь в поддержку.'
const changed='Назначение прокси изменилось. Вход заблокирован. Обратитесь в поддержку.'
const routeId=v=>typeof v==='string'&&v!=='primary'&&require('./working-profiles').isId(v)
const sameEndpoint=(a,b)=>a.host.toLowerCase().replace(/\.$/,'')===b.host.toLowerCase().replace(/\.$/,'')&&Number(a.port)===Number(b.port)
function assertAssigned(body,profileId,expectedId,{offer=false}={}){
 const r=body?.route,primary=profileId==='primary'
 if(body?.ok!==true||body.license?.plan!=='pro'||!r||r.protocol!==2||!routeId(r.id)||r.profile_id!==profileId||
    r.slot!==(primary?1:2)||typeof r.bound!=='boolean'||(!offer&&!r.bound))throw Error(primary?changed:noSecond)
 if((!primary&&!routeId(profileId))||(expectedId!==undefined&&expectedId!==r.id))throw Error(changed)
 if(!require('./proxy-connection-check').country(r.country)||r.country!==body.license.country)
  throw Error('Регион маршрута не совпадает с подпиской или не подтверждён сервером. Обратитесь в поддержку.')
 check(body.proxy)
 return r
}
function licensing({load,save,enc,dec,endpoint,request=via,direct=fetch,profileId='primary',binding,deferSave=false}){
 let activating=false
 return async(key,hwid,signal,command=null)=>{
  const saved=load()
  const pilot=/^LITE-/i.test(key)
  const secondary=profileId!=='primary'
  // Reset deliberately retains protected route state. A persisted protocol-2
  // pin belongs to this profile, not to the editable license-key field.
  const pinned=saved.assignedRoute??null
  if(pinned&&(!routeId(pinned.id)||!require('./proxy-connection-check').country(pinned.country)||!saved.routeEnc))throw Error(changed)
  if(pinned&&(!secondary&&pilot||secondary&&binding?.id!==pinned.id))throw Error(changed)
  if(secondary&&(!routeId(binding?.id)||pilot))throw Error('Для профиля нет подтверждённого отдельного назначения Pro. Обратитесь в поддержку.')
  if(command&&(secondary||pilot||!saved.routeEnc||!pinned||pinned.id!==command.primaryId||!['offer','bind'].includes(command.action)||!routeId(command.profileId)||!routeId(command.primaryId)||(command.action==='bind'&&!routeId(command.routeId))))throw Error(noSecond)
  const protocol=pilot?{}:{route_protocol:2,route_action:command?.action||'validate',profile_id:command?.profileId||profileId,
    route_id:command?command.routeId:(binding?.id||pinned?.id),primary_id:command?.primaryId}
  const target=pilot?new URL('/chatik-pilot/v1/license/validate',endpoint).href:endpoint
  const opts={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,hwid,light_protocol:1,...protocol}),signal,redirect:'error'}
  let result,p
  if(saved.routeEnc){
   try{p=check(JSON.parse(dec(saved.routeEnc)))}catch{throw unavailable()}
   result=await request(p,target,opts)
  }else{
   if(activating||saved.routeRequired)throw unavailable()
   const dest=new URL(endpoint)
   if(dest.protocol!=='https:'&&dest.hostname!=='127.0.0.1'&&dest.hostname!=='localhost')throw unavailable()
   activating=true
   try{result=await direct(target,opts);const text=await result.text();result={text:()=>text}}finally{activating=false}
  }
  let body
  try{body=JSON.parse(await result.text())}catch{throw Error('Сервер лицензий не ответил')}
  if(body?.ok===true){
   if(pilot&&!body.light?.token)throw unavailable()
   if(command){
    assertAssigned(body,command.profileId,command.routeId,{offer:command.action==='offer'})
    if(sameEndpoint(p,body.proxy)||body.route.id===command.primaryId)throw Error(noSecond)
    return body // a draft never replaces the primary route, even after bind
   }
   const sameKey=typeof saved.licenseKey==='string'&&saved.licenseKey.toUpperCase()===key.toUpperCase()
   if((sameKey||pinned)&&p&&body.license?.plan==='pro'){
    check(body.proxy)
    if(!sameEndpoint(p,body.proxy)||body.proxy.type!==p.type||(body.proxy.login||'')!==(p.login||''))throw Error(changed)
   }
   if(secondary||body.route||pinned){
    const r=assertAssigned(body,profileId,binding?.id||pinned?.id)
    if((binding&&binding.country!==r.country)||(pinned&&(!p||pinned.country!==r.country)))throw Error(changed)
   }
   if(body.light)body.light.pilot=pilot
   const proxy=check(body.proxy)
   const routeEnc=enc(JSON.stringify(proxy))
   if(!routeEnc)throw unavailable()
   const settings={routeRequired:true,routeEnc,assignedRoute:body.route?{id:body.route.id,country:body.route.country}:null}
   if(deferSave)body[pendingSettings]=settings
   else save({...load(),...settings})
  }
  if(typeof body?.ok!=='boolean')throw Error('Не удалось проверить подписку')
  return body
 }
}
function enforce(op,localCodex=false){
 if(localCodex===true&&typeof op==="string"&&(op.startsWith("codex:")||op==="send"))return
 if(typeof op!=='string'||op.startsWith('codex:')||['auth','usage','send','opinion','terminal','stdin','lab:run'].includes(op))
  throw Error('Kill Switch · локальный запуск заблокирован. Используйте «Среда проекта» для агентов и терминала.')
}
module.exports={via,check,licensing,unavailable,enforce,pendingSettings,sameEndpoint,assertAssigned,noSecond}
