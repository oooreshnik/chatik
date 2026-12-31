'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),net=require('node:net')
const source=fs.readFileSync(path.join(__dirname,'..','main','main.js'),'utf8')
const begin=source.indexOf("guard('proxy:check',"),end=source.indexOf("guard('dolphin:open',",begin)
assert.ok(begin>=0&&end>begin)
function fixture(regionAdvisory=false){
 let handler,resolve,route={},profile={routeCountry:'DE'},allowed=true,light=false,calls=0
 const frame={},event={senderFrame:frame}
 const context={regionAdvisory,guard:(id,h)=>{assert.equal(id,'proxy:check');handler=h},net,workProfileId:'primary',
  proxy:()=>route,profileInfo:()=>profile,isAuthorized:()=>allowed,lightSession:()=>light,isMainFrame:e=>e===event&&e.senderFrame===frame,
  fetchJson:async url=>{assert.equal(url,'https://ipinfo.io/json');calls++;return new Promise(r=>resolve=r)}}
 vm.runInNewContext(source.slice(begin,end),context)
 return {start:()=>handler(event),resolve:r=>resolve(r),changeRoute:()=>{route={}},changeProfile:()=>{profile={}},lock:()=>{allowed=false},light:()=>{light=true},changeFrame:()=>{event.senderFrame={}},changeWorkProfile:()=>{context.workProfileId='secondary'},calls:()=>calls}
}
const response={status:200,body:{ip:'192.0.2.1',country:'DE',city:'Berlin',password:'fake-private'}}
test('never mark mismatched or unconfirmed region verified',async()=>{
 for(const country of ['NL','XX','ZZ',null]){
  const f=fixture(),p=f.start();f.resolve({...response,body:{...response.body,country}})
  const result=await p
  assert.equal(result.ok,false);assert.equal(result.reason,country==='NL'?'region-mismatch':'region-unconfirmed');assert.equal(result.data,undefined)
 }
})
test('only fresh authorized matching route gives allowlisted verified data',async()=>{
 const f=fixture(),p=f.start();f.resolve(response)
 assert.deepEqual(JSON.parse(JSON.stringify(await p)),{ok:true,data:{ip:'192.0.2.1',country:'DE',city:'Berlin'}})
 assert.equal(f.calls(),1)
})
test('authorized response discarded on route, profile, lock, frame, Light, work-profile change',async()=>{
 for(const change of ['changeRoute','changeProfile','lock','changeFrame','light','changeWorkProfile']){
  const f=fixture(),p=f.start();f[change]();f.resolve(response);assert.deepEqual(JSON.parse(JSON.stringify(await p)),{ok:false},change)
 }
})
test('not authorized at start means no check; partial or HTTP failure cannot become verified',async()=>{
 const f=fixture();f.lock();assert.equal((await f.start()).ok,false);assert.equal(f.calls(),0)
 for(const r of [{...response,status:403},{...response,status:undefined},{status:200,body:{ip:'not-an-ip'}}]){
  const g=fixture(),p=g.start();g.resolve(r);assert.equal((await p).ok,false)
 }
})
