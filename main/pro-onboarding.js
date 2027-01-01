'use strict'
// First verified Pro entry, main-only. No proxy credentials cross the renderer boundary.
const {randomUUID,createHash,timingSafeEqual}=require('node:crypto')
const {desiredProvider}=require('./onboarding-environment')
const SLOT='server-assigned'
const nameOf=v=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=60&&!/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(v)?v.trim():null
const {failure}=require('./proxy-connection-check'),{country,providerHealth,providerFailure}=require('./geo-country'),route=require('./route')
const display=v=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ').slice(0,100):''
const requireThat=(ok,message)=>{if(!ok)throw Error(message)}
function prepareRecord({profileId,secondary=false,plan,stored,prior={},key,now=Date.now()}){
 if(plan!=='pro')return prior.proOnboarding
 const previous=prior.proOnboarding
 if(secondary)return {version:1,profileId,status:'managed',source:'existing-profile-manager'}
 const same=typeof prior.licenseKey==='string'&&typeof key==='string'&&prior.licenseKey.toUpperCase()===key.toUpperCase()
 const valid=previous?.version===1&&previous.profileId===profileId&&['pending','done','legacy'].includes(previous.status)
 if(same&&valid&&prior.lastVerifiedPlan!=='light')return previous
 if(same&&stored&&!previous&&prior.lastVerifiedPlan!=='light')return {version:1,profileId,status:'legacy',source:'existing-verified-license'}
 return {version:1,profileId,status:'pending',createdAt:now}
}
// The previous subscription is removed from saved settings on explicit re-entry.
// Preserve only an OS-sealed comparison proof and completed onboarding metadata.
// Matching the typed key is insufficient: the newly validated bound route must
// match the retained profile pin. No prior key or successful session is restored.
function reentryDigest(key,profileId,pin){
  return createHash('sha256').update(JSON.stringify([key.trim().toUpperCase(),profileId,pin.id,pin.country])).digest('hex')
 }
function makeReentry(prior,profileId,seal){
  const p=prior.proOnboarding,pin=prior.assignedRoute
  if(prior.lastVerifiedPlan!=='pro'||typeof prior.licenseKey!=='string'||!prior.licenseKey.trim()||
     p?.version!==1||p.profileId!==profileId||!['done','legacy'].includes(p.status)||
     !require('./working-profiles').isId(pin?.id)||pin.id==='primary'||!country(pin.country)||!prior.routeEnc||
     p.status==='done'&&p.route!==pin.id&&p.route!=='legacy-assigned')return null
  let proof
  try{proof=seal(reentryDigest(prior.licenseKey,profileId,pin))}catch{return null}
  return typeof proof==='string'&&proof?{version:1,profileId,routeId:pin.id,country:pin.country,proof,record:p}:null
 }
function resumeReentry(prior,profileId,key,validated,unseal){
  const r=prior.subscriptionReentry,pin=prior.assignedRoute
  if(!pin||r?.version!==1||r.profileId!==profileId||r.routeId!==pin.id||r.country!==pin.country||
     !prior.routeEnc||validated?.license?.plan!=='pro'||
     r.record?.profileId!==profileId||r.record?.version!==1||!['done','legacy'].includes(r.record.status)||
     r.record.status==='done'&&r.record.route!==pin.id&&r.record.route!=='legacy-assigned')return prior
  try{
   const assigned=route.assertAssigned(validated,profileId,pin.id)
   if(assigned.country!==pin.country||assigned.health==='auth_required'||assigned.connection_verified===false)return prior
   const expected=unseal(r.proof)
   if(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected)||
     !timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(reentryDigest(key,profileId,pin),'hex')))return prior
   return {...prior,licenseKey:key,proOnboarding:r.record,lastVerifiedPlan:'pro'}
  }catch{return prior}
 }
