'use strict'
// A same-Windows-user transport key, NOT profile-local Electron OSCrypt.
// DPAPI protects the random AES key at rest. No account keys are transferred.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process')
const MAGIC=Buffer.from('CKB2'),AAD=Buffer.from('Chatik shared profile transport v2')
const MAX=1024*1024,KEY_MAX=8192,cache=new Map()
const same=(a,b)=>process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b)
const req=(v,msg='Shared profile transport unavailable')=>{if(!v)throw Error(msg)}
function dir(p){const s=fs.lstatSync(p);req(s.isDirectory()&&!s.isSymbolicLink()&&same(fs.realpathSync.native(p),p),'Unsafe transport directory');return p}
function file(p){const s=fs.lstatSync(p);req(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size>0&&s.size<=KEY_MAX&&same(fs.realpathSync.native(p),p),'Unsafe transport key file');return p}
// All operations are fixed. Key bytes and paths arrive only over stdin.
const PS="$ErrorActionPreference='Stop'\ntry {\n $q=[Console]::In.ReadToEnd()|ConvertFrom-Json\n if($q.op -eq 'protect' -or $q.op -eq 'unprotect'){\n   Add-Type -AssemblyName System.Security\n   $scope=[Security.Cryptography.DataProtectionScope]::CurrentUser\n   $entropy=[Text.Encoding]::UTF8.GetBytes('Chatik profile transport DPAPI v1')\n   $inputBytes=[Convert]::FromBase64String([string]$q.bytes)\n   if($q.op -eq 'protect'){$out=[Security.Cryptography.ProtectedData]::Protect($inputBytes,$entropy,$scope)}\n   else{$out=[Security.Cryptography.ProtectedData]::Unprotect($inputBytes,$entropy,$scope)}\n   [Console]::Write([Convert]::ToBase64String($out))\n   [Array]::Clear($inputBytes,0,$inputBytes.Length);[Array]::Clear($out,0,$out.Length)\n } elseif($q.op -eq 'acl-init' -or $q.op -eq 'acl-dir' -or $q.op -eq 'acl-file') {\n   $p=[string]$q.path;$item=Get-Item -LiteralPath $p -Force\n   if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'reparse'}\n   $me=[Security.Principal.WindowsIdentity]::GetCurrent().User\n   $system=New-Object Security.Principal.SecurityIdentifier('S-1-5-18')\n   $admins=New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')\n   $allow=@($me.Value,$system.Value,$admins.Value)\n   if($q.op -eq 'acl-init'){\n     if(!$item.PSIsContainer){throw 'not directory'}\n     $acl=New-Object Security.AccessControl.DirectorySecurity\n     $acl.SetAccessRuleProtection($true,$false)\n     foreach($sid in @($me,$system,$admins)){\n       $rule=New-Object Security.AccessControl.FileSystemAccessRule($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')\n       $acl.AddAccessRule($rule)\n     }\n     Set-Acl -LiteralPath $p -AclObject $acl\n   }\n   if(($q.op -eq 'acl-file') -eq $item.PSIsContainer){throw 'type'}\n   $acl=Get-Acl -LiteralPath $p\n   if($item.PSIsContainer -and !$acl.AreAccessRulesProtected){throw 'inheritance'}\n   $owner=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value\n   if($allow -notcontains $owner){throw 'owner'}\n   $mine=$false\n   foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){\n     if($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or $allow -notcontains $rule.IdentityReference.Value){throw 'ACL rule'}\n     if($rule.IdentityReference.Value -eq $me.Value -and ($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -eq [Security.AccessControl.FileSystemRights]::FullControl){$mine=$true}\n   }\n   if(!$mine){throw 'user ACL'}\n   [Console]::Write('ok')\n } else {throw 'operation'}\n} catch { [Console]::Error.Write('Shared transport key unavailable'); exit 1 }"
function nativeOp(op,value){
 req(process.platform==='win32','Shared transport requires Windows DPAPI')
 const system=process.env.SystemRoot;req(typeof system==='string'&&path.isAbsolute(system))
 const exe=path.join(system,'System32','WindowsPowerShell','v1.0','powershell.exe')
 req(fs.existsSync(exe),'Windows DPAPI runtime unavailable')
 const input=op==='protect'||op==='unprotect'?{op,bytes:Buffer.from(value).toString('base64')}:{op,path:value}
 // Windows PowerShell reads redirected stdin in the console code page.
 // Escape UTF-16 code units (including both halves of a surrogate pair).
 const json=JSON.stringify(input).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
 try{return execFileSync(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',PS],{input:json,encoding:'utf8',stdio:'pipe',windowsHide:true,timeout:15000,maxBuffer:16384,env:{SystemRoot:system,WINDIR:system,PATH:path.join(system,'System32'),TEMP:process.env.TEMP||path.join(system,'Temp')}}).trim()}catch{throw Error('Windows shared transport key unavailable')}
}
const defaultNative={
 protect:b=>Buffer.from(nativeOp('protect',b),'base64'),
 unprotect:b=>Buffer.from(nativeOp('unprotect',b),'base64'),
 aclInit:p=>req(nativeOp('acl-init',p)==='ok'),
 aclDir:p=>req(nativeOp('acl-dir',p)==='ok'),
 aclFile:p=>req(nativeOp('acl-file',p)==='ok')
}
function createSharedTransportSafe({base,native=defaultNative}={}){
 const root=dir(path.resolve(base)),keyDir=path.join(root,'profile-transport-key-v1'),keyFile=path.join(keyDir,'transport.dpapi')
 // Do not publish a directory before its ACL has been restricted.
 if(!fs.existsSync(keyDir)){
  const tmp=path.join(root,'.profile-transport-'+crypto.randomUUID())
  fs.mkdirSync(tmp,{mode:0o700})
  try{dir(tmp);native.aclInit(tmp);native.aclDir(tmp);try{fs.renameSync(tmp,keyDir)}catch(e){if(!fs.existsSync(keyDir))throw e}}
  finally{try{fs.rmdirSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}
 }
 dir(keyDir);native.aclDir(keyDir)
 if(!fs.existsSync(keyFile)){
  const raw=crypto.randomBytes(32),tmp=path.join(keyDir,'.key-'+crypto.randomUUID())
  try{
   const sealed=native.protect(raw);req(Buffer.isBuffer(sealed)&&sealed.length>0&&sealed.length<=KEY_MAX)
   fs.writeFileSync(tmp,sealed,{flag:'wx',mode:0o600});native.aclFile(tmp)
   // NTFS link creates destination only if absent; never replace any existing key.
   try{fs.linkSync(tmp,keyFile)}catch(e){if(!fs.existsSync(keyFile))throw e}
  }finally{raw.fill(0);try{fs.unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}
 }
 // Another bootstrapping process may be removing its temporary hardlink.
 let valid=false
 for(let i=0;i<5;i++){try{file(keyFile);valid=true;break}catch(e){if(i===4)throw e;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,25)}}
 req(valid);native.aclFile(keyFile)
 const blob=fs.readFileSync(keyFile),fingerprint=crypto.createHash('sha256').update(blob).digest('hex')
 const cacheKey=process.platform==='win32'?root.toLowerCase():root
 let entry=cache.get(cacheKey)
 if(entry){req(entry.fingerprint===fingerprint,'Shared transport key changed; restart and review')}
 else{const key=native.unprotect(blob);req(Buffer.isBuffer(key)&&key.length===32,'Invalid shared transport key');entry={key,fingerprint};cache.set(cacheKey,entry)}
 const key=entry.key
 return Object.freeze({
  isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'dpapi-shared-aes-gcm',
  encryptString(text){req(typeof text==='string'&&Buffer.byteLength(text,'utf8')<=MAX-32);const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv);c.setAAD(AAD);const ciphertext=Buffer.concat([c.update(text,'utf8'),c.final()]);return Buffer.concat([MAGIC,iv,c.getAuthTag(),ciphertext])},
  decryptString(bytes){req(Buffer.isBuffer(bytes)&&bytes.length>=32&&bytes.length<=MAX&&bytes.subarray(0,4).equals(MAGIC),'Invalid transport ciphertext');const c=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(4,16));c.setAAD(AAD);c.setAuthTag(bytes.subarray(16,32));return Buffer.concat([c.update(bytes.subarray(32)),c.final()]).toString('utf8')}
 })
}
module.exports={createSharedTransportSafe,MAGIC}
