const fs=require('fs'),crypto=require('crypto')
const api='https://dolphin-anty-api.com'
function extractUA(body){
  for(const root of [body,body?.data,body?.data?.[0],body?.[0]]){
    for(const item of [root?.value?.value,root?.value,root?.useragent?.value,root?.useragent,root?.userAgent,root]){
      if(typeof item==='string' && /^Mozilla\/5\.0 .+Chrome\/\d+/.test(item.trim()))return item.trim()
    }
  }
  throw Error('Dolphin не вернул User-Agent. Профиль не создан.')
}
function checked({status,body},stage){
  if(status<200||status>=300||!body||body.success===false||body.error||body.raw){
    const code=body?.error?.code||body?.error?.type||''
    const detail=String(body?.error?.text||body?.message||'').match(/Check the required parameter \[\w+\]/i)?.[0]
    throw Error([stage,'HTTP '+status,/^[A-Z0-9_]+$/.test(code)?code:'',detail].filter(Boolean).join(' · '))
  }
  return body
}
function makeClient({request,file}){
 let pending
 async function open({token,proxy,platform,licenseKey,create}){
   if(!token||!licenseKey||!proxy?.host)throw Error('Проверьте токен и подписку')
   const key=crypto.createHash('sha256').update(JSON.stringify([licenseKey,proxy.type,proxy.host,proxy.port,proxy.login])).digest('hex')
   const map=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{}
   let id=map[key]
   if(!id){
     if(!create)throw Error('Сначала нажмите «Подключить и создать профиль» в разделе «Браузер».')
     const os=platform==='MacOS'?'macos':'windows'
     const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'}
     const call=async(path,stage,options={})=>checked(await request(api+path,{headers,redirect:'error',...options}),stage)
     const ua=extractUA(await call('/fingerprints/useragent?browser_type=anty&browser_version=140&platform='+os,'User-Agent'))
     const gl=await call('/fingerprints/webgl?browser_type=anty&platform='+os,'WebGL')
     const gpu=[gl.value,gl.data?.value,gl.data,gl,gl.value?.value,{vendor:gl.webglUnmaskedVendor||gl.webgl_unmasked_vendor,renderer:gl.webglUnmaskedRenderer||gl.webgl_unmasked_renderer}].find(g=>g?.vendor&&g?.renderer)
     if(!gpu)throw Error('Dolphin не вернул параметры WebGL. Профиль не создан.')
     const body={
       name:'NestDesk-Claude',platform:os,browserType:'anty',mainWebsite:'',
       proxy:{type:proxy.type,host:proxy.host,port:Number(proxy.port),login:proxy.login||'',password:proxy.password||'',name:'NestDesk'},
       useragent:{mode:'manual',value:ua},
       timezone:{mode:'auto',value:null},locale:{mode:'auto',value:null},
       webrtc:{mode:'altered',ipAddress:null},canvas:{mode:'real'},webgl:{mode:'real'},
       webglInfo:{mode:'manual',vendor:gpu.vendor,renderer:gpu.renderer,webgl2Maximum:typeof gpu.webgl2Maximum==='object'?JSON.stringify(gpu.webgl2Maximum):gpu.webgl2Maximum},
       cpu:{mode:'manual',value:4},memory:{mode:'manual',value:8},screen:{mode:null,resolution:null},doNotTrack:false,
       ...(os==='windows'?{osVersion:'10'}:{})
     }
     const r=await call('/browser_profiles','Создание профиля',{method:'POST',body:JSON.stringify(body)})
     id=r.browserProfileId??r.id??r.data?.id??r.data?.browserProfileId
     if(!/^\d+$/.test(String(id)))throw Error('Dolphin не вернул ID. Проверьте список профилей до повторной попытки.')
     map[key]=String(id)
     fs.writeFileSync(file+'.tmp',JSON.stringify(map))
     fs.renameSync(file+'.tmp',file)
   }
   if(!/^\d+$/.test(String(id)))throw Error('Некорректный ID профиля')
   try{
     const result=await request('http://127.0.0.1:3001/v1.0/browser_profiles/'+id+'/start',{redirect:'error'},90000)
     if(result.status===409&&result.body?.code==='PROFILE_ALREADY_RUNNING')return {id,already:true}
     const r=checked(result,'Запуск профиля')
     if(r.success!==true)throw Error('Dolphin не подтвердил запуск')
     return {id}
   }catch(e){throw Error('Профиль '+id+' сохранён. '+e.message+' Проверьте окно Dolphin и повторите открытие.')}
 }
 return args=>pending ||= open(args).finally(()=>pending=null)
}