function createProOnboarding({profileId,secondary=false,regionAdvisory=false,load,save,verify,rename,getName=()=> 'Основной',getIdentity=()=>null,inspectEnvironment=()=>({version:1,providers:[]}),current=()=>false,now=Date.now,id=randomUUID}){
 let session=null,record=null,proof=null,lastResult=null,checking=false,generation=0
 const clear=()=>{generation++;session=null;record=null;proof=null;lastResult=null;checking=false}
 const bind=(license,next)=>{clear();session=license;record=next}
 const verified=()=>!!session&&session.license?.plan==='pro'&&current(session)===true&&!secondary
 const required=()=>verified()&&record?.status==='pending'
 const flexible=()=>session?.route?.slot===2&&session.route.region_policy==='flexible'
 const hasRoute=()=>{try{return !!country(session?.route?.country??session?.license?.country)&&!!route.check(session?.proxy)}catch{return false}}
 const slot=()=>({id:SLOT,number:session.route?.slot||1,region:country(session?.route?.country)||display(session?.profile?.country_name)||country(session?.route?.country??session?.license?.country)||'Регион назначает сервер',country:country(session?.route?.country??session?.license?.country),regionPolicy:flexible()?'flexible':'strict',status:hasRoute()?'assigned':'unavailable',configured:hasRoute(),directBlocked:true,protocol:hasRoute()?session.proxy.type:null,providerHealth:providerHealth(session.route?.health,session.route?.healthCheckedAt,now()),connectionVerified:session.route?.connection_verified===true,geoStatus:typeof session.route?.geo_status==='string'&&['verified','country_mismatch','country_conflict','unknown'].includes(session.route.geo_status)?session.route.geo_status:null})
 function status(){
  if(!required())return {required:false}
  return {required:true,regionAdvisory:regionAdvisory===true,desiredProvider:null,environment:inspectEnvironment(),name:nameOf(getName())||'Основной',identity:require('./profile-identity-contract').identity(getIdentity(),{legacy:true}),assigned:hasRoute()?[slot()]:[],secondSlot:session.route?.slot===2?'assigned':'unconfirmed',serverSwitchAvailable:false,checking,connection:checking?{status:'checking'}:lastResult?.ok===true&&(!proof||proof.until<=now())?{status:'expired'}:lastResult||{status:'unknown'},proof:proof&&proof.until>now()?{proofId:proof.id,observedCountry:proof.country,verifiedAt:proof.verifiedAt,expiresAt:proof.until}:null}
 }
 async function checkRoute({slotId}={}){
  requireThat(required()&&slotId===SLOT&&hasRoute(),'Сервер не подтвердил доступный прокси.')
  requireThat(!checking,'Проверка уже выполняется.')
  const g=generation,s=session
  proof=null;lastResult=null;checking=true
  try{
   const expected=country(s.route?.country??s.license.country)
   let result
   try{result=await verify(s.proxy,{flexible:flexible()||regionAdvisory===true})}catch{result=null}
   requireThat(g===generation&&session===s&&required(),'Профиль или подписка изменились.')
   const observed=country(result?.country)
   const advisory=flexible()||regionAdvisory===true
   if(result?.ok!==true||(advisory&&!require('node:net').isIP(result.address))||(!observed&&!advisory)){lastResult={...failure(result?.reason||(!observed&&result?.ok===true?'region-unconfirmed':'transport-error'),result?.httpStatus),status:'unavailable',expectedCountry:expected,observedCountry:observed};return {...lastResult}}
   if(!expected){lastResult={...failure('region-unconfirmed'),status:'unavailable',expectedCountry:null,observedCountry:observed};return {...lastResult}}
   if(expected!==observed&&!advisory){lastResult={ok:false,status:'region-mismatch',reason:'region-mismatch',observedCountry:observed,expectedCountry:expected,message:'Регион проверки не совпадает с назначенным регионом. Проверьте подключение или обратитесь в поддержку.'};return {...lastResult}}
   const geoOnly=s.route?.health==='region_mismatch'&&((flexible()&&s.route?.connection_verified===true)||regionAdvisory===true)
   const providerProblem=providerFailure(geoOnly?null:s.route?.health)
   if(flexible()&&s.route?.connection_verified!==true){lastResult={...failure('comparison-failed'),status:'unavailable',expectedCountry:expected,observedCountry:observed};return {...lastResult}}
   if(providerProblem){lastResult={...failure(providerProblem),status:'unavailable',expectedCountry:expected,observedCountry:observed,geoipConfirmed:true};return {...lastResult}}
   const warning=advisory&&(expected!==observed||geoOnly||flexible()&&s.route?.geo_status!=='verified'||!!result.primaryRegion)
   const at=now();proof={id:id(),country:observed,verifiedAt:at,until:Math.min(at+120000,s.route?.candidate_id&&!s.route.bound?Date.parse(s.route.expires_at):Infinity)}
   lastResult={ok:true,status:warning?'connected-region-unconfirmed':'verified',regionPolicy:flexible()?'flexible':'strict',observedCountry:observed,expectedCountry:expected,...(regionAdvisory===true?{regionAdvisory:true}:{})}
   if(warning){
    lastResult.regionWarning=true
    if(result.primaryRegion)lastResult.primaryRegion={expected:country(result.primaryRegion.expected),observed:country(result.primaryRegion.observed)}
   }
   return {...lastResult,proofId:proof.id,verifiedAt:proof.verifiedAt,expiresAt:proof.until}
  }finally{if(g===generation)checking=false}
 }
 // A rejected bind/post-bind check revokes the old proof; only a new
 // explicit verification may produce another proof.
 function invalidateProof(result={}){
  proof=null;result=result&&typeof result==='object'?result:{}
  const expected=country(session?.route?.country??session?.license?.country),observed=country(result.country??result.observedCountry)
  if(!flexible()&&!regionAdvisory&&expected&&observed&&expected!==observed){lastResult={ok:false,status:'region-mismatch',reason:'region-mismatch',expectedCountry:expected,observedCountry:observed,message:'Регион проверки не совпадает с назначенным регионом. Повторите проверку или обратитесь к администратору.'};return}
  lastResult={...failure(result.reason||'transport-error',result.httpStatus),status:'unavailable',expectedCountry:expected,observedCountry:observed,...(result.geoipConfirmed===true&&observed===expected?{geoipConfirmed:true}:{})}
 }
 function complete({slotId,proofId,name,confirmed,identity,provider,acceptRegionWarning}={},commitDraft=null){
  const title=nameOf(name)
  requireThat(required()&&slotId===SLOT&&confirmed===true&&title,'Подтвердите название и назначенный регион.')
  requireThat(!checking&&proof&&proof.id===proofId&&proof.until>now(),'Проверка подключения устарела. Повторите её.')
  requireThat((!flexible()&&!lastResult?.regionWarning)||acceptRegionWarning===true,'Подтвердите предупреждение о регионе.')
  const wanted=desiredProvider(provider)
  const appearance=identity===undefined?undefined:require('./profile-identity-contract').identity(identity)
  const s=session,g=generation
  if(commitDraft)return commitDraft({name:title,identity:appearance,desiredProvider:wanted,observedCountry:proof.country})
  const next={version:1,profileId,status:'done',completedAt:now(),route:s.route?.id||'legacy-assigned',observedCountry:proof.country,desiredProvider:wanted}
  const renamed=rename(title,appearance,wanted)
  requireThat(renamed!==false&&g===generation&&session===s&&required(),'Профиль изменился.')
  // Save completion only after a real confirmed name update; failure keeps the wizard pending.
  save({...load(),proOnboarding:next})
  record=next;proof=null
  return {ok:true,required:false,name:title,desiredProvider:wanted}
 }
 return {bind,clear,status,required,checkRoute,invalidateProof,complete}
}
module.exports={prepareRecord,makeReentry,resumeReentry,createProOnboarding,SLOT}
