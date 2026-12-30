'use strict'
// Only the isolated binary. Never change profile defaults or firewall rules
// for the installed browser, WSL or a system shell.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const exec=require('node:util').promisify(require('node:child_process').execFile)
const denied=()=>Error('Защита Windows не подтверждена. Браузер не запущен. Проверьте брандмауэр и разрешение администратора.')
const powershell=()=>path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
const encoded=s=>Buffer.from(s,'utf16le').toString('base64')
const quoted=s=>"([Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('"+encoded(s)+"')))" 
function policy(file,install){
 if(!/^[a-z]:\\/i.test(file)||!/\\NestDesk\\Network\\(chrome|msedge)\.exe$/i.test(file)||/[\r\n%*?\[\]]/.test(file)||path.win32.normalize(file)!==file)throw denied()
 const id='NestDesk-Browser-'+crypto.createHash('sha256').update(file.toLowerCase()).digest('hex').slice(0,20)
 return "$ErrorActionPreference='Stop'\n$exe="+quoted(file)+"\n$name="+quoted(id)+"\n$install=$"+(install?'true':'false')+"\n"+[
 '$profiles=@(Get-NetFirewallProfile -PolicyStore ActiveStore)',
 "if($profiles.Count -ne 3 -or @($profiles|Where-Object {$_.Enabled -ne 'True'}).Count){exit 2}",
 "$remote=@('0.0.0.0-127.0.0.0','127.0.0.2-255.255.255.255','::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff')",
 'function Test-NestProtection {',
 ' $r=Get-NetFirewallRule -PolicyStore ActiveStore -Name $name -ErrorAction SilentlyContinue',
 " if(!$r -or $r.Enabled -ne 'True' -or $r.Direction -ne 'Outbound' -or $r.Action -ne 'Block' -or $r.Profile -ne 'Any'){return $false}",
 ' if(($r|Get-NetFirewallApplicationFilter).Program -ne $exe){return $false}',
 ' $ports=$r|Get-NetFirewallPortFilter',
 " if($ports.Protocol -ne 'Any' -or $ports.RemotePort -ne 'Any' -or $ports.LocalPort -ne 'Any'){return $false}",
 ' $address=$r|Get-NetFirewallAddressFilter',
 " if($address.LocalAddress -ne 'Any'){return $false}",
 ' return !(Compare-Object @($address.RemoteAddress) $remote)',
 '}',
 'if(Test-NestProtection){exit 0}',
 'if(!$install){exit 4}',
 'if(Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue){exit 3}',
 "New-NetFirewallRule -Name $name -DisplayName 'NestDesk - isolated browser outbound' -Program $exe -Enabled True -Profile Any -Direction Outbound -Action Block -RemoteAddress $remote | Out-Null",
 'if(Test-NestProtection){exit 0}',
 'exit 4'].join('\n')
}
async function run(script,timeout=30000){
 await exec(powershell(),['-NoProfile','-NonInteractive','-EncodedCommand',encoded(script)],{windowsHide:true,timeout})
}
async function authorize(file){
 try{await run(policy(file,false));return}catch{}
 const admin=encoded(policy(file,true))
 const command="$p=Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList '-NoProfile -NonInteractive -EncodedCommand "+admin+"' -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ErrorAction Stop; exit $p.ExitCode"
 try{await run(command,120000)}catch{throw denied()}
}
async function prepare(source){
 const name=path.basename(source),version=(await exec(powershell(),['-NoProfile','-NonInteractive','-Command',"(Get-Item -LiteralPath "+quoted(source)+").VersionInfo.ProductVersion"],{windowsHide:true,timeout:12000})).stdout.trim()
 if(!/^\d+\.\d+\.\d+\.\d+$/.test(version)||!['chrome.exe','msedge.exe'].includes(name))throw denied()
 const directory=path.join(process.env.LOCALAPPDATA,'NestDesk','Network'),bin=path.join(directory,name)
 await fs.promises.mkdir(directory,{recursive:true})
 if(fs.realpathSync.native(directory).toLowerCase()!==directory.toLowerCase())throw denied()
 await authorize(bin)
 const from=path.join(path.dirname(source),version),to=path.join(directory,version)
 if(!fs.existsSync(to)){
  const stage=await fs.promises.mkdtemp(path.join(directory,'install-'))
  await fs.promises.cp(from,stage,{recursive:true,filter:f=>!fs.lstatSync(f).isSymbolicLink()})
  await fs.promises.rename(stage,to)
 }
 const hash=async f=>crypto.createHash('sha256').update(await fs.promises.readFile(f)).digest('hex')
 if(!fs.existsSync(bin)||await hash(bin)!==await hash(source)){
  const tmp=bin+'.'+crypto.randomUUID()
  await fs.promises.copyFile(source,tmp,fs.constants.COPYFILE_EXCL)
  await fs.promises.rename(tmp,bin)
 }
 if(fs.realpathSync.native(bin).toLowerCase()!==bin.toLowerCase()||await hash(bin)!==await hash(source))throw denied()
 return bin
}
module.exports={prepare,policy}
