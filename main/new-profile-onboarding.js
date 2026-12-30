'use strict'
// A short-lived wizard owns its prospective profile ID. The server owns the
// inventory. No credential, proxy address or key is copied into the registry.
const {createProOnboarding}=require('./pro-onboarding')
const {assertAssigned,sameEndpoint,noSecond,policy}=require('./route')
const {randomUUID}=require('node:crypto')
const {isIP}=require('node:net')
const {isId}=require('./working-profiles'),{providerHealth,providerFailure,country:geoCountry}=require('./geo-country')
function address(value){
 if(isIP(value)===4)return value
 if(isIP(value)===6){
  const host=new URL('https://['+value+']').hostname
  const mapped=/^\[::ffff:([a-f0-9]+):([a-f0-9]+)\]$/.exec(host)
  if(mapped)return mapped.slice(1).flatMap(v=>[parseInt(v,16)>>8,parseInt(v,16)&255]).join('.')
  return host
 }
 return null
}
const messages={
 OCCUPIED:'Второй маршрут уже закреплён за другим профилем. Обратитесь в поддержку.',
 NO_SECOND:'Нет свободного второго прокси в регионе подписки. Повторите проверку или обратитесь в поддержку.',
 SECOND_INVALID:'Второй прокси отключён, истёк или не соответствует региону. Обратитесь в поддержку.',
 SECOND_UNVERIFIED:'Сервер не подтвердил состояние второго прокси. Повторите проверку назначения или обратитесь к администратору.',
 NO_VERIFIED_PROXY:'Нет маршрута с подтверждённой проверкой провайдера. Повторите проверку или обратитесь к администратору.',
 ACCOUNT_CHANGED:'Основной профиль или подписка изменились. Войдите заново.',
 DEVICE_MISMATCH:'Исчерпан лимит устройств Pro. Проверьте подписку или обратитесь в поддержку.',
 KEY_EXPIRED:'Срок подписки истёк. Проверьте подписку.',
 KEY_DISABLED:'Ключ отключён. Обратитесь в поддержку.'
}
function createProfileOnboarding({session,authorized,create,verify,inspectEnvironment,routeRequest,
 load=()=>({}),save=()=>{},canCreate=()=>true,now=Date.now,id=randomUUID}){
 let draft=null
 function clear(){draft?.wizard.clear();draft=null}
 function valid(d){try{return !!d&&draft===d&&authorized()===true&&session()===d.license&&d.expiresAt>now()}catch{return false}}
 function check(draftId){
  if(!valid(draft)||draft.id!==draftId){if(!valid(draft))clear();throw Error('Настройка профиля устарела. Начните заново.')}
  return draft
 }
 function status(d){return {...d.wizard.status(),draftId:d.id,creation:true,sharedAssignedRoute:false,routeError:d.error,routeHealth:d.health||providerHealth()}}
 function start(){
  if(authorized()!==true)throw Error('Создание профилей доступно в основном окне Чатик Pro.')
  if(draft?.committing)throw Error('Создание профиля ещё не завершено.')
  clear()
  const license=session()
  if(!license||license.license?.plan!=='pro')throw Error('Нужна действующая подписка Чатик Pro.')
  const pending=load().pendingProfileRoute
  const recover=pending&&pending.primaryId===license.route?.id&&isId(pending.profileId)&&pending.profileId!=='primary'&&canCreate(pending.profileId)
  const d={id:id(),profileId:recover?pending.profileId:id(),license,expiresAt:now()+15*60*1000,error:null,health:null,regionPolicy:recover?policy(pending.region_policy):license.route?.flexible_secondary_available===true?'flexible':'strict'}
  const wizard=createProOnboarding({profileId:d.profileId,load:()=>({}),save:()=>{},inspectEnvironment,
   current:s=>valid(d)&&s===d.candidate,now,id,getName:()=>'',getIdentity:()=>null,
   verify:proxy=>verifyPair(d,proxy,d.candidate.license.country)})
  d.wizard=wizard;draft=d
  bind(d,null)
  return status(d)
 }
 // Validate both actual exits again after binding, not merely the offer's
 // endpoint. A changed credential/region or shared exit must not create a profile.
 async function verifyPair(d,proxy,country){
  const [first,second]=await Promise.all([verify(d.license.proxy,{flexible:policy(d.candidate?.route?.region_policy)==='flexible'}),verify(proxy,{flexible:policy(d.candidate?.route?.region_policy)==='flexible'})])
  if(!valid(d))throw Error('Настройка профиля устарела.')
  if(!second?.ok)return second
  if(policy(d.candidate?.route?.region_policy)!=='flexible'&&second.country!==country)return second
  const a=address(first?.address),b=address(second.address)
  if(!first?.ok||!a||!b)return {ok:false,reason:'comparison-failed',country:second.country}
  if(first.country!==d.license.route.country)return {ok:false,reason:'primary-region',country:second.country}
  if(a===b)return {ok:false,reason:'duplicate-address',country:second.country}
  return second
 }
 function bind(d,candidate){
  d.candidate=candidate||{license:{plan:'pro'}}
  d.wizard.bind(d.candidate,{version:1,profileId:d.profileId,status:'pending'})
 }
 async function request(d,action){
  const primary=assertAssigned(d.license,'primary')
  const routeId=action==='bind'?d.candidate.route.id:undefined
  const requested=action==='offer'?d.regionPolicy:policy(d.candidate.route.region_policy)
  const result=await routeRequest({action,profileId:d.profileId,primaryId:primary.id,routeId,...(requested==='flexible'?{region_policy:'flexible'}:{}),...(action==='bind'&&requested==='flexible'?{accept_region_warning:true}:{})})
  if(!valid(d))throw Error('Настройка профиля устарела.')
  if(!result?.ok){
   d.health=providerHealth(result?.routeHealth,result?.routeHealthCheckedAt,now())
   d.error=Object.hasOwn(messages,result?.error)?messages[result.error]:noSecond
   throw Error(d.error)
  }
  const r=assertAssigned(result,d.profileId,routeId,{offer:action==='offer'})
  if(!(Date.parse(result.license.expires_at)>now())||r.id===primary.id||(policy(r.region_policy)!=='flexible'&&r.country!==primary.country)||sameEndpoint(result.proxy,d.license.proxy))throw Error(noSecond)
  if((requested==='flexible'&&policy(r.region_policy)!=='flexible')||(policy(r.region_policy)==='flexible'&&(requested!=='flexible'||r.connection_verified!==true)))throw Error(noSecond)
  if(action==='bind'&&(policy(r.region_policy)!==requested||r.country!==d.candidate.route.country||!sameEndpoint(result.proxy,d.candidate.proxy)||result.proxy.type!==d.candidate.proxy.type||result.proxy.login!==d.candidate.proxy.login||result.proxy.password!==d.candidate.proxy.password))
   throw Error(noSecond)
  return result
 }
 async function routes(d){
  d.loading=true;d.error=null;d.health=null;bind(d,null)
  try{
   if(!routeRequest||!d.license.route){
    d.error='Сервер подписок не подтвердил поддержку двух отдельных маршрутов Pro. Повторите вход после обновления сервера или обратитесь в поддержку.'
    throw Error(d.error)
   }
   const result=await request(d,'offer')
   d.regionPolicy=policy(result.route.region_policy);bind(d,result)
  }catch(e){d.error=d.error||(e?.code==='PROXY_AUTH_REQUIRED'?'Текущий прокси отклонил авторизацию (CONNECT HTTP 407). Повторите проверку или обратитесь к администратору.':noSecond)}
  finally{d.loading=false}
  return status(check(d.id))
 }
 async function commit(d,data){
  if(!canCreate(d.profileId))throw Error('Исчерпан лимит профилей или профиль уже создан.')
  d.committing=true
  try{
   // Persist only opaque identifiers after explicit confirmation. An interrupted
   // commit can be resumed with exactly the same ID, even after restart.
   save({...load(),pendingProfileRoute:{profileId:d.profileId,primaryId:d.license.route.id,...(d.regionPolicy==='flexible'?{region_policy:'flexible'}:{})}})
   let assigned
   try{assigned=await request(d,'bind')}
   catch(e){d.wizard.invalidateProof(e?.code==='PROXY_AUTH_REQUIRED'?{reason:'proxy-auth-required',httpStatus:407}:{});throw Error(d.error||'Не удалось подтвердить назначение. Повторите проверку или обратитесь к администратору.')}
   if(!valid(d)||!canCreate(d.profileId))throw Error('Профиль или подписка изменились.')
   let boundProof
   try{boundProof=await verifyPair(d,assigned.proxy,assigned.route.country)}
   catch{d.wizard.invalidateProof();throw Error('Не удалось повторно подтвердить маршрут. Начните проверку заново.')}
   const providerProblem=providerFailure(d.regionPolicy==='flexible'&&assigned.route?.connection_verified===true&&assigned.route.health==='region_mismatch'?null:assigned.route?.health)
   if(!valid(d)||!canCreate(d.profileId)||boundProof?.ok!==true||(d.regionPolicy!=='flexible'&&boundProof.country!==assigned.route.country)||providerProblem||(d.regionPolicy==='flexible'&&geoCountry(boundProof.country)!==data.observedCountry)){
    if(providerProblem)d.health=providerHealth(assigned.route?.health,assigned.route?.healthCheckedAt,now())
    d.wizard.invalidateProof(providerProblem&&boundProof?.ok===true?{...boundProof,reason:providerProblem,geoipConfirmed:true}:boundProof)
    throw Error('Назначенный маршрут не прошёл повторную проверку. Профиль не создан; проверьте маршрут заново.')
   }
   const {observedCountry,...profileData}=data
   const profile=create({...profileData,id:d.profileId,routeBinding:{id:assigned.route.id,country:assigned.route.country,...(d.regionPolicy==='flexible'?{region_policy:'flexible'}:{})}})
   if(profile?.id!==d.profileId)throw Error('Создание профиля не подтверждено.')
   // Registry commit succeeded. A stale recovery marker cannot overwrite that ID.
   try{const settings={...load()};delete settings.pendingProfileRoute;save(settings)}catch{}
   clear()
   return {ok:true,required:false,profile}
  }finally{d.committing=false}
 }
 async function handle(op,a={}){
  if(op==='create:start')return start()
  if(op==='create:cancel'){if(draft&&draft.id===a.draftId&&!draft.committing)clear();return {ok:true}}
  const d=check(a.draftId)
  if(op==='create:status')return status(d)
  if(d.committing||d.loading)throw Error('Проверка уже выполняется.')
  if(op==='create:routes')return routes(d)
  if(op==='create:verify')return d.wizard.checkRoute({slotId:a.slotId})
  if(op==='create:complete')return d.wizard.complete(a,data=>commit(d,data))
  throw Error('Неизвестная операция настройки.')
 }
 return {handle,clear}
}
module.exports={createProfileOnboarding}
