'use strict'
// Test-only harness; run actual packed ASAR with synthetic Electron profiles sequentially.
// On Windows executor a reported app.exit can leave this fixture process hanging.
// Terminate ONLY the child this harness started, and only after its report or timeout.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process')
const root=path.resolve(__dirname,'..'),exe=path.join(root,'node_modules/electron/dist/electron.exe'),version='1.8.7'
const assert=require('node:assert/strict')
const packed=process.argv.includes('--packed'),mode=packed?'packed':'source'
const cleanEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^ND_|^CHECK_ASAR$|^CHATIK_INTERNAL_NEUROOFFICE$/i.test(k)))
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const recoveryHome=path.join(root,'chatik-recovery-fixture-'+mode+'-'+crypto.randomUUID().replace(/-/g,''))
const recoveryEnv={ND_RECOVERY_SOURCE:root,ND_RECOVERY_HOME:recoveryHome,ND_RECOVERY_FIXTURE_CRYPTO:'1',ND_RECOVERY_VIEW:'1',ND_PLANNER_RECOVERY:'1'}
const cases=[
 {name:'new',file:'release-187.cjs',report:'fixture-release-187-'+version+'-'+mode+'.json'},
 {name:'recovery-stop',file:'recovery-desktop.cjs',report:path.join(recoveryHome,'report-stop.json'),env:{...recoveryEnv,ND_RECOVERY_PHASE:'stop'}},
 {name:'recovery-resume',file:'recovery-desktop.cjs',report:path.join(recoveryHome,'report-resume.json'),env:{...recoveryEnv,ND_RECOVERY_PHASE:'resume'}},
 {name:'release185-regression',file:'release-185.cjs',report:'fixture-release-185-'+version+'-'+mode+'.json'},
 {name:'parallel-regression',file:'desktop.cjs',report:'fixture-parallel-chat-'+version+'-'+mode+'.json',env:{ND_CHAT_PARALLEL:'1',ND_PREVIEW:'1'}},
 {name:'light-regression',file:'desktop.cjs',report:'fixture-studio-'+version+'-'+mode+'.json',env:{ND_LIGHT:'1'}},
 {name:'quota-regression',file:'quota-desktop.cjs',report:'quota-card-fixture-preview-'+version+'-'+mode+'.json'},
 {name:'tts-regression',file:'desktop-local-tts.cjs',report:'fixture-local-tts-'+version+'-'+mode+'.json'}
]
async function run(c){
 const report=path.isAbsolute(c.report)?c.report:path.join(root,c.report),started=Date.now(),log=fs.createWriteStream(path.join(root,'qa-187-'+mode+'-'+c.name+'.log'))
 let exited=false,exitCode=null,error=null
 const child=spawn(exe,[path.join(root,'tests',c.file),'--force-prefers-reduced-motion'],{cwd:root,env:{...cleanEnv,...(packed?{CHECK_ASAR:'1'}:{}),...c.env},stdio:['ignore','pipe','pipe'],windowsHide:true})
 child.stdout.pipe(log,{end:false});child.stderr.pipe(log,{end:false})
 child.once('error',e=>{error=e;exited=true})
 child.once('exit',code=>{exited=true;exitCode=code})
 let value
 const deadline=Date.now()+175000
 while(Date.now()<deadline){
  try{if(fs.statSync(report).mtimeMs>=started-1000)value=JSON.parse(fs.readFileSync(report,'utf8'))}catch{}
  if(value||exited)break
  await wait(250)
 }
 if(!value)try{if(fs.statSync(report).mtimeMs>=started-1000)value=JSON.parse(fs.readFileSync(report,'utf8'))}catch{}
 // The report is written only after the actual fixture assertions; give graceful shutdown time.
 if(value&&!exited)await wait(1800)
 if(!exited){child.kill();await wait(350)}
 child.stdout.destroy();child.stderr.destroy();child.unref();log.end()
 const ok=value?.passed===true||value?.ok===true
 const result={name:c.name,passed:!!ok,checks:value?.checks?.length||0,report:path.relative(root,report),error:ok?undefined:value?.error||error?.message||('No valid report; exit '+exitCode)}
 console.log(JSON.stringify(result))
 return result
}
;(async()=>{
 const selected=process.argv.slice(2).filter(x=>!x.startsWith('--')),results=[]
 for(const c of cases.filter(x=>!selected.length||selected.includes(x.name))){
  const r=await run(c);results.push(r)
  fs.writeFileSync(path.join(root,'qa-187-'+mode+'-runner.json'),JSON.stringify({version,mode,recoveryHome,results},null,2))
  if(!r.passed){process.exitCode=1;break}
 }
})().catch(e=>{console.error(e);process.exitCode=1})