const path=require('path').win32
const {execFile,spawn}=require('child_process')
function validLogin(raw){
 try{
   const u=new URL(raw)
   return !/[\s"\\]/.test(raw)&&!u.username&&!u.password&&
     ['https://claude.ai','https://platform.claude.com','https://console.anthropic.com','https://claude.com'].includes(u.origin)&&
     u.protocol==='https:'&&/^\/oauth\/authorize\/?$/.test(u.pathname)&&(u.searchParams.has('state')||
       (u.origin==='https://claude.ai'&&!u.hash&&/^\?[A-Za-z0-9_-]{43,96}$/.test(u.search)))
 }catch{return false}
}
function selectProfile(base,id,items){
 if(!/^\d+$/.test(String(id)))return
 const dir=path.join(base,'dolphin_anty','browser_profiles',String(id),'data_dir')
 const browser=path.join(base,'dolphin_anty','browser')
 return items.find(p=>p?.dir?.toLowerCase()===dir.toLowerCase()&&p.exe&&
   path.basename(p.exe).toLowerCase()==='anty.exe'&&
   path.dirname(path.dirname(p.exe)).toLowerCase()===browser.toLowerCase()&&Number.isInteger(p.pid)&&p.pid>0)
}
async function runningProfile(base,id,attempts=1){
 const script=String.raw`[Console]::OutputEncoding=[Text.Encoding]::UTF8
 Get-CimInstance Win32_Process -Filter "Name='anty.exe'" | Where-Object {
   $_.CommandLine -notmatch '--type=' -and $_.CommandLine -match '--proxy-server='
 } | ForEach-Object {
   if($_.CommandLine -match '--user-data-dir=(.+?)(?="| --|$)'){
     [pscustomobject]@{dir=$Matches[1];exe=$_.ExecutablePath;pid=$_.ProcessId}
   }
 } | ConvertTo-Json -Compress`
 for(let i=0;i<attempts;i++){
   const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
   const {stdout}=await require('util').promisify(execFile)(ps,['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:6000})
   const profile=selectProfile(base,id,[].concat(JSON.parse(stdout.trim()||'[]')))
   if(profile)return profile
   if(i+1<attempts)await new Promise(r=>setTimeout(r,500))
 }
 throw Error('Не удалось подтвердить запуск профиля Dolphin с прокси. Откройте его в разделе «Браузер» и повторите вход.')
}
function validCodex(raw,device=false){
 if(device)return raw==='https://auth.openai.com/codex/device'
 try{
  if(typeof raw!=='string'||/[\s"\\]/.test(raw))return false
  const u=new URL(raw)
  if(u.origin!=='https://auth.openai.com'||u.username||u.password||u.pathname!=='/oauth/authorize'||!u.searchParams.get('state'))return false
  const redirects=u.searchParams.getAll('redirect_uri')
  return redirects.length===1&&/^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}\/auth\/callback$/.test(redirects[0])
 }catch{return false}
}
// Only target native controls owned by the confirmed profile process.
const newTabScript=String.raw`$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class NdTab { [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,int m,int w,int l); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); }'
$proc=Get-Process -Id $env:ND_TAB_PID
$hw=$proc.MainWindowHandle
for($i=0;!$hw -and $i -lt 30;$i++){Start-Sleep -Milliseconds 200;$proc.Refresh();$hw=$proc.MainWindowHandle}
if(!$hw -or $proc.ProcessName -ne 'anty'){exit 2}
$root=[System.Windows.Automation.AutomationElement]::FromHandle($hw)
$cond=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty,$proc.Id)
function Elements { $root.FindAll([System.Windows.Automation.TreeScope]::Descendants,$cond) }
function Bar { Elements | Where-Object {$_.Current.ClassName -eq 'OmniboxViewViews'} | Select-Object -First 1 }
function ValueOf($bar){$bar.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)}
function Tabs { @(Elements | Where-Object {$_.Current.ControlType -eq [System.Windows.Automation.ControlType]::TabItem}).Count }
$before=Tabs
$new=Elements | Where-Object {$_.Current.ClassName -match '^(TabStripControlButton|NewTabButton)$' -and $_.Current.Name -match 'New tab|Новая вкладка|Открыть новую вкладку|Ctrl\+T\b'} | Select-Object -First 1
if(!$new){exit 3}
[void][NdTab]::SetForegroundWindow($hw)
$new.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
for($i=0;$i -lt 20;$i++){
 Start-Sleep -Milliseconds 120
 $bar=Bar
 if((Tabs) -gt $before -and $bar -and !(ValueOf $bar).Current.Value){break}
}
if($i -ge 20){exit 4}
$bar.SetFocus()
$value=ValueOf $bar
$address=[Console]::ReadLine()
if(!$address -or $value.Current.Value -or (Tabs) -ne ($before+1)){exit 5}
$value.SetValue($address)
Start-Sleep -Milliseconds 120
if($value.Current.Value -ne $address -or !$bar.Current.HasKeyboardFocus -or $proc.HasExited -or $proc.MainWindowHandle -ne $hw){exit 5}
[void][NdTab]::PostMessage($hw,256,13,1835009)
[void][NdTab]::PostMessage($hw,257,13,-1071906815)
for($i=0;$i -lt 40;$i++){
 Start-Sleep -Milliseconds 200
 $current=(ValueOf (Bar)).Current.Value
 if($i -ge 3 -and $current -match '^(https://)?(auth\.openai\.com|chatgpt\.com)(/|$)' -and !(Bar).Current.HasKeyboardFocus){'verified';exit 0}
}
exit 6
`
function openCodexTab(pid,url,signal){
 const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const script=Buffer.from(newTabScript,'utf16le').toString('base64')
 return new Promise((resolve,reject)=>{
  const child=execFile(exe,['-NoProfile','-NonInteractive','-EncodedCommand',script],
   {windowsHide:true,timeout:24000,signal,env:{...process.env,ND_TAB_PID:String(pid)}},
   (err,out)=>!err&&out.trim()==='verified'?resolve():reject(Error('Dolphin не подтвердил открытие вкладки')))
  child.stdin.on('error',()=>{})
  child.stdin.end(url+'\n')
 })
}
async function openLogin(base,target,url,provider='claude',signal){
 if(!(provider==='codex'?(validCodex(url)||validCodex(url,true)):validLogin(url))||!/^\d+:\d+$/.test(target))throw Error('Недопустимый запрос входа')
 const [id,pid]=target.split(':')
 const p=await runningProfile(base,id)
 if(p.pid!==Number(pid))throw Error('Профиль изменился')
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^((https?|all|no)_proxy$|browser$|codex_|openai_|nestdesk_|claude|anthropic)/i.test(k)))
 signal?.throwIfAborted()
 process.kill(p.pid,0)
 if(provider==='codex')return openCodexTab(p.pid,url,signal)
 await new Promise((resolve,reject)=>{
   const child=spawn(p.exe,['--user-data-dir='+p.dir,'--new-tab',url],{cwd:path.dirname(p.exe),env,stdio:'ignore',windowsHide:true})
   child.once('error',reject)
   child.once('exit',code=>code===0?resolve():reject(Error('Dolphin не открыл вкладку')))
 })
}
module.exports={makeClient,extractUA,validLogin,validCodex,selectProfile,runningProfile,openLogin}


