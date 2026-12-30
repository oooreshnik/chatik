const {app,safeStorage}=require('electron'),fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto')
const dir=process.env.CHECK_PROFILE||path.join(app.getPath('appData'),'nestdesk-desktop')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ck-route-'))
fs.copyFileSync(path.join(dir,'Local State'),path.join(temp,'Local State'))
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-background-networking')
const file=path.join(dir,'settings.json'),report=path.resolve('fixture-route-status.txt')
app.whenReady().then(async()=>{
 let stage='decode'
 try{
 const raw=fs.readFileSync(file,'utf8'),s=JSON.parse(raw)
 let p=JSON.parse(safeStorage.decryptString(Buffer.from(s.routeEnc.slice(4),'base64')))

 stage='validation'
 const key=fs.readFileSync('../../../outputs/Chatik/Light-Pilot.txt','utf8').trim()
 const hwid='ND-'+crypto.createHash('sha256').update([os.hostname(),os.platform(),os.arch(),os.userInfo().username,os.cpus()[0]?.model||''].join('|')).digest('hex').slice(0,32).toUpperCase()
 const r=await require('../main/route').via(p,'https://nd.start-don.ru/chatik-pilot/v1/license/validate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,hwid,light_protocol:1}),signal:AbortSignal.timeout(14000)})
 const data=JSON.parse(await r.text())
 stage=data.ok?'Light validated':data.error||'license rejected'
 }catch{stage='failed '+stage}
 fs.writeFileSync(report,stage)
 app.exit(0)
})
