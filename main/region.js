'use strict'
// Use the license profile. Never set the host's clock or change Windows settings.
function region(profile){
 if(profile?.routePolicy==='flexible'||profile?.manualRoute===true)return null // no geographic emulation
 try{
  const locale=Intl.getCanonicalLocales(String(profile.locale).replaceAll('_','-'))[0]
  if(!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(locale)||typeof profile.timezone!=='string'||!profile.timezone)throw Error()
  const timezone=new Intl.DateTimeFormat('en',{timeZone:profile.timezone}).resolvedOptions().timeZone
  return {locale,timezone}
 }catch{throw Error('Сервер не передал язык или часовой пояс профиля')}
}
function switches(location){
 if(location===null)return ['--remote-debugging-pipe']
 const {locale}=location
 const lang=locale.split('-')[0]
 return ['--remote-debugging-pipe','--lang='+locale,'--accept-lang='+[...new Set([locale,lang])].join(',')]
}
// Private inherited handles, no listening TCP debugger and no page scripts.
function configure(child,location,broken){
 const [writer,reader]=child.stdio.slice(3,5)
 const waiting=new Map(),pages=new Map()
 let seq=0,buf='',closed=false
 const problem=()=>Error('Не удалось применить регион профиля. Закройте окно Nest Browser и повторите запуск.')
 function stop(){
  if(closed)return
  closed=true
  for(const job of waiting.values()){clearTimeout(job.timer);job.reject(problem())}
  waiting.clear();pages.clear()
  broken()
 }
 function rpc(method,params={},sessionId){
  if(closed)return Promise.reject(problem())
  return new Promise((resolve,reject)=>{
   const id=++seq
   const timer=setTimeout(()=>{waiting.delete(id);reject(problem())},12000)
   waiting.set(id,{resolve,reject,timer})
   writer.write(JSON.stringify({id,method,params,sessionId})+'\0')
  })
 }
 async function attached({sessionId:s,targetInfo:t}){
  pages.set(s,t.targetId)
  try{
   if(location!==null){
    await rpc('Emulation.setTimezoneOverride',{timezoneId:location.timezone},s)
    await rpc('Emulation.setLocaleOverride',{locale:location.locale},s)
   }
   await rpc('Runtime.runIfWaitingForDebugger',{},s)
  }catch{if(pages.has(s))stop()}
 }
 function event(m){
  if(m.id){
   const job=waiting.get(m.id)
   if(!job)return
   clearTimeout(job.timer);waiting.delete(m.id)
   if(m.error)job.reject(problem())
   else job.resolve(m.result)
  }else if(m.method==='Target.attachedToTarget')attached(m.params)
  else if(m.method==='Target.detachedFromTarget')pages.delete(m.params.sessionId)
 }
 reader.setEncoding('utf8')
 reader.on('data',chunk=>{
  buf+=chunk
  if(buf.length>4194304)return stop()
  let at
  while((at=buf.indexOf('\0'))>=0){
   const packet=buf.slice(0,at);buf=buf.slice(at+1)
   try{event(JSON.parse(packet))}catch{stop();return}
  }
 })
 writer.on('error',stop);reader.on('error',stop);reader.on('end',stop);child.once('exit',stop)
 return {rpc,pages,ready:()=>rpc('Target.setAutoAttach',{autoAttach:true,flatten:true,waitForDebuggerOnStart:true,filter:[{type:'page'},{type:'iframe'},{exclude:true}]}),
  async open(url){return rpc('Target.createTarget',{url})},
  close(){if(!closed)rpc('Browser.close').catch(()=>{});stop()}}
}
module.exports={region,switches,configure}
