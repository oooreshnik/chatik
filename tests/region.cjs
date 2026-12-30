const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {executable,args}=require('../main/browser'),{spawn}=require('node:child_process')
const {region,switches,configure}=require('../main/region')
const location=region({locale:'nl_NL',timezone:'Europe/Amsterdam'})
test('invalid region rejected and canonical locale',()=>{
 assert.equal(location.locale,'nl-NL')
 assert.throws(()=>region({timezone:'Wrong',locale:'en_US'}))
})
test('real chromium isolated profile language, zone and seasonal offsets',{skip:!process.env.ND_CHROME_TEST,timeout:35000},async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nd-reg-'))
 const child=spawn(executable().bin,['--headless=new',...switches(location),...args(dir,1,'about:blank')],{stdio:['ignore','ignore','pipe','pipe','pipe']})
 child.stderr.resume()
 const ctl=configure(child,location,()=>{})
 t.after(async()=>{
  ctl.close()
  await new Promise(ok=>setTimeout(ok,800))
  if(child.exitCode===null)child.kill()
  if(path.dirname(dir)===os.tmpdir()&&path.basename(dir).startsWith('nd-reg-'))fs.rmSync(dir,{recursive:true,maxRetries:5,force:true})
 })
 await ctl.ready()
 for(let n=0;n<2;n++){
  const {targetId}=await ctl.open('data:text/html,<title>Time</title>')
  await new Promise(ok=>setTimeout(ok,800))
  const id=[...ctl.pages].find(x=>x[1]===targetId)?.[0]
  assert(id)
  const {result}=await ctl.rpc('Runtime.evaluate',{expression:"[navigator.language,Intl.DateTimeFormat().resolvedOptions().locale,Intl.DateTimeFormat().resolvedOptions().timeZone,new Date('2026-01-15T00:00Z').getTimezoneOffset(),new Date('2026-07-15T00:00Z').getTimezoneOffset()]",returnByValue:true},id)
  assert.deepEqual(result.value,['nl-NL','nl-NL','Europe/Amsterdam',-60,-120])
 }
})
