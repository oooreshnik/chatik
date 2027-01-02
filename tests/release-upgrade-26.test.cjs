'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const release=require('../main/release-contract'),profiles=require('../main/working-profiles')
const route=require('../main/route'),runtime=require('../main/codex-runtime'),{createProfileOnboarding}=require('../main/new-profile-onboarding'),{SLOT}=require('../main/pro-onboarding')
const version='3.1.0-preview.1',old='3.0.0-preview.2',entitled=()=>true
const uuid=()=>crypto.randomUUID()
const encrypt=x=>'fixture-sealed:'+Buffer.from(x).toString('base64')
const decrypt=x=>Buffer.from(x.slice('fixture-sealed:'.length),'base64').toString('utf8')
function fixture(fn){
 const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-upgrade-26-fixture-'))
 return Promise.resolve().then(()=>fn(root)).finally(()=>fs.rmSync(root,{recursive:true,force:true}))
}
const write=(file,value)=>fs.writeFileSync(file,typeof value==='string'?value:JSON.stringify(value))
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex')
function snapshot(files){return files.map(f=>digest(fs.readFileSync(f)))}
function boundFixture(home,alive=()=>false){
 const registry=profiles.registry(home,{alive})
 const primaryId=uuid(),secondaryId=uuid(),secondRoute=uuid(),candidate=uuid()
 const firstProxy={type:'http',host:'primary.invalid',port:1234,login:'fixture-primary',password:'fixture-primary-pass'}
 const secondProxy={type:'http',host:'second.invalid',port:2345,login:'fixture-secondary',password:'fixture-secondary-pass'}
 const firstPin={id:primaryId,country:'DE'},secondPin={id:secondRoute,country:'FR',candidateId:candidate,region_policy:'flexible'}
 const record=registry.handle('create',{id:secondaryId,name:'Старый профиль 2.5',routeBinding:secondPin,desiredProvider:'codex'},'primary',entitled)
 const dir=registry.profileDir(record.id)
 const rows=[{id:'primary',dir:home,pin:firstPin,proxy:firstProxy,plan:'pro'},
  {id:secondaryId,dir,pin:secondPin,proxy:secondProxy,plan:'pro'}]
 const settingsFile=row=>path.join(row.dir,'settings.json')
 const files=[path.join(home,'working-profiles-v1.json')]
 for(const row of rows){
  write(settingsFile(row),{licenseKey:'fixture-license',routeRequired:true,routeEnc:encrypt(JSON.stringify(row.proxy)),assignedRoute:row.pin,proOnboarding:{version:1,profileId:row.id,status:'complete'}})
  const chat=path.join(row.dir,'workspace-v1.bin');write(chat,'fixture encrypted history '+row.id)
  const cli=path.join(row.dir,'codex-home');fs.mkdirSync(cli,{recursive:true})
  const auth=path.join(cli,'auth.json');write(auth,{synthetic:'account-'+row.id})
  files.push(settingsFile(row),chat,auth)
 }
 return {registry,rows,files,settingsFile,record,firstPin,secondPin}
}
test('3.1.0 package identity remains the 2.5 AppData / installer lineage; preview advisory is exact',()=>{
 const pkg=require('../package.json'),config=require('../config.json')
 assert.equal(release.verifyBuildIdentity(pkg,config),true)
 assert.equal(pkg.build.appId,'com.nestdesk.desktop.preview25')
 assert.equal(pkg.build.productName,'Чатик Preview 2.5')
 assert.equal(pkg.version,version);assert.equal(config.displayVersion,version)
 for(const v of ['3.0.0-preview.1',old,'2.9.0-preview.2','2.8.2-preview.1','2.9.0-preview.1','2.8.0-preview.1','2.7.0-preview.3','2.7.0-preview.2','2.7.0-preview.1','2.6.0-preview.1','2.5.0-preview.2'])assert.equal(release.regionAdvisory(v),true)
 for(const v of [version,'3.0.0','3.0.0-preview.3','3.0.0-preview.02','3.0.0-preview.01','3.0.0-preview.1x','2.8.1-preview.1','2.9.0','2.9.0-preview.3','2.8.2','2.8.2-preview.2','2.8.1','2.5.0-preview.1','2.6.0','2.6.0-preview.2','2.7.0','2.7.0-preview.4','2.8.0','2.8.0-preview.2','2.8.0-preview.01','2.8.0-preview.1x',null])assert.equal(release.regionAdvisory(v),false)
 for(const change of [{appId:'com.nestdesk.desktop.preview28'},{productName:'Чатик Preview 2.8'},{buildVersion:'2.7.0.3'},{artifactName:'other.exe'}]){
  assert.throws(()=>release.verifyBuildIdentity({...pkg,build:{...pkg.build,...change}},config),/Release identity/)
 }
 assert.throws(()=>release.verifyBuildIdentity(pkg,{...config,displayVersion:old}),/Release identity/)
 assert.equal(release.compareVersions('2.6.0','2.6.0-preview.1'),1)
 assert.equal(release.compareVersions(old,version),-1)
})
test('upgrade of primary plus already-bound secondary preserves registry IDs, route pins, encrypted local histories and distinct auth',()=>fixture(async home=>{
 const f=boundFixture(home),before=snapshot(f.files)
 assert.equal(release.recordUpgrade(home,old,{now:()=>999}).status,'recorded')
 const r=release.recordUpgrade(home,version,{now:()=>1000})
 assert.equal(r.status,'recorded')
 assert.deepEqual(r.receipt,{schemaVersion:1,lineage:release.LINEAGE,currentVersion:version,previousVersion:old,existingData:true,recordedAt:1000})
 const reread=profiles.registry(home)
 assert.equal(reread.root,home);assert.equal(reread.get(f.record.id).routeBinding.id,f.secondPin.id)
 assert.deepEqual(reread.get(f.record.id).routeBinding,f.secondPin)
 assert.deepEqual(snapshot(f.files),before)
 assert.equal(release.recordUpgrade(home,version,{now:()=>5000}).status,'unchanged')
 assert.equal(read(path.join(home,release.RECEIPT)).recordedAt,1000)
 // Confirm both profile pins over their own synthetic protected transport,
 // without copying credentials, calling direct or silently repinning.
 for(const row of f.rows){
  const saved=read(f.settingsFile(row)),secondary=row.id!=='primary'
  const response={ok:true,license:{plan:'pro',country:'DE',expires_at:'2035-01-01'},proxy:row.proxy,
   route:{id:row.pin.id,country:row.pin.country,profile_id:row.id,slot:secondary?2:1,protocol:2,bound:true,connection_verified:true,
     ...(secondary?{candidate_id:row.pin.candidateId,region_policy:'flexible'}:{})}}
  let server=response,calls=0
  const validate=route.licensing({endpoint:'https://fixture.invalid/v1/license/validate',load:()=>saved,save:()=>assert.fail('automatic write'),
   enc:encrypt,dec:decrypt,profileId:row.id,binding:secondary?row.pin:undefined,deferSave:true,
   direct:async()=>assert.fail('direct fallback'),request:async(p,url,opts)=>{
    calls++;assert.deepEqual(p,row.proxy);assert.equal(url,'https://fixture.invalid/v1/license/validate')
    const body=JSON.parse(opts.body);assert.equal(body.profile_id,row.id);assert.equal(body.route_id,row.pin.id)
    return {text:async()=>JSON.stringify(server)}
   }})
  const result=await validate('fixture-license','fixture-device')
  assert.deepEqual(result[route.pendingSettings].assignedRoute,row.pin)
  assert.deepEqual(JSON.parse(decrypt(result[route.pendingSettings].routeEnc)),row.proxy)
  server={...response,proxy:{...row.proxy,host:'rogue.invalid'}}
  await assert.rejects(validate('fixture-license','fixture-device'))
  server={...response,route:{...response.route,id:uuid()}}
  await assert.rejects(validate('fixture-license','fixture-device'))
  if(secondary){
   server={...response,route:{...response.route,health:'region_mismatch'}}
   await validate('fixture-license','fixture-device')
   server={...response,route:{...response.route,connection_verified:false,health:'region_mismatch'}}
   await assert.rejects(validate('fixture-license','fixture-device'),/проверка прокси устарела/)
   server={...response,route:{...response.route,health:'auth_required'}}
   await assert.rejects(validate('fixture-license','fixture-device'),/407/)
  }
  assert.equal(calls,secondary?6:3)
  const env=runtime.environment(row.dir,{OPENAI_API_KEY:'synthetic-should-not-leak',CODEX_HOME:'foreign'})
  assert.equal(env.CODEX_HOME,path.join(row.dir,'codex-home'));assert.equal(env.OPENAI_API_KEY,undefined)
 }
 assert.deepEqual(snapshot(f.files),before)
 assert.equal(release.recordUpgrade(home,old).status,'newer-receipt')
 assert.equal(read(path.join(home,release.RECEIPT)).currentVersion,version)
 assert.deepEqual(snapshot(f.files),before)
}))
test('legacy and incompatible active peer windows block update; same-release peers remain independent',()=>fixture(home=>{
 const active=new Set([1001,1002,1003]),f=boundFixture(home,pid=>active.has(pid)),r=f.registry,second=f.record.id
 const legacy=r.begin(second,1002)
 assert.deepEqual(r.releaseConflicts('primary',version),[{id:second,reason:'legacy'}])
 legacy();active.delete(1002);assert.deepEqual(r.releaseConflicts('primary',version),[])
 const stopPrimary=r.begin('primary',1001,version),stopSecond=r.begin(second,1003,version)
 assert.equal(r.list('primary').filter(x=>x.running).length,2)
 assert.deepEqual(r.releaseConflicts('primary',version),[]);assert.deepEqual(r.releaseConflicts(second,version),[])
 assert.deepEqual(r.releaseConflicts('primary','2.6.0-preview.2'),[{id:second,reason:'other-version'}])
 assert.deepEqual(r.releaseConflicts('primary',old),[{id:second,reason:'other-version'}])
 stopSecond();active.delete(1003)
 const marker=path.join(r.profileDir(second),'working-profile-running.json')
 write(marker,'not JSON')
 assert.deepEqual(r.releaseConflicts('primary',version),[{id:second,reason:'uncertain'}])
 assert.throws(()=>r.handle('archive',{id:second},'primary',entitled))
 fs.unlinkSync(marker);stopPrimary();active.delete(1001)
 assert.equal(r.list('primary').filter(x=>x.running).length,0)
}))
test('malformed or hardlinked receipt never overwrites user data, fresh roots do not claim a previous version',()=>fixture(home=>{
 const file=path.join(home,release.RECEIPT),other=path.join(home,'untouched')
 write(other,'fixture');fs.linkSync(other,file)
 assert.throws(()=>release.recordUpgrade(home,version));assert.equal(fs.readFileSync(other,'utf8'),'fixture')
 fs.unlinkSync(file);write(file,'not JSON');assert.throws(()=>release.recordUpgrade(home,version))
 assert.equal(fs.readFileSync(file,'utf8'),'not JSON')
 fs.unlinkSync(file)
 const result=release.recordUpgrade(home,version,{now:()=>12345})
 assert.equal(result.receipt.existingData,false);assert.equal(result.receipt.previousVersion,null)
 assert.equal(result.receipt.currentVersion,version)
}))
test('symlink receipt fails closed; Windows privilege absence skips only link creation',t=>fixture(home=>{
 const file=path.join(home,release.RECEIPT),other=path.join(home,'untouched')
 write(other,'fixture')
 try{fs.symlinkSync(other,file,'file')}catch(e){
  if(process.platform==='win32'&&['EPERM','EACCES'].includes(e?.code)){t.skip('Windows fixture cannot create a symlink without privilege; hardlink and corruption tested separately');return}
  throw e
 }
 assert.throws(()=>release.recordUpgrade(home,version));assert(fs.lstatSync(file).isSymbolicLink())
 assert.equal(fs.readFileSync(other,'utf8'),'fixture')
}))
test('occupied old slot reports explicit recovery without credential copying, detachment, new route or save',async()=>{
 const primary={ok:true,license:{plan:'pro',country:'DE',expires_at:'2035-01-01'},route:{id:uuid(),country:'DE',slot:1,bound:true,protocol:2,profile_id:'primary',manual_secondary_available:true},
  proxy:{type:'http',host:'primary.invalid',port:1234}}
 let calls=[],saves=0,creates=0,verify=0
 const wizard=createProfileOnboarding({session:()=>primary,authorized:()=>true,create:()=>{creates++;assert.fail('unexpected create')},
  verify:async()=>{verify++;assert.fail('unexpected verify')},load:()=>({}),save:()=>{saves++;assert.fail('unexpected save')},
  routeRequest:async cmd=>{calls.push(cmd);return {ok:false,error:'OCCUPIED',proxy:{password:'fixture-secret'},oldProfileId:'fixture-old'}}})
 const start=await wizard.handle('create:start'),result=await wizard.handle('create:routes',{draftId:start.draftId})
 assert.equal(result.routeErrorCode,'OCCUPIED');assert.equal(result.recoveryRequired,'occupied-secondary')
 assert.match(result.routeError,/предыдущей версии/);assert.match(result.routeError,/администратору/);assert.match(result.routeError,/автоматически не переносятся/)
 assert.deepEqual(result.assigned,[]);assert.deepEqual(result.candidates,[])
 assert(!JSON.stringify(result).includes('fixture-secret'));assert(!JSON.stringify(result).includes('fixture-old'))
 assert.equal(calls.length,1);assert.equal(calls[0].action,'list')
 await assert.rejects(wizard.handle('create:complete',{draftId:start.draftId,slotId:SLOT,confirmed:true,name:'No proof',provider:'codex'}))
 assert.deepEqual([creates,saves,verify],[0,0,0])
})
test('managed CLI reuse covers exact 2.4 and 2.5 roots only; current profile auth remains isolated',()=>fixture(home=>{
 const appData=home,root=path.join(home,release.DATA_NAME),base=path.join(root,'working-profiles-v1',uuid())
 fs.mkdirSync(base,{recursive:true})
 const choices=runtime.candidates({base,root,appData,env:{PATH:''},platform:'win32',arch:'x64'})
 for(const n of ['nestdesk-desktop','Чатик Preview 2.3','Чатик Preview 2.4']){
  const bin=path.join(home,n,runtime.managedName,runtime.vendor,'bin','codex.exe')
  const hit=choices.find(x=>x.bin===bin);assert(hit?.managed);assert.equal(hit.source,'shared')
 }
 assert(choices.some(x=>x.bin.startsWith(root+path.sep)&&x.managed))
 assert(choices.every(x=>!x.bin.includes('codex-home')))
 for(const odd of [path.join(home,'NotChatik'),path.join(home,'nested',release.DATA_NAME)]){
  assert(runtime.candidates({base:odd,root:odd,appData,env:{PATH:''},platform:'win32',arch:'x64'}).every(x=>x.bin.startsWith(odd+path.sep)))
 }
 assert.equal(runtime.environment(base,{}).CODEX_HOME,path.join(base,'codex-home'))
}))
