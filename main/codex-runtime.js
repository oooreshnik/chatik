'use strict'
// Only executable packages can live at the registry root. All CLI operations,
// including local probes, get the current profile's own file-based credentials.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const run=require('node:util').promisify(require('node:child_process').execFile)
const version='0.180.0',vendor=path.join('package','vendor','x86_64-pc-windows-msvc')
const fileStore=['-c','cli_auth_credentials_store="file"']
const managedName='codex-runtime-'+version
// Extracted from the exact npm tarball pinned by SHA-512 in codex.js. 2.1
// discarded that tarball. Authenticate the executable and sidecars before use,
// including when an older installation is first discovered by a new profile.
const managedPins={
 'bin/codex.exe':'1ced3037c27ab68bd7e53e7ef5801293fea743ec7474b6318d2788c8d0bbf9a2',
 'bin/codex-code-mode-host.exe':'117cfe4509a3f0510c40962d47e8032203caf97e3406a9d516306e92118e8936',
 'codex-path/rg.exe':'a140ac0ec5346e6aa59e13bdb09f001237632bafcede54c13b885e08efcecf64',
 'codex-resources/codex-command-runner.exe':'5433b855171d9ee40a76636640fb85a8f036617b63326abfee1a0ad0278a8039',
 'codex-resources/codex-windows-sandbox-setup.exe':'21a047337c2225f5918a37814502984e69df983a3882f740da3787b9a381ca5d',
 'codex-resources/voice/bin/codex-voice-host.exe':'4037eef8c79feac96679134da3f5696205547fa1025fb9d6a23d0997fccbbbd4',
 'codex-package.json':'a43612822644c6a5cad5b18f870bea80be50bc0033eb1e8046ccf4f072d54884',
 'codex-resources/voice/NOTICE.md':'473fcf8ccb68ce726111d016d133f0555adba730d057591512f3f71fb46aeb6e',
 'codex-resources/voice/bin/gio-2.0-0.dll':'8cfa7674b337b7b403a0cacb0d82ab29e0c3ea853bb84b0fff87a0f1f828d5c9',
 'codex-resources/voice/bin/glib-2.0-0.dll':'a35d83be57f4c81355c69dacd0550012e8e66afca93ce3357de1967baa0e0750',
 'codex-resources/voice/bin/gmodule-2.0-0.dll':'ab7f8506073a5dac5e443be4d651807a75764eb750c1194519bea960340094d8',
 'codex-resources/voice/bin/gobject-2.0-0.dll':'af929803f1916b432d614129664b08655912de028341a116c6c6f634ac3af026',
 'codex-resources/voice/bin/gstapp-1.0-0.dll':'71daf6134c1e93b7b5a192684eac8f86195ac6e2b0b040ad0a975548d588728a',
 'codex-resources/voice/bin/gstapp.dll':'19b50181cd4e853f6f5c70e805346f61bfe572b67c2699444a6785bad558bbb7',
 'codex-resources/voice/bin/gstaudio-1.0-0.dll':'60d22bee28effe32e23f84869be2a9184d43bc9d74b28d3a605a3f9f34e40027',
 'codex-resources/voice/bin/gstaudioconvert.dll':'63059241fb13f0fcc6b132caa1c5abc81cd5a8981d36ad1eaeb970b22b434e04',
 'codex-resources/voice/bin/gstaudioresample.dll':'5d46b6dd5afde5a8cc0088a5957a552d71cbb7e9377275559696116897dbf94e',
 'codex-resources/voice/bin/gstbase-1.0-0.dll':'625cfb2599b5e3a0d9ad52bc6938b64ea434d6040c8d10ac6f2cb0bd03ea650f',
 'codex-resources/voice/bin/gstcoreelements.dll':'c576a657092e21efda2b65d02dd6b380a1baa8e642d599d81acc8a6092730809',
 'codex-resources/voice/bin/gstnet-1.0-0.dll':'756bf66441b274499a9b50213a5dbfd14e5719deb8f310368526af5777c31852',
 'codex-resources/voice/bin/gstopus.dll':'f5043c6dec72b37f70d6a72fec753b4b4dc4e7b40432ead98ed095f6160c6ad5',
 'codex-resources/voice/bin/gstpbutils-1.0-0.dll':'bcc00b4775cdd2477ad78d3979e47b732ae8625ab37edf955bba16cac1a339d2',
 'codex-resources/voice/bin/gstreamer-1.0-0.dll':'5e25725fa9d458c666497c7d66c3989e2e504bc10772eba454b00370c581e391',
 'codex-resources/voice/bin/gstrtp-1.0-0.dll':'ef04388054623abee742d57cc388046e7984bca71029a5db357575fcb3ba3396',
 'codex-resources/voice/bin/gstrtp.dll':'a7b6f27b25fb5bd1e3f5dfacd5b0545ff7cdc8412058750b5d022d4e9443ffd4',
 'codex-resources/voice/bin/gstrtpmanager.dll':'4c532bbf3994d98e6df85642edabc6d938c8344d7a238a71f6d34a20919357b4',
 'codex-resources/voice/bin/gsttag-1.0-0.dll':'47c24ef174c4ec98272c71c3e5facb875370526db14a7d811816e9d5dc3eeb42',
 'codex-resources/voice/bin/gstvideo-1.0-0.dll':'c9137d1f6a8b1a1c6e4746bdfb409026c47fa86a498b56540c094bf0abb4854b',
 'codex-resources/voice/bin/intl-8.dll':'4bc0426da0c7f1e7d299777c5ef6be336785792722ffbd21cbeb88dbc2c26e7e',
 'codex-resources/voice/bin/libffi-8.dll':'ae530c04ac685b3dd5d16bcd4edb37277ef77050fcd20dea9dcea51ae78ff15a',
 'codex-resources/voice/bin/opus.dll':'f8923756e84e44815f41ce403ea0bbc1646935b7fa90953af72fa98962a8028e',
 'codex-resources/voice/bin/pcre2-8.dll':'beb4afea42bc399b4442495ac5f1f03042404ad0123dda0045d2536292b0aca0',
 'codex-resources/voice/bin/vcruntime140.dll':'184146852727a9db4eea06178716bec3cdbb1015c911f6b0f915b184ad7775b2',
 'codex-resources/voice/bin/z.dll':'f328bd02b5f7262893d293454cad4c7edd1a20d4e6c0a3ef8c73d7b8d7175607',
 'codex-resources/voice/licenses/LGPL-2.1.txt':'c7ce1276717604c29c5469179a2f368eac42846557be671bb52f4e16e884b2ad',
 'codex-resources/voice/licenses/Opus.txt':'cbd8bd07329a234413710c02b19d22c0cf78fc451882593e817130779b5455e3',
 'codex-resources/voice/licenses/PCRE2.md':'4195c519dcfe4a4ffedc4b8ccc5d49e4dd02efd5ece6b69a4fba5d20080902a9',
 'codex-resources/voice/licenses/libffi.txt':'e2a9b884b1c5d718efd6121457a1fbe7ece431352ca75c901260cef2e7d040e5',
 'codex-resources/voice/licenses/proxy-libintl.txt':'aa092600e3f475f0a55821fb9c529583d8e23e41bf0461254f02fcf94d3a32c2',
 'codex-resources/voice/licenses/sljit.txt':'37c7a090fc61388430d63fc97bf8a22ffce92d3ca2249aac572cfaf411d3070f',
 'codex-resources/voice/licenses/zlib.txt':'439c75ab12b340c5362b9d4b08ff05ec3a4d0eb7667a6fff49a9b16d8795c78e',
 'codex-resources/voice/manifest.json':'f54620f03443124ac003ba1d34e82b9db545d5f786cc41ec6f20bb303b11387e',
 'codex-resources/voice/runtime.json':'07f7c68b5fd43c903408b5b7c559e811f46059dd9693bc0acc06a129792c9392',
 'codex-resources/voice/sources.json':'5613f37012effc3e28cdad52a7c88b9098aaaf7aae43f3cb7199f55ffbb15908',
 'codex-resources/voice/windows-crt.json':'d16939bc85da395ded5411724fed84ffd36810b78d47c756cf094b0956bc3892'
}
const same=(a,b)=>path.relative(a,b)===''
const errors={
 missing:'Codex CLI не найден в Чатике и PATH. Установите CLI или проверьте PATH.',
 incompatible:'Нужен Codex CLI от '+version+' с поддержкой app-server и stdio.',
 invalid:'Файл не подтвердил версию Codex CLI. Проверьте установку.',
 permission:'Нет доступа к Codex CLI. Проверьте разрешения на чтение и запуск.',
 timeout:'Codex CLI не ответил вовремя. Повторите проверку.',
 failed:'Не удалось запустить Codex CLI. Проверьте файл и разрядность системы.',
 unsafe:'Путь к Codex CLI содержит ссылку или не является обычным файлом.',
 untrusted:'Найден внешний Codex CLI, но происхождение пакета не подтверждено. Установите проверенную версию через Чатик; внешний файл не запускался.',
 home:'Не удалось открыть отдельное хранилище Codex этого профиля. Проверьте права и отсутствие ссылок в codex-home.',
 changed:'Файлы Codex CLI изменились. Повторите проверку.',
 auth:'CLI доступен, но не удалось проверить вход в этом профиле. Проверьте настройки Codex и повторите.',
 logout:'Не удалось подтвердить выход из Codex в этом профиле. Повторите проверку.',
 busy:'Другой профиль уже устанавливает Codex CLI. Дождитесь окончания и повторите проверку.',
 disk:'Не хватает места для Codex CLI. Освободите место и повторите установку.',
 download:'Не удалось загрузить Codex CLI с registry.npmjs.org. Проверьте соединение и повторите.',
 integrity:'Размер или SHA-512 пакета Codex CLI не совпадает. Установка остановлена.',
 damaged:'Файлы Codex CLI повреждены или неполны. Установите проверенную версию.',
 extract:'Не удалось распаковать Codex CLI. Проверьте tar.exe и свободное место.',
 install:'Не удалось сохранить Codex CLI. Проверьте права на папку Чатика и свободное место.'
}
class CliError extends Error{
 constructor(code){super(errors[code]);this.code=code}
}
function failure(error,fallback='failed'){
 if(error instanceof CliError)return error
 if(['EACCES','EPERM'].includes(error?.code))return new CliError('permission')
 if(error?.code==='ENOSPC')return new CliError('disk')
 if(error?.killed||error?.code==='ETIMEDOUT')return new CliError('timeout')
 return new CliError(fallback)
}
function rootOf(base,root=base){
 if(!base||!root||!path.isAbsolute(base)||!path.isAbsolute(root))throw new CliError('home')
 if(!same(base,root)){
  const id=path.basename(base)
  if(id==='primary'||!require('./working-profiles').isId(id)||!same(base,path.join(root,'working-profiles-v1',id)))throw new CliError('home')
 }
 return root
}
function unredirected(file){
 // realpathSync.native expands Windows 8.3 aliases in e.g. TEMP. Node's
 // realpathSync resolves links without confusing short path aliases for links.
 return same(fs.realpathSync.native(file),path.resolve(file))||same(fs.realpathSync(file),path.resolve(file))
}
function plainDir(dir){
 return fs.lstatSync(dir).isDirectory()&&unredirected(dir)
}
function environment(base,env={}){
 const home=path.join(base,'codex-home')
 try{
  if(!path.isAbsolute(base)||!plainDir(base))throw Error()
  fs.mkdirSync(home,{recursive:true,mode:0o700})
  if(!plainDir(home))throw Error()
  fs.accessSync(home,fs.constants.R_OK|fs.constants.W_OK)
  for(const name of ['auth.json','config.toml']){
   const stat=fs.lstatSync(path.join(home,name),{throwIfNoEntry:false})
   if(stat&&(!stat.isFile()||stat.nlink!==1))throw Error()
  }
 }catch{throw new CliError('home')}
 const out=Object.fromEntries(Object.entries(env).filter(([k])=>!/^(CODEX_.*|OPENAI_.*|CHATGPT_.*|BROWSER|RUST_LOG|NO_PROXY|ELECTRON_RUN_AS_NODE|NODE_OPTIONS)$/i.test(k)))
 out.CODEX_HOME=home
 out.NO_PROXY='localhost,127.0.0.1,::1'
 return out
}
// Reuse only an exact known sibling installation from the OS AppData root.
// Preview 2.6 retains the 2.5 data lineage. The full pinned 45-file package is
// still verified for every executable path; profile credentials never move.
function knownVersionRoots(root,appData){
 if(!root||!appData||!path.isAbsolute(appData)||!path.isAbsolute(root))return []
 const names=['nestdesk-desktop','Чатик Preview 2.3','Чатик Preview 2.4',require('./release-contract').DATA_NAME]
 if(!same(path.dirname(root),appData)||!names.some(n=>same(root,path.join(appData,n))))return []
 return names.map(n=>path.join(appData,n)).filter(dir=>!same(dir,root))
}
function candidates({base,root=base,env={},platform=process.platform,arch=process.arch,exists=fs.existsSync,appData=process.env.APPDATA}){
 const rows=[],win=platform==='win32'
 const add=(bin,source,tools=null)=>rows.push({bin,source,tools,managed:source==='local'||source==='shared'})
 if(base&&win){
  rootOf(base,root)
  for(const dir of new Set([root,base,...knownVersionRoots(root,appData)])){
   for(const name of [managedName,'codex-'+version]){
    const pkg=path.join(dir,name,vendor)
    add(path.join(pkg,'bin','codex.exe'),same(dir,base)?'local':'shared',path.join(pkg,'codex-path'))
   }
  }
 }
 const value=Object.entries(env).find(([k])=>k.toLowerCase()==='path')?.[1]||''
 const dirs=new Set(value.split(path.delimiter).map(s=>s.trim().replace(/^"([^"]+)"$/,'$1')).filter(s=>path.isAbsolute(s)&&!/^[/\\]{2}/.test(s)&&(!win||/^[a-z]:[\\/]/i.test(s))).slice(0,200))
 for(const dir of dirs){
  const native=path.join(dir,win?'codex.exe':'codex')
  if(!rows.some(r=>same(native,r.bin)))add(native,'path')
  if(!win||!['x64','arm64'].includes(arch)||!['codex.cmd','codex.ps1'].some(name=>exists(path.join(dir,name))))continue
  // npm's .cmd/.ps1 are launchers. Never pass them to a shell. Only consider
  // the native dependency of the named CLI, in global or nested npm layouts.
  const scope=path.join(dir,'node_modules','@openai')
  const target=(arch==='x64'?'x86_64':'aarch64')+'-pc-windows-msvc'
  const dep='codex-win32-'+arch
  for(const pkg of [path.join(scope,dep),path.join(scope,'codex','node_modules','@openai',dep),path.join(scope,'codex')]){
   for(const folder of ['bin','codex']){
    const v=path.join(pkg,'vendor',target)
    add(path.join(v,folder,'codex.exe'),'npm',path.join(v,folder==='bin'?'codex-path':'path'))
   }
  }
 }
 return rows
}
function fingerprint(bin){
 const st=fs.lstatSync(bin,{bigint:true})
 if(!st.isFile()||st.nlink!==1n||!unredirected(bin))throw new CliError('unsafe')
 fs.accessSync(bin,fs.constants.R_OK|fs.constants.X_OK)
 return [st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs].join('/')
}
const verified=new Map()
// Full 45-file inventory from the same streamed npm archive after SHA-512
// verification (173135347 bytes). Do not trust an installed manifest to authenticate itself.
const expectedDirs=new Set(Object.keys(managedPins).flatMap(rel=>rel.split('/').slice(0,-1).map((_,i)=>rel.split('/').slice(0,i+1).join('/'))))
function verifiedLayout(bin){
 const base=path.dirname(path.dirname(bin))
 if(!same(bin,path.join(base,'bin','codex.exe'))||!plainDir(base))throw new CliError('damaged')
 const seen=new Set(),dirs=new Set()
 function walk(dir,prefix=''){
  if(!plainDir(dir))throw new CliError('damaged')
  for(const item of fs.readdirSync(dir,{withFileTypes:true})){
   const rel=prefix+item.name,file=path.join(dir,item.name)
   if(item.isDirectory()&&!item.isSymbolicLink()){
    if(!expectedDirs.has(rel)||dirs.has(rel))throw new CliError('damaged')
    dirs.add(rel);walk(file,rel+'/')
   }else{
    if(!item.isFile()||!Object.hasOwn(managedPins,rel)||seen.has(rel))throw new CliError('damaged')
    fingerprint(file);seen.add(rel)
   }
  }
 }
 walk(base)
 if(seen.size!==Object.keys(managedPins).length||dirs.size!==expectedDirs.size)throw new CliError('damaged')
 return base
}
async function verifyManaged(bin,signal){
 const stamps=[]
 try{
  const base=verifiedLayout(bin)
  for(const [rel,want] of Object.entries(managedPins)){
   signal?.throwIfAborted()
   const file=path.join(base,rel),stamp=fingerprint(file)
   if(verified.get(file)!==stamp){
    const hash=crypto.createHash('sha256')
    for await(const chunk of fs.createReadStream(file,{signal,highWaterMark:1024*1024}))hash.update(chunk)
    if(hash.digest('hex')!==want||fingerprint(file)!==stamp)throw new CliError('damaged')
    verified.set(file,stamp)
   }
   stamps.push([file,stamp])
  }
  return stamps
 }catch(e){signal?.throwIfAborted();throw failure(e,'damaged')}
}
function childEnv(base,env,row){
 const child=environment(base,env)
 if(row.tools&&fs.existsSync(row.tools)){
  if(!plainDir(row.tools))throw new CliError('unsafe')
  const key=Object.keys(child).find(k=>k.toUpperCase()==='PATH')||'PATH'
  if(!(child[key]||'').split(path.delimiter).some(dir=>dir&&same(dir,row.tools)))child[key]=[row.tools,child[key]].filter(Boolean).join(path.delimiter)
 }
 return child
}
function checked(row){
 try{
  if(row.stamps?.length)verifiedLayout(row.bin)
  if(row.stamp===fingerprint(row.bin)&&(row.stamps||[]).every(([file,stamp])=>file===row.bin||fingerprint(file)===stamp))return row.bin
 }catch{}
 throw new CliError('changed')
}
// Only file identity and public version metadata are cached. Never cache login
// state, proxy environment, tokens or CLI output.
const last=new Map()
function observed(base,rows){
 const hit=last.get(base)
 if(!hit||!rows.some(r=>r.bin===hit.bin))return
 try{if(hit.version){checked(hit);return hit}if(fingerprint(hit.bin)===hit.stamp)return hit}catch{return {...hit,version:undefined,error:'changed'}}
}
async function probe(row,base,env,{signal,execute=run}={}){
 const stamp=fingerprint(row.bin)
 // PATH/npm discovery is static; only the exact independently pinned package
 // may execute. No unverified external process sees a profile home or proxy.
 let stamps
 try{stamps=await module.exports.verifyManaged(row.bin,signal)}
 catch(e){signal?.throwIfAborted();if(!row.managed)throw new CliError('untrusted');throw e}
 const child=childEnv(base,env,row)
 const bound={...row,stamp,stamps}
 const cached=last.get(base)
 if(cached?.version&&cached.bin===row.bin&&cached.stamp===stamp&&Date.now()-cached.at<30000)
  return {...bound,version:cached.version,env:child}
 const opts={env:child,cwd:base,windowsHide:true,shell:false,timeout:8000,maxBuffer:128*1024,signal}
 const text=(await execute(checked(bound),['--version'],opts)).stdout.trim()
 const match=/^codex-cli ((\d{1,5})\.(\d{1,5})\.(\d{1,5})(?:[-+][\w.-]{1,60})?)$/.exec(text)
 if(!match)throw new CliError('invalid')
 const label=match[1]
 if(row.managed||stamps.length?label!==version:Number(match[2])===0&&Number(match[3])<Number(version.split('.')[1]))throw new CliError('incompatible')
 const help=await execute(checked(bound),[...fileStore,'app-server','--listen','stdio://','--help'],opts)
 if(!help.stdout.includes('--listen')||!help.stdout.includes('stdio://'))throw new CliError('incompatible')
 checked(bound)
 return {...bound,env:child,version:label}
}
async function resolve(base,env,{root=base,signal,execute}={}){
 const rows=candidates({base,root,env})
 let first,attempts=0
 for(const row of rows){
  signal?.throwIfAborted()
  try{
   const result=await probe(row,base,env,{signal,execute})
   signal?.throwIfAborted()
   last.set(base,{bin:row.bin,stamp:result.stamp,stamps:result.stamps,version:result.version,at:Date.now()})
   return result
  }catch(e){
   signal?.throwIfAborted()
   if(e?.code==='home')throw e
   if(['ENOENT','ENOTDIR'].includes(e?.code)&&!fs.existsSync(row.bin))continue
   const error=failure(e)
   if(!first){
    first=error
    try{last.set(base,{bin:row.bin,stamp:fingerprint(row.bin),error:error.code})}catch{last.delete(base)}
   }
   if(++attempts>=6)break
  }
 }
 throw first||new CliError('missing')
}
module.exports={version,vendor,managedName,fileStore,CliError,failure,rootOf,plainDir,environment,candidates,checked,observed,probe,resolve,verifyManaged}
