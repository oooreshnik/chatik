const {app,ipcMain,shell}=require('electron')
const fs=require('fs'),path=require('path'),crypto=require('crypto')
const {pipeline}=require('stream/promises')
const {Transform}=require('stream')
const route=require('./route')
function activationFailure(e){
  const code=e?.code
  const messages={ROUTE_UNAVAILABLE:'Не удалось связаться с сервером подписки через закреплённый прокси. Ключ не был проверен. Профили и настройки сохранены. Повторите проверку позже; если маршрут не восстановится, обратитесь в поддержку.',PROXY_AUTH_REQUIRED:'Закреплённый прокси требует авторизации (HTTP 407). Ключ подписки не был проверен. Обратитесь в поддержку для восстановления маршрута.',LICENSE_NETWORK_UNAVAILABLE:'Сервер подписки недоступен. Ключ не был проверен. Повторите позже.'}
  return Object.hasOwn(messages,code)?{ok:false,code,retryable:true,message:messages[code]}:null
}
module.exports=({fetchJson,validate,saveSettings,loadSettings,run,authorize=()=>true,onLock=()=>{},secondaryProfile=false,profileActive=()=>true,proOnboarding=null,sealReentry=()=>null,unsealReentry=()=>null})=>{
  let license,local=false,localTest=false,token='',generation=0,loginAttempt=0,expirationTimer
  const proModule=proOnboarding?require('./pro-onboarding'):null
  const onboarding=proModule?.createProOnboarding({...proOnboarding,secondary:secondaryProfile,load:loadSettings,save:saveSettings,current:s=>license===s&&!locked()})
  const profileDraft=proOnboarding?.createProfile&&!secondaryProfile?require('./new-profile-onboarding').createProfileOnboarding({
    session:()=>license,authorized:()=>!locked()&&(local||!!token)&&license?.license?.plan==='pro',
    create:proOnboarding.createProfile,verify:proOnboarding.verify,inspectEnvironment:proOnboarding.inspectEnvironment,regionAdvisory:proOnboarding.regionAdvisory===true,
    load:loadSettings,save:saveSettings,routeRequest:proOnboarding.routeRequest,canCreate:proOnboarding.canCreate
  }):null
  function locked(){return !license || !(Date.now()<Date.parse(license.license.expires_at)) || (secondaryProfile&&(!profileActive()||license.license.plan!=='pro'))}
  function ensureSender(e){if(!authorize(e))throw Error('Недоступно')}
  function clear(reason){
    clearTimeout(expirationTimer)
    onboarding?.clear();profileDraft?.clear()
    if(license||token){try{onLock(reason)}catch{}}
    generation++;loginAttempt++;license=null;local=false;localTest=false;token=''
  }
  function armExpiry(){
    clearTimeout(expirationTimer)
    if(!license)return
    if(locked()){clear('expired');return}
    expirationTimer=setTimeout(armExpiry,Math.min(2147483647,Math.max(1,Date.parse(license.license.expires_at)-Date.now())))
    expirationTimer.unref?.()
  }
  function handle(channel,handler){ipcMain.handle(channel,(e,...args)=>{ensureSender(e);return handler(e,...args)})}
  function guard(channel,handler){
    handle(channel,(e,...args)=>{
      if(locked()){
        if(license)clear('expired')
        throw Error('Завершите настройку NestDesk')
      }
      if(!token&&!local)throw Error('Завершите настройку NestDesk')
      if(license.license.plan==='light'&&!['work:call','dialog:select-folder'].includes(channel))throw Error('Недоступно в Light')
      return handler(e,...args)
    })
  }
  handle('setup:reset',e=>{
    const s=loadSettings()
    const reentry=proModule?.makeReentry(s,proOnboarding.profileId,sealReentry)
    if(reentry)s.subscriptionReentry=reentry
    else if(s.licenseKey)delete s.subscriptionReentry
    delete s.licenseKey
    delete s.dolphinToken
    delete s.proOnboarding
    delete s.lastVerifiedPlan
    saveSettings(s)
    clear('reset')
    // Renderer navigation is denied. Only the trusted main frame reloads the bundled gate.
    const wc=e.sender
    setImmediate(()=>{if(!wc.isDestroyed())wc.reloadIgnoringCache()})
  })
  handle('setup:license',async(_,value)=>{
    const seq=generation+1
    clear('validate')
    const prior=loadSettings()
    const key=value==null?prior.licenseKey:value
    if(typeof key!=='string'||!key.trim()||key.length>512)return {ok:false,message:'Введите ключ подписки'}
    let res
    try{res=await validate(key.trim())}catch(e){if(seq!==generation)return {ok:false,message:'Проверка отменена'};const failure=activationFailure(e);if(failure)return failure;throw e}
    if(seq!==generation)return {ok:false,message:'Проверка отменена'}
    if(res?.ok!==true){
      if(['NO_VERIFIED_PROXY','NO_PROXY_AVAILABLE','PRIMARY_INVALID','SECOND_UNVERIFIED','SECOND_INVALID'].includes(res?.error))return {ok:false,code:'SERVER_ROUTE_UNAVAILABLE',retryable:true,message:'Сервер подписки ответил, но не подтвердил доступный маршрут. Профили сохранены. Повторите проверку или обратитесь в поддержку.'}
      if(res?.error==='ACCOUNT_CHANGED')return {ok:false,code:'ACCOUNT_CHANGED',message:'Подписка или закреплённый профиль не совпадают. Введите прежний ключ или обратитесь в поддержку. Привязка сохранена.'}
      return {ok:false,message:res?.message||'Подписка не подтверждена'}
    }
    if(!(Date.now()<Date.parse(res.license?.expires_at)))return {ok:false,message:'Подписка не подтверждена'}
    if(secondaryProfile&&(res.license?.plan!=='pro'||!profileActive()))return {ok:false,message:'Для рабочего профиля нужна действующая подписка Чатик Pro'}
    if(secondaryProfile&&proOnboarding){
      const assigned=require('./route').assertAssigned(res,proOnboarding.profileId),country=assigned.country,flexible=assigned.region_policy==='flexible'
      if(assigned.health==='auth_required'||flexible&&assigned.connection_verified!==true)return {ok:false,message:'Сервер не подтвердил соединение.'}
      const advisory=flexible||proOnboarding.regionAdvisory===true&&!assigned.candidate_id
      const observed=await proOnboarding.verify(res.proxy,{flexible:advisory})
      if(seq!==generation||!profileActive()||!(Date.now()<Date.parse(res.license.expires_at)))return {ok:false,message:'Профиль или подписка изменились.'}
      const actual=require('./proxy-connection-check').country(observed?.country)
      if((!actual&&!advisory)||observed?.ok!==true||(advisory&&!require('node:net').isIP(observed?.address)))return {ok:false,message:require('./proxy-connection-check').failure(observed?.reason||'region-unconfirmed',observed?.httpStatus).message+' Повторите проверку или обратитесь в поддержку.'}
      if(!advisory&&actual!==country)return {ok:false,message:'Назначен регион '+country+', проверка показала '+actual+'. Повторите проверку или обратитесь в поддержку.'}
    }
    // Only a successful server validation may recover completed local onboarding.
    const verifiedPrior=proModule?.resumeReentry(prior,proOnboarding.profileId,key.trim(),res,unsealReentry)||prior
    const marker=proModule?.prepareRecord({profileId:proOnboarding.profileId,secondary:secondaryProfile,plan:res.license.plan,stored:value==null,prior:verifiedPrior,key:key.trim()})
    if(res.license.plan==='light'&&(!res.light?.token||!/^[a-f0-9]{24}$/.test(res.light.account)))throw Error('Обновите сервер Light')
    const next={...loadSettings(),...res[route.pendingSettings],licenseKey:key.trim(),...(proModule?{lastVerifiedPlan:res.license.plan}:{}),...(marker===undefined?{}:{proOnboarding:marker})}
    delete next.subscriptionReentry
    saveSettings(next)
    license=res
    if(res.license.plan==='pro'){
      const routeCountry=require('./proxy-connection-check').country(res.route?.country||res.license.country)
      // A manually selected route is not permission to change browser locale.
      const profile=res.route?.region_policy==='flexible'
        ?{routePolicy:'flexible',declaredRouteCountry:routeCountry,country_name:'Заявлено: '+routeCountry+' · регион информационный'}
        :res.route?.candidate_id?{manualRoute:true,routeCountry,country_name:'Заявлено: '+routeCountry}
        :{...res.profile,routeCountry}
      license={...res,profile}
    }
    onboarding?.bind(license,marker)
    armExpiry()
    return {ok:true,plan:res.license.plan,...(onboarding?{onboardingRequired:onboarding.required()}: {})}
  })
  handle('setup:pro-onboarding',(_,op,args={})=>{
    if(locked()||license.license.plan!=='pro')throw Error('Нужна действующая подписка Чатик Pro')
    if(typeof op==='string'&&op.startsWith('create:')){if(!profileDraft)throw Error('Profile creation unavailable');return profileDraft.handle(op,args)}
    if(op==='status')return onboarding?.status()||{required:false}
    if(!onboarding||!onboarding.required())throw Error('Настройка профиля не требуется')
    if(op==='verify')return onboarding.checkRoute(args)
    if(op==='complete')return onboarding.complete(args)
    throw Error('Неизвестная операция настройки профиля')
  })
  handle('setup:download',()=>{throw Error('Dolphin недоступен в режиме Kill Switch')})
  handle('setup:running',()=>false)
  async function login(){throw Error('Для входа используйте Nest Browser')}
  handle('setup:local',()=>{
    if(locked())throw Error('Для рабочего места нужна действующая подписка')
    if(onboarding?.required())throw Error('Сначала завершите настройку профиля Pro')
    local=true
    return session()
  })
  function session(){
    // Keep the license's proxy credentials in the main process only.
    const {plan,expires_at,devices_used,devices_limit}=license.license
    const {country_name,timezone,locale}=license.profile||{}
    return {lightUsage:license.light?.usage,protectedNetwork:!localTest,localTest,dolphin:false,license:{plan,expires_at,devices_used,devices_limit},profile:{country_name,timezone,locale},proxy:{type:license.proxy?.type}}
  }
  function setLocalTest(enabled){
    if(locked()||!local||license.license.plan==='light')throw Error('Для локального режима нужна действующая подписка Pro.')
    if(enabled===true)require('./route').check(license.proxy)
    localTest=enabled===true
    return session()
  }
  handle('setup:token',(_,value)=>login(value))
  guard('dolphin:login',async(_,value)=>{await login(value);return {status:200,body:{success:true}}})
  return {guard,clear,login,setLocalTest,isPro:()=>!locked()&&license.license.plan==='pro'&&(local||!!token),localTest:()=>!locked()&&localTest,lightSession:()=>!locked()&&license.license.plan==="light"?license.light:null,profileInfo:()=>locked()?null:license.profile,proxy:()=>locked()?null:license?.proxy,isAuthorized:()=>!locked()&&(local||!!token)}
}
