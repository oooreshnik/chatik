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
const opaque=value=>isId(value)&&value!=='primary'
const messages={
 CANDIDATE_BUSY:'Этот прокси уже занят. Обновите список и выберите другой.',
 CANDIDATE_UNAVAILABLE:'Прокси отключён или не прошёл проверку. Выберите другой.',
 OFFER_EXPIRED:'Время предложения истекло. Получите новое предложение и повторите проверку.',
 REGION_OFFER_REQUIRED:'Прокси изменился или предложение истекло. Повторите выбор.',
 POLICY_MISMATCH:'Политика региона изменилась. Выполните вход заново.',
 MANUAL_DISABLED:'Сервер отключил ручной выбор. Обновите подписку или обратитесь к администратору.',
 FLEXIBLE_DISABLED:'Сервер отключил гибкую проверку региона. Выполните вход заново.',
 ROLLBACK_DENIED:'Сервер сохранил назначение. Откройте мастер заново для восстановления профиля.',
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
// Only public display fields cross IPC. Ignore any extra fields sent by a server.
function publicCandidates(rows){
 if(!Array.isArray(rows)||rows.length>50)throw Error(noSecond)
 const seen=new Set()
 return rows.map(({id,name,country,protocol})=>{
  if(!opaque(id)||seen.has(id)||!geoCountry(country)||!['http','https'].includes(protocol)||
     typeof name!=='string'||!name.trim()||[...name].length>40||/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(name))throw Error(noSecond)
  seen.add(id)
  return {id,name:name.trim(),country,protocol}
 })
}
function createProfileOnboarding({session,authorized,create,verify,inspectEnvironment,routeRequest,regionAdvisory=false,
 load=()=>({}),save=()=>{},canCreate=()=>true,now=Date.now,id=randomUUID}){
 let draft=null,reserving=false,cancelling=false
 function clear(){draft?.wizard.clear();draft=null}
 function valid(d){try{return !!d&&draft===d&&authorized()===true&&session()===d.license&&d.expiresAt>now()}catch{return false}}
 function check(draftId){
  if(!valid(draft)||draft.id!==draftId){if(!valid(draft))clear();throw Error('Настройка профиля устарела. Начните заново.')}
  return draft
 }
 function status(d){
  return {...d.wizard.status(),draftId:d.id,creation:true,sharedAssignedRoute:false,routeError:d.error,routeHealth:d.health||providerHealth(),
   manualSelection:d.manual,candidates:d.rows,selectedCandidate:d.candidate?.route?.candidate_id||null,recovering:!!d.pending}
 }
 function start(){
  if(authorized()!==true)throw Error('Создание профилей доступно в основном окне Чатик Pro.')
  if(draft?.committing)throw Error('Создание профиля ещё не завершено.')
  if(reserving||cancelling)throw Error('Сервер завершает предыдущий запрос маршрута. Повторите попытку через несколько секунд.')
  clear()
  const license=session()
  if(!license||license.license?.plan!=='pro')throw Error('Нужна действующая подписка Чатик Pro.')
  const {pendingProfileRoute:pending,manualProfileDraft:prior}=load()
  const recover=pending&&pending.primaryId===license.route?.id&&isId(pending.profileId)&&pending.profileId!=='primary'&&canCreate(pending.profileId)
  const d={id:id(),profileId:recover?pending.profileId:id(),license,expiresAt:now()+15*60*1000,error:null,health:null,regionPolicy:recover?policy(pending.region_policy):license.route?.flexible_secondary_available===true?'flexible':'strict'}
  d.manual=recover?!!pending.candidateId:license.route?.manual_secondary_available===true
  // An offer can reach the server even when its reply never reaches us. A new
  // profile UUID would lock the same owner out of the list until server expiry.
  // Reuse only the prospective ID. No selection, proof or consent is restored.
  if(!recover&&d.manual&&prior&&prior.primaryId===license.route.id&&opaque(prior.profileId)&&
     Number.isSafeInteger(prior.until)&&prior.until>now()&&prior.until<=d.expiresAt&&canCreate(prior.profileId)){
   d.profileId=prior.profileId
  }
  d.rows=[]
  if(recover&&d.manual){
   if(!opaque(pending.candidateId)||!opaque(pending.offerId)||!opaque(pending.routeId))throw Error(noSecond)
   d.pending=pending
  }
  const wizard=createProOnboarding({profileId:d.profileId,regionAdvisory:regionAdvisory&&!d.manual,load:()=>({}),save:()=>{},inspectEnvironment,
   current:s=>valid(d)&&s===d.candidate,now,id,getName:()=>'',getIdentity:()=>null,
   verify:proxy=>verifyPair(d,proxy,d.candidate.route.country)})
  d.wizard=wizard;draft=d
  bind(d,null)
  return status(d)
 }
 // Validate both actual exits again after binding, not merely the offer's
 // endpoint. A changed credential/region or shared exit must not create a profile.
 async function verifyPair(d,proxy,country){
  const dual=policy(d.candidate?.route?.region_policy)==='flexible'||regionAdvisory&&!d.manual
  const [first,second]=await Promise.all([verify(d.license.proxy,{flexible:dual}),verify(proxy,{flexible:dual})])
  if(!valid(d))throw Error('Настройка профиля устарела.')
  if(!second?.ok)return second
  const advisory=d.regionPolicy==='flexible'||regionAdvisory&&!d.manual
  if(!advisory&&second.country!==country)return second
  const a=address(first?.address),b=address(second.address)
  if(!first?.ok||!a||!b)return {ok:false,reason:'comparison-failed',country:second.country}
  if(a===b)return {ok:false,reason:'duplicate-address',country:second.country}
  if(first.country!==d.license.route.country){
   if(!advisory)return {ok:false,reason:'primary-region',country:second.country}
   return {...second,primaryRegion:{expected:d.license.route.country,observed:first.country}}
  }
  return second
 }
 function bind(d,candidate){
  d.candidate=candidate||{license:{plan:'pro'}}
  d.wizard.bind(d.candidate,{version:1,profileId:d.profileId,status:'pending'})
 }
 function identifiers(r){
  return {candidateId:r.candidate_id,offerId:r.offer_id,routeId:r.id}
 }
 function forget(d){
  const settings={...load()}
  const pending=settings.pendingProfileRoute?.profileId===d.profileId
  const offered=settings.manualProfileDraft?.profileId===d.profileId
  if(pending)delete settings.pendingProfileRoute
  if(offered)delete settings.manualProfileDraft
  if(pending||offered)save(settings)
  d.pending=null
 }
 // Cancel by exact offer only. A timeout never authorizes a different route.
 async function release(d,ids){
  try{
   if(!ids||session()!==d.license||authorized()!==true||!canCreate(d.profileId))return false
   const result=await routeRequest({action:'cancel',primaryId:d.license.route.id,profileId:d.profileId,
    routeId:ids.routeId,candidateId:ids.candidateId,offerId:ids.offerId,region_policy:d.regionPolicy})
   if(result?.ok!==true){
    if(result?.error==='ROLLBACK_DENIED')d.error=messages.ROLLBACK_DENIED
    return false
   }
   if(d.pending?.offerId===ids.offerId||(!d.pending&&!d.loading))forget(d)
   return true
  }catch{return false}
 }
 async function request(d,action,candidateId){
  const primary=assertAssigned(d.license,'primary')
  const routeId=action==='bind'?d.candidate.route.id:undefined
  const requested=d.regionPolicy
  const manual=d.manual&&action!=='list'?(action==='bind'?identifiers(d.candidate.route):{candidateId}):{}
  let result
  try{
   result=await routeRequest({action,profileId:d.profileId,primaryId:primary.id,routeId,...manual,...(requested==='flexible'?{region_policy:'flexible'}:{}),...(action==='bind'&&requested==='flexible'?{accept_region_warning:true}:{})})
  }catch(error){
   if(d.manual&&action==='offer'&&!d.pending&&error?.code!=='PROXY_AUTH_REQUIRED')
    d.error='Не удалось подтвердить резерв прокси. Обновите список и повторите выбор. Профиль ещё не создан.'
   throw error
  }
  if(!valid(d)){
   if(action==='offer'&&d.manual&&result?.route?.candidate_id===candidateId&&!result.route.bound)await release(d,identifiers(result.route))
   throw Error('Настройка профиля устарела.')
  }
  if(result?.ok!==true){
   d.health=providerHealth(result?.routeHealth,result?.routeHealthCheckedAt,now())
   d.error=Object.hasOwn(messages,result?.error)?messages[result.error]:noSecond
   throw Error(d.error)
  }
  if(action==='list')return publicCandidates(result.candidates)
  const r=assertAssigned(result,d.profileId,routeId,{offer:action==='offer'})
  if(d.manual){
   if(r.candidate_id!==manual.candidateId||!opaque(r.offer_id)||manual.offerId&&manual.offerId!==r.offer_id)throw Error(noSecond)
   if(action==='offer'){
    d.offer=identifiers(r)
    if(d.pending){
     if(r.id!==d.pending.routeId||r.offer_id!==d.pending.offerId){
      // A retry after expiry may allocate a fresh unbound offer. It has no
      // confirmation. Discard it and return to explicit manual selection.
      if(!r.bound&&await release(d,d.offer)&&valid(d)){
       d.offer=null
       forget(d)
       d.error=messages.OFFER_EXPIRED
      }
      throw Error(noSecond)
     }
    }else{
     const chosen=d.rows.find(x=>x.id===candidateId)
     if(!chosen||r.bound||r.country!==chosen.country||chosen.protocol!==result.proxy.type)throw Error(noSecond)
    }
    if(!r.bound&&!(Date.parse(r.expires_at)>now())){
     d.error=messages.OFFER_EXPIRED
     throw Error(d.error)
    }
   }
  }
  if(!(Date.parse(result.license.expires_at)>now())||r.id===primary.id||(!d.manual&&!regionAdvisory&&policy(r.region_policy)!=='flexible'&&r.country!==primary.country)||sameEndpoint(result.proxy,d.license.proxy))throw Error(noSecond)
  if(policy(r.region_policy)!==requested)throw Error(noSecond)
  if(requested==='flexible'&&r.connection_verified!==true){
   d.error=messages.SECOND_UNVERIFIED
   throw Error(d.error)
  }
  if(action==='bind'&&(policy(r.region_policy)!==requested||r.country!==d.candidate.route.country||!sameEndpoint(result.proxy,d.candidate.proxy)||result.proxy.type!==d.candidate.proxy.type||result.proxy.login!==d.candidate.proxy.login||result.proxy.password!==d.candidate.proxy.password))
   throw Error(noSecond)
  return result
 }
 async function routes(d,candidateId=null){
  if(candidateId!==null&&(!d.manual||d.pending||!d.rows.some(row=>row.id===candidateId)))throw Error('Выберите прокси из актуального списка.')
  if(d.wizard.status().checking)throw Error('Проверка уже выполняется.')
  d.loading=true;d.error=null;d.health=null;bind(d,null)
  const reservingManual=d.manual&&!!candidateId
  if(reservingManual)reserving=true
  try{
   if(!routeRequest||!d.license.route){
    d.error='Сервер подписок не подтвердил поддержку двух отдельных маршрутов Pro. Повторите вход после обновления сервера или обратитесь в поддержку.'
    throw Error(d.error)
   }
   if(d.manual&&!d.pending&&!candidateId){
    d.rows=[]
    d.rows=await request(d,'list')
    if(!d.rows.length)d.error='Сейчас нет свободных прокси. Обновите список позже или обратитесь к администратору.'
   }else{
    if(reservingManual){
     try{save({...load(),manualProfileDraft:{profileId:d.profileId,primaryId:d.license.route.id,until:now()+15*60*1000}})}
     catch{d.error='Не удалось сохранить черновик профиля. Проверьте свободное место и повторите выбор.';throw Error(d.error)}
    }
    const result=await request(d,'offer',d.pending?.candidateId||candidateId)
    bind(d,result)
   }
  }catch(e){d.error=d.error||(e?.code==='PROXY_AUTH_REQUIRED'?'Текущий прокси отклонил авторизацию (CONNECT HTTP 407). Повторите проверку или обратитесь к администратору.':noSecond)}
  finally{d.loading=false;if(reservingManual)reserving=false}
  return status(check(d.id))
 }
 async function commit(d,data){
  if(!canCreate(d.profileId))throw Error('Исчерпан лимит профилей или профиль уже создан.')
  d.committing=true
  try{
   // Persist only opaque identifiers after explicit confirmation. An interrupted
   // commit can be resumed with exactly the same ID, even after restart.
   if(d.manual&&!d.candidate.route.bound&&!(Date.parse(d.candidate.route.expires_at)>now())){
    d.error=messages.OFFER_EXPIRED
    throw Error(d.error)
   }
   const pending={profileId:d.profileId,primaryId:d.license.route.id,...(d.manual?identifiers(d.candidate.route):{}),...(d.regionPolicy==='flexible'?{region_policy:'flexible'}:{})}
   const next={...load(),pendingProfileRoute:pending}
   if(d.manual)delete next.manualProfileDraft
   save(next)
   if(d.manual)d.pending=pending
   let assigned
   try{assigned=await request(d,'bind')}
   catch(e){d.wizard.invalidateProof(e?.code==='PROXY_AUTH_REQUIRED'?{reason:'proxy-auth-required',httpStatus:407}:{});throw Error(d.error||'Не удалось подтвердить назначение. Повторите проверку или обратитесь к администратору.')}
   if(!valid(d)||!canCreate(d.profileId))throw Error('Профиль или подписка изменились.')
   let boundProof
   try{boundProof=await verifyPair(d,assigned.proxy,assigned.route.country)}
   catch{d.wizard.invalidateProof();throw Error('Не удалось повторно подтвердить маршрут. Начните проверку заново.')}
   const geoOnly=assigned.route?.health==='region_mismatch'&&(d.regionPolicy==='flexible'&&assigned.route.connection_verified===true||regionAdvisory&&!d.manual&&boundProof?.ok===true)
   const providerProblem=providerFailure(geoOnly?null:assigned.route?.health)
   if(!valid(d)||!canCreate(d.profileId)||boundProof?.ok!==true||(d.regionPolicy!=='flexible'&&(d.manual||!regionAdvisory)&&boundProof.country!==assigned.route.country)||providerProblem){
    if(providerProblem)d.health=providerHealth(assigned.route?.health,assigned.route?.healthCheckedAt,now())
    d.wizard.invalidateProof(providerProblem&&boundProof?.ok===true?{...boundProof,reason:providerProblem,geoipConfirmed:true}:boundProof)
    throw Error('Назначенный маршрут не прошёл повторную проверку. Профиль не создан; проверьте маршрут заново.')
   }
   const {observedCountry,...profileData}=data
   const profile=create({...profileData,id:d.profileId,routeBinding:{id:assigned.route.id,country:assigned.route.country,...(d.manual?{candidateId:assigned.route.candidate_id}:{}),...(d.regionPolicy==='flexible'?{region_policy:'flexible'}:{})}})
   if(profile?.id!==d.profileId)throw Error('Создание профиля не подтверждено.')
   // Registry commit succeeded. A stale recovery marker cannot overwrite that ID.
   try{forget(d)}catch{}
   clear()
   return {ok:true,required:false,profile}
  }catch(e){
   if(!d.manual)throw e
   d.wizard.invalidateProof()
   if(await release(d,d.pending||d.offer))d.offer=null
   else if(d.pending)d.error=d.error||'Подтверждение назначения не получено. Повторите восстановление этого профиля.'
   d.error=d.error||'Профиль не создан. Получите новое предложение и повторите проверку.'
   bind(d,null)
   throw Error(d.error)
  }finally{d.committing=false}
 }
 async function handle(op,a={}){
  if(op==='create:start')return start()
  if(op==='create:cancel'){
   if(!draft||draft.id!==a.draftId||draft.committing)return {ok:false}
   const d=draft
   clear()
   if(d.manual&&(d.pending||d.offer)){
    cancelling=true
    try{return {ok:await release(d,d.pending||d.offer)}}
    finally{cancelling=false}
   }
   return {ok:true}
  }
  const d=check(a.draftId)
  if(op==='create:status')return status(d)
  if(d.committing||d.loading)throw Error('Проверка уже выполняется.')
  if(op==='create:routes')return routes(d)
  if(op==='create:select'){
   if(!opaque(a.candidateId))throw Error('Выберите доступный прокси.')
   return routes(d,a.candidateId)
  }
  if(op==='create:verify'){
   if(d.manual&&d.candidate.route&&!d.candidate.route.bound&&!(Date.parse(d.candidate.route.expires_at)>now())){
    d.wizard.invalidateProof()
    return {ok:false,status:'expired',message:messages.OFFER_EXPIRED}
   }
   return d.wizard.checkRoute({slotId:a.slotId})
  }
  if(op==='create:complete')return d.wizard.complete(a,data=>commit(d,data))
  throw Error('Неизвестная операция настройки.')
 }
 return {handle,clear}
}
module.exports={createProfileOnboarding}
