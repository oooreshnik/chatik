'use strict'
// Test-only transport for historical renderer fixtures.
const {randomUUID}=require('node:crypto')
module.exports=function routes(primary,country){
 primary.license.country=country
 primary.route={id:randomUUID(),country,slot:1,bound:true,protocol:2,profile_id:'primary'}
 const secondId=randomUUID(),second={...primary.proxy,host:'second.invalid'}
 let bound
 return {
  async routeRequest({action,profileId,primaryId,routeId}){
   if(primaryId!==primary.route.id||bound&&bound!==profileId)return {ok:false,error:'OCCUPIED'}
   if(action==='bind'){
    if(routeId!==secondId)throw Error('wrong route')
    bound=profileId
   }
   return {...primary,proxy:second,route:{id:secondId,slot:2,bound:!!bound,protocol:2,profile_id:profileId,country}}
  },
  async verify(proxy){
   if(proxy!==primary.proxy&&proxy!==second)throw Error('unexpected route')
   return {ok:true,country,address:proxy===second?'192.0.2.2':'192.0.2.1'}
  }
 }
}
