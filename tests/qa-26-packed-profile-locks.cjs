'use strict'
// Electron-only fixture loading exact packaged modules, not the installed app.
// QA26_ASAR must point to the verified standalone build's app.asar. All data
// roots, credentials, pins and task logs here are synthetic temporary fixtures.
const {app,session}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{randomUUID,createHash}=require('node:crypto'),{spawn}=require('node:child_process')
// QA-only selection of a direct project release directory. Never inspect an
// installed app or follow a reparse point outside the verified build.
function releaseOutput(root,manifest,disk){
 const name=process.env.QA_RELEASE_DIR??manifest.build.directories.output
 assert(typeof name==='string'&&/^release-310-preview1(?:-[A-Za-z0-9][A-Za-z0-9._-]{0,80})?$/.test(name),'QA_RELEASE_DIR must be a direct 3.1 release directory name')
 const realRoot=disk.realpathSync.native(root),out=path.join(realRoot,name)
 assert.equal(path.dirname(out),realRoot)
 for(const dir of [out,path.join(out,'win-unpacked'),path.join(out,'win-unpacked','resources')]){
  const st=disk.lstatSync(dir)
  assert(st.isDirectory()&&!st.isSymbolicLink(),'Invalid release directory: '+dir)
  assert.equal(disk.realpathSync.native(dir),dir,'Release path redirects through a link')
 }
 const archive=path.join(out,'win-unpacked','resources','app.asar'),st=disk.lstatSync(archive)
 assert(st.isFile()&&!st.isSymbolicLink()&&disk.realpathSync.native(archive)===archive,'Expected physical release ASAR')
 return out
}
const archive=process.env.QA26_ASAR,disk=require('original-fs'),manifest=require('../package.json')
// Electron's patched fs treats ASAR paths as virtual directories; use physical fs.
const expectedArchive=path.join(releaseOutput(path.resolve(__dirname,'..'),manifest,disk),'win-unpacked','resources','app.asar')
assert(typeof archive==='string'&&path.isAbsolute(archive)&&path.basename(archive)==='app.asar'&&disk.realpathSync.native(archive)===expectedArchive,'Specify the exact QA release ASAR under this project')
const packed=JSON.parse(fs.readFileSync(path.join(archive,'package.json'),'utf8'))
assert.equal(packed.version,'3.1.0-preview.1');assert.equal(packed.productName,'Чатик Preview 2.5')
const moduleAt=name=>require(path.join(archive,'main',name))
const wp=moduleAt('working-profiles.js'),release=moduleAt('release-contract.js'),runtime=moduleAt('codex-runtime.js'),dl=moduleAt('download-center.js')
const version=packed.version,seedVersions=new Map([['f6aff463176a35e4d22992887b7e1377a11c4ef39c6fb2fa13374737199efa71','3.0.0-preview.2'],['e4eb875dffccd3fb5df13e850864e717766fef57e2f2fcdfcd43a795af86642e','2.8.2-preview.1'],['cc51bc9c7fe7a8f4f6175266490f2cb64f5d378eb550f0f508c7a33b164453a0','2.9.0-preview.2'],['1ad0190e6a93598b8cd439b1f2b7c5037ab97b75001460de4e3a248be36368ee','3.0.0-preview.1']]),delay=ms=>new Promise(r=>setTimeout(r,ms))
const put=(p,value)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,value);return p}
const digest=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex')
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE localhost')
function safeFixtureRoot(p){const temp=fs.realpathSync.native(os.tmpdir()),r=fs.realpathSync.native(p);assert.equal(path.dirname(r),temp);assert(path.basename(r).startsWith('chatik26-packed-profiles-'));return r}
function noNetwork(){session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))}
if(process.argv.includes('--qa26-worker')){
 const fixture=safeFixtureRoot(process.env.QA26_PROFILE_FIXTURE),root=path.join(fixture,'Чатик Preview 2.5'),r=wp.registry(root),id=wp.parseProfile(process.argv),base=r.profileDir(id)
 app.setPath('userData',base);const sessionDir=path.join(base,'session-fixture');fs.mkdirSync(sessionDir,{recursive:true});app.setPath('sessionData',sessionDir)
 if(!app.requestSingleInstanceLock()){app.exit(3);return}
 let finish,timer;app.whenReady().then(()=>{noNetwork();assert.deepEqual(r.releaseConflicts(id,version),[]);finish=r.begin(id,process.pid,version)
  if(id==='primary')assert.equal(release.recordUpgrade(root,version).status,'recorded')
  let n=0;timer=setInterval(()=>{if(fs.existsSync(path.join(base,'fixture-stop')))app.quit();else fs.appendFileSync(path.join(base,'fixture-task.log'),++n+'\n')},120)
  app.on('before-quit',()=>{clearInterval(timer);finish()});setTimeout(()=>app.quit(),25000).unref()
 }).catch(e=>{console.error(e.message);app.exit(1)})
}else{
 const fixture=safeFixtureRoot(fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik26-packed-profiles-'))),root=path.join(fixture,'Чатик Preview 2.5'),controller=path.join(fixture,'controller')
 // Optional seed: exact previously verified Windows 2.8.2 or 2.9.0 Preview 2 archive.
 const previous=process.env.QA_PREVIOUS_ASAR,seed=path.join(fixture,'seed',packed.productName)
 fs.mkdirSync(seed,{recursive:true});fs.mkdirSync(controller);fs.mkdirSync(path.join(controller,'session'));app.setPath('userData',controller);app.setPath('sessionData',path.join(controller,'session'))
 let seedProfiles=wp,seedRelease=release,old='3.0.0-preview.2'
 if(previous){
  assert(path.isAbsolute(previous)&&path.basename(previous)==='app.asar')
  const hash=createHash('sha256').update(require('original-fs').readFileSync(previous)).digest('hex');assert(seedVersions.has(hash),'Previous ASAR hash mismatch');old=seedVersions.get(hash)
  assert.equal(require(path.join(previous,'package.json')).version,old)
  seedProfiles=require(path.join(previous,'main','working-profiles.js'))
  seedRelease=require(path.join(previous,'main','release-contract.js'))
 }
 const initial=seedProfiles.registry(seed),id=randomUUID(),primaryPin={id:randomUUID(),country:'DE'},secondPin={id:randomUUID(),country:'NL',candidateId:randomUUID(),region_policy:'flexible'}
 const second=initial.handle('create',{id,name:'Fixture bound secondary',desiredProvider:'codex',routeBinding:secondPin},'primary',()=>true)
 const original=[path.join(seed,'working-profiles-v1.json')]
 for(const [p,pin,tag] of [[seed,primaryPin,'primary'],[initial.profileDir(second.id),secondPin,'secondary']]){
  original.push(put(path.join(p,'settings.json'),JSON.stringify({routeRequired:true,assignedRoute:pin,routeEnc:'synthetic-'+tag})),put(path.join(p,'workspace-v1.bin'),'synthetic history '+tag),put(path.join(p,'codex-home','auth.json'),'synthetic auth '+tag))
 }
 assert.equal(seedRelease.recordUpgrade(seed,old).status,'recorded')
 const before=original.map(digest),saved=original.map(file=>path.join(root,path.relative(seed,file))),children=[]
 fs.cpSync(seed,root,{recursive:true,force:false,errorOnExist:true})
 const r=wp.registry(root),secondary=r.profileDir(second.id)
 assert.deepEqual(saved.map(digest),before)
 const count=p=>{try{return fs.readFileSync(path.join(p,'fixture-task.log'),'utf8').trim().split('\n').filter(Boolean).length}catch{return 0}}
 const until=async(fn,label,max=18000)=>{const end=Date.now()+max;while(Date.now()<end){if(fn())return;await delay(100)}throw Error(label)}
 const start=id=>{const c=spawn(process.execPath,[__filename,'--qa26-worker','--chatik-profile='+id],{env:{...wp.launchEnv(process.env),QA26_ASAR:archive,QA26_PROFILE_FIXTURE:fixture},stdio:'ignore',windowsHide:true});children.push(c);c.on('error',()=>{});return c}
 const stop=async(c,base)=>{put(path.join(base,'fixture-stop'),'1');await until(()=>c.exitCode!==null,'fixture child stop');assert.equal(c.exitCode,0)}
 app.whenReady().then(async()=>{
  noNetwork();const p=start('primary');await until(()=>count(root)>=3,'primary startup');const prior=count(root),s=start(id)
  await until(()=>count(secondary)>=3&&count(root)>prior,'both independent process jobs');assert.equal(r.list('primary').filter(x=>x.running).length,2)
  assert.deepEqual(r.releaseConflicts('primary',version),[]);assert.deepEqual(r.releaseConflicts(id,version),[])
  const receipt=JSON.parse(fs.readFileSync(path.join(root,release.RECEIPT),'utf8'));assert.equal(receipt.currentVersion,version);assert.equal(receipt.previousVersion,old)
  assert.deepEqual(r.get(id).routeBinding,secondPin);assert.deepEqual(saved.map(digest),before)
  // Same known 2.4 executable discovery for both already-bound profile dirs.
  // Text sentinel is never executed: inventory alone is not validation/login.
  const sibling=path.join(fixture,'Чатик Preview 2.4'),bin=put(path.join(sibling,runtime.managedName,runtime.vendor,'bin','codex.exe'),'synthetic damaged package never executed')
  for(const base of [root,secondary]){
   const candidates=runtime.candidates({base,root,appData:fixture,platform:'win32',arch:'x64',env:{Path:''}});assert(candidates.some(x=>x.bin===bin&&x.managed))
   let executed=0;await assert.rejects(runtime.probe({bin,source:'shared',managed:true},base,{}, {execute:async()=>{executed++;throw Error('must not execute')}}));assert.equal(executed,0)
  }
  const oldAppData=process.env.APPDATA;process.env.APPDATA=fixture
  try{for(const base of [root,secondary]){const catalog=dl.inventory({base,root,platform:'win32',arch:'x64',env:{Path:''},home:fixture,dirs:()=>[]});assert.equal(catalog.find(x=>x.id==='codex').status,'detected')}}finally{if(oldAppData===undefined)delete process.env.APPDATA;else process.env.APPDATA=oldAppData}
  const n=count(root);await stop(s,secondary);await until(()=>count(root)>n+1,'primary continued after second exit');await stop(p,root)
  assert.deepEqual(saved.map(digest),before);assert.equal(r.list('primary').length,2);assert.equal(r.list('primary').filter(x=>x.running).length,0)
  assert.deepEqual(original.map(digest),before)
  assert.equal(JSON.parse(fs.readFileSync(path.join(seed,seedRelease.RECEIPT),'utf8')).currentVersion,old)
  console.log('PASS',old,'->',version,previous?'(verified previous ASAR)':'(synthetic receipt)','two copied profiles, native process locks and receipt, no pin/history/auth mutation or duplicate, trusted-name CLI discovery, damaged reject, independent stop')
  app.exit(0)
 }).catch(e=>{console.error(e.stack);for(const c of children)if(c.exitCode===null)c.kill();app.exit(1)})
}
