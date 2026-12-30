const {app,safeStorage}=require('electron'),fs=require('fs'),path=require('path'),os=require('os')
const profile=path.join(app.getPath('appData'),'Chatik Pro Local Test'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-gh-'))
fs.copyFileSync(path.join(profile,'Local State'),path.join(temp,'Local State'))
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-background-networking')
app.whenReady().then(async()=>{
 const p=JSON.parse(safeStorage.decryptString(Buffer.from(JSON.parse(fs.readFileSync(path.join(profile,'settings.json'))).routeEnc.slice(4),'base64')))
 const url=p.type+'://'+encodeURIComponent(p.login)+':'+encodeURIComponent(p.password)+'@'+p.host+':'+p.port
 const dir=path.join(app.getPath('documents'),'Chatik GitHub','oooreshnik','NeuroOffice')
 const env={...process.env,HTTP_PROXY:url,HTTPS_PROXY:url,ALL_PROXY:url,NO_PROXY:'localhost,127.0.0.1',GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never',GIT_LFS_SKIP_SMUDGE:'1'}
 const report=s=>fs.appendFileSync('office-check.log',String(s)+'\n')
 report('Starting')
 try{
  const github=require('../main/github')
  const copy=await github.checkout(app.getPath('documents'),github.office,env)
  await require('./office-mcp.cjs')(copy,env,profile,report)
  if(!process.env.STUDIO_CHECK)return app.exit(0)
  report(await github.prepare(copy.root,copy.id,env,undefined,report))
  const child=github.studioEnv(dir,env)
  const r=require('child_process').spawnSync(child.CHATIK_STUDIO_PYTHON,['build.py','office','sheet'],{cwd:path.join(dir,'studio'),env:child,timeout:120000,windowsHide:true})
  report('sheet '+r.status)
  if(r.status)report(String(r.stderr).slice(-400))
 }catch(err){report(err.message.slice(0,200));app.exit(1)}
 app.exit()
}).catch(e=>{fs.appendFileSync('office-check.log',e.name);app.exit(1)})
