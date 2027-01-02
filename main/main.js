const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const net = require('net');

// Claude invokes this short-lived BROWSER handler with a single OAuth URL.
if(process.env.NESTDESK_LOGIN_TARGET){
  const target=process.env.NESTDESK_LOGIN_TARGET
  app.whenReady().then(()=>target.startsWith('nest:')?require('./browser').forward(target,process.argv.at(-1)):require('./dolphin').openLogin(app.getPath('appData'),target,process.argv.at(-1)))
    .then(()=>app.exit(0),()=>app.exit(1))
  return
}

// The encrypted workspace is one writer per user-data directory.
const profilesModule=require('./working-profiles')
const releaseContract=require('./release-contract'),currentRelease=require('../package.json').version
const defaultUserData=app.getPath('userData')
let workProfileId,workProfile
const workProfiles=profilesModule.registry(defaultUserData,{launch:(id,showQueue)=>{
 const args=profilesModule.launchArgs(id,{packaged:app.isPackaged,root:path.join(__dirname,'..')})
 if(showQueue)args.push('--chatik-show-queue')
 const child=spawn(process.execPath,args,{cwd:app.isPackaged?path.dirname(process.execPath):path.join(__dirname,'..'),detached:true,stdio:'ignore',env:profilesModule.launchEnv(process.env),windowsHide:false})
 child.once('error',()=>{})
 if(!child.pid)throw Error('Не удалось открыть окно профиля')
 child.unref();return child
}})
try{
 workProfileId=profilesModule.parseProfile(process.argv)
 if(workProfileId!==profilesModule.PRIMARY){
  workProfile=workProfiles.get(workProfileId)
  if(workProfile.status!=='active')throw Error('Профиль архивирован')
  const isolated=workProfiles.profileDir(workProfileId,{create:true})
  const sessionDir=path.join(isolated,'session-data');fs.mkdirSync(sessionDir,{recursive:true})
  if(fs.lstatSync(sessionDir).isSymbolicLink()||!fs.statSync(sessionDir).isDirectory())throw Error('Небезопасный путь сессии')
  app.setPath('userData',isolated)
  app.setPath('sessionData',sessionDir)
 }else{
  // Preserve all historical default paths and permit normal startup even if profile metadata is damaged.
  try{workProfile=workProfiles.get(workProfileId)}catch{workProfile={id:'primary',name:'Основной'}}
 }
}catch{app.quit();return}
if (!app.requestSingleInstanceLock()) { app.quit(); return; }
// Retain the same userData lineage and profile locks during an in-place update.
// Do not auto-close a running older profile or copy data across profile roots.
let releaseState='not-recorded',registryReadable=true
try{
 const conflicts=workProfiles.releaseConflicts(workProfileId,currentRelease)
 if(conflicts.length){
  const uncertain=conflicts.some(row=>row.reason==='uncertain')
  const message=uncertain?'Не удалось подтвердить, что прежний профиль закрыт. Данные не изменены. Перезагрузите компьютер; если сообщение повторится, нужна диагностика реестра (RELEASE_MARKER_UNCONFIRMED).':'Закройте все окна предыдущей версии Чатика и повторите запуск. Рабочие профили, чаты и назначения прокси сохранены (RELEASE_PEER_ACTIVE).'
  try{dialog.showErrorBox('Чатик · обновление',message)}catch{}
  app.quit();return
 }
}catch{
 registryReadable=false;releaseState='registry-unavailable'
 // Preserve the established primary fallback for damaged metadata. No
 // migration or receipt update is attempted with an unreadable registry.
 if(workProfileId!==profilesModule.PRIMARY){app.quit();return}
}
let releaseWorkProfile
try{fs.mkdirSync(app.getPath('userData'),{recursive:true});releaseWorkProfile=workProfiles.begin(workProfileId,process.pid,currentRelease)}catch{
 if(workProfileId!==profilesModule.PRIMARY){app.quit();return}
}
if(app.isPackaged&&workProfileId===profilesModule.PRIMARY&&registryReadable&&releaseWorkProfile){
 try{releaseState=releaseContract.recordUpgrade(defaultUserData,currentRelease).status}
 catch{releaseState='receipt-unavailable'}
}
app.on('will-quit',()=>releaseWorkProfile?.())
const secondaryProfile=workProfileId!==profilesModule.PRIMARY
 const workProfileView={id:workProfileId,name:workProfile.name,secondary:secondaryProfile,identity:workProfile.identity||null}


const route=require('./route')
const neuroOfficeModule=require('./neurooffice'),internalNeuroOffice=neuroOfficeModule.flag(process.env)
let neuroOffice
const mediaModule=require('./media-preview'),mediaPreview=mediaModule.createMediaPreview()
const siteModule=require('./site-preview')
protocol.registerSchemesAsPrivileged([
 {scheme:mediaModule.SCHEME,privileges:{standard:true,secure:true,stream:true}},
 {scheme:siteModule.SCHEME,privileges:{standard:true,secure:true,stream:true,corsEnabled:true,supportFetchAPI:true}}
])
// The renderer only serves bundled content. No remote browser or DNS fallback.
app.commandLine.appendSwitch('proxy-server','http://127.0.0.1:1')
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost')
app.commandLine.appendSwitch('disable-background-networking')
const ROOT = path.join(__dirname, '..');
let CONFIG = { backendUrl: 'http://localhost:8000' };
try { CONFIG = { ...CONFIG, ...JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')) }; } catch {}
if (!app.isPackaged && process.env.NESTDESK_API_URL) CONFIG.backendUrl = process.env.NESTDESK_API_URL;

// ---------- настройки в userData, секреты шифруем safeStorage где доступно ----------
function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }
function enc(v) {
  if (!v) return '';
  try { if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(v).toString('base64'); } catch {}
  if (app.isPackaged) throw Error('Защищённое хранилище Windows недоступно');
  return 'plain:' + v;
}
function dec(v) {
  if (!v) return '';
  try {
    if (v.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'));
    if (v.startsWith('plain:')) return v.slice(6);
  } catch {}
  return '';
}
function loadSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    s.dolphinToken = dec(s.dolphinTokenEnc); s.proxyPassword = dec(s.proxyPasswordEnc);
    if (s.licenseKeyEnc) s.licenseKey = dec(s.licenseKeyEnc);
    delete s.licenseKeyEnc; delete s.dolphinTokenEnc; delete s.proxyPasswordEnc;
    return s;
  } catch (e) { return e.code==='ENOENT'?{}:{routeRequired:true}; }
}
function saveSettings(s) {
  const { dolphinToken, proxyPassword, licenseKey, ...rest } = s;
  const out = { ...rest, backendUrl: CONFIG.backendUrl, licenseKeyEnc: enc(licenseKey || ''), dolphinTokenEnc: enc(dolphinToken || ''), proxyPasswordEnc: enc(proxyPassword || '') };
  const file=settingsPath(),tmp=file+'.'+crypto.randomUUID()+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(out,null,2),{flag:'wx',mode:0o600});
  try { fs.renameSync(tmp,file); } finally { fs.rmSync(tmp,{force:true}); }
}

// ---------- HWID: стабильный хэш машины (не серийник диска — переживёт замену диска) ----------
function getHwid() {
  const raw = [os.hostname(), os.platform(), os.arch(), os.userInfo().username, os.cpus()[0]?.model || ''].join('|');
  return 'ND-' + crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32).toUpperCase();
}

async function fetchJson(url, opts = {}, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await route.via(proxy(),url,{...opts,signal:ctrl.signal})
    const text = await r.text();
    let body; try { body = JSON.parse(text); } catch { body = { raw: text }; }
    return { status: r.status, body };
  } finally { clearTimeout(t); }
}

function proxyUrl(p, dnsViaProxy = true) {
  if(!p||!['http','https','socks5','socks5h'].includes(p.type))throw Error('Неверный тип прокси');
  const host=String(p.host||'').trim(),port=Number(p.port);
  if(!host||(!net.isIP(host)&&!/^([a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?)$/i.test(host))||!Number.isInteger(port)||port<1||port>65535)throw Error('Неверный адрес прокси');
  const proto=p.type==='socks5'?(dnsViaProxy?'socks5h':'socks5'):p.type;
  const auth=p.login?encodeURIComponent(p.login)+':'+encodeURIComponent(p.password||'')+'@':'';
  return proto+'://'+auth+(net.isIP(host)===6?'['+host+']':host)+':'+port;
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const {input,timeout=30000,...spawnOpts}=opts;
    const child=spawn(cmd,args,{windowsHide:true,shell:false,...spawnOpts});
    let out='',err='',finished=false;
    const done=code=>{if(finished)return;finished=true;clearTimeout(timer);resolve({code,out,err})};
    const timer=setTimeout(()=>{err='Время ожидания истекло';child.kill();done(-1)},timeout);
    child.stdout?.setEncoding('utf8').on('data',d=>out=(out+d).slice(-200000));
    child.stderr?.setEncoding('utf8').on('data',d=>err=(err+d).slice(-12000));
    child.stdin?.on('error',()=>{});
    if(input!=null)child.stdin?.end(input);else child.stdin?.end();
    child.on('error',e=>{err=String(e);done(-1)});
    child.on('close',done);
  });
}

let mainWin = null;
let workspaceCtl;
app.on('second-instance',(_event,argv)=>{
  if(!mainWin||mainWin.isDestroyed())return;
  if(mainWin.isMinimized())mainWin.restore();
  mainWin.show();mainWin.focus();
  // Only an already authenticated target window can show its own queue.
  // This navigation hint carries no credentials, task content or authority.
  if(argv?.includes('--chatik-show-queue')&&argv.includes('--chatik-profile='+workProfileId)&&workspaceCtl&&isAuthorized()&&isPro()&&localTest()&&!lightSession()){
   mainWin.webContents.send('work:event',{kind:'command-center:show-queue',profileId:workProfileId})
  }
});
function isMainFrame(e){return !!(mainWin&&!mainWin.isDestroyed()&&e?.sender===mainWin.webContents&&e.senderFrame===mainWin.webContents.mainFrame)}
function handle(channel,fn){ipcMain.handle(channel,(e,...args)=>{if(!isMainFrame(e))throw Error('Недоступно');return fn(e,...args)})}


const overlay=theme=>({color:theme==='light'?'#fff9ef':'#001923',symbolColor:theme==='light'?'#17202e':'#f4fffe',height:44})
handle('app:theme',(_,theme)=>{
 if(process.platform==='win32'&&['dark','light'].includes(theme))mainWin.setTitleBarOverlay(overlay(theme))
})
function createWindow() {
  fullBounds=null
  mainWin = new BrowserWindow({
    width: 1380, height: 860, minWidth: 1020, minHeight: 640,
    title: secondaryProfile?'Чатик — '+workProfile.name:'Чатик', autoHideMenuBar:true,backgroundColor:'#001923',
    ...(process.platform==='win32'?{titleBarStyle:'hidden',titleBarOverlay:overlay('dark')}:{}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  clear()
  mainWin.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*','chatik-media://*/*','chatik-site://*/*']},(details,done)=>{
    if(details.url.startsWith('chatik-site:')){
     const page=details.resourceType==='subFrame'
     const trusted=details.webContentsId===mainWin.webContents.id&&details.resourceType!=='mainFrame'&&
       mediaPreview.site.matches(details.url,page)&&(page||mediaPreview.site.matches(details.frame?.url,true))
     return done({cancel:!trusted})
    }
    if(!details.url.startsWith('chatik-media:'))return done({cancel:true})
    // Token URLs may only be requested as media by this trusted main frame.
    done({cancel:details.resourceType!=='media'||details.webContentsId!==mainWin.webContents.id||details.frame!==mainWin.webContents.mainFrame})
  })
  const voicePermission=require('./voice-permission'),entryURL=require('node:url').pathToFileURL(path.join(ROOT,'renderer','index.html')).href
  const trusted=(wc,details)=>!!wc&&wc===mainWin.webContents&&details?.isMainFrame===true&&details.requestingUrl===entryURL
  mainWin.webContents.session.setPermissionCheckHandler((wc,permission,_origin,details)=>{
   if(permission==='media')return isAuthorized()&&(localTest()||!!lightSession())&&trusted(wc,details)&&['audio','unknown'].includes(details.mediaType)&&voicePermission.allowed(wc,entryURL,details)
   return trusted(wc,details)&&['clipboard-sanitized-write','fullscreen'].includes(permission)
  })
  mainWin.webContents.session.setPermissionRequestHandler((wc,permission,done,details)=>{
   if(permission==='media')return done(!!(isAuthorized()&&(localTest()||!!lightSession())&&trusted(wc,details)&&voicePermission.request(wc,entryURL,details)))
   done(!!(trusted(wc,details)&&['clipboard-sanitized-write','fullscreen'].includes(permission)))
  })
  mainWin.webContents.once('destroyed',()=>voicePermission.revoke())
  mainWin.webContents.on('will-navigate',e=>e.preventDefault())
  // Preview scripts are confined to an opaque sandbox frame; never permit that frame to navigate to a local file or a website.
  const previewURL=require('node:url').pathToFileURL(path.join(ROOT,'renderer','preview-shell.html')).href
  // Chromium supplies the selection even for script-free opaque srcdoc previews.
  const contents=mainWin.webContents
  contents.on('context-menu',(event,params)=>{
    const {frame,selectionText,x,y}=params
    if(!isAuthorized()||contents.getURL()!==entryURL||!frame||frame.parent!==contents.mainFrame||
       (!['about:srcdoc',previewURL].includes(frame.url.split('#')[0])&&!mediaPreview.site.matches(frame.url,true))||
       !/^preview-[a-f0-9-]{36}$/.test(frame.name)||params.isEditable||!selectionText?.trim())return
    contents.send('preview:selection',{name:frame.name,text:selectionText.slice(0,4001),x,y})
  })
  mainWin.webContents.on('will-frame-navigate',e=>{
    const url=typeof e.url==='string'?e.url:'',base=url.split('#',1)[0]
    if(e.isMainFrame||(!['about:blank','about:srcdoc',previewURL].includes(base)&&!mediaPreview.site.matches(url,true)))e.preventDefault()
  })
  mainWin.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  if(process.platform==='win32')mainWin.webContents.on('did-start-loading',()=>mainWin?.setTitleBarOverlay(overlay('dark')))
  mainWin.on('focus',()=>{try{syncProfileIdentity()}catch{}})
   mainWin.loadFile(path.join(ROOT, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  protocol.handle(mediaModule.SCHEME,request=>mediaPreview.handle(request))
  protocol.handle(siteModule.SCHEME,request=>mediaPreview.site.handle(request))
  // Beta builds are unsigned; update only by manually downloading a verified installer.
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// ---------- IPC ----------
// An approved preview may treat geography as advisory only after a dual-source
// public-IP proof. Manual strict routes, token/auth/TLS, pins and server policy
// remain unchanged. Other builds do not enable this preview capability.
const regionAdvisory=releaseContract.regionAdvisory(currentRelease)
const {guard,clear,login,proxy,isAuthorized,profileInfo,lightSession,setLocalTest,localTest,isPro}=require('./setup')({validate,saveSettings,loadSettings,fetchJson,run,authorize:isMainFrame,secondaryProfile,profileActive:()=>!secondaryProfile||workProfiles.secondaryActive(workProfileId),sealReentry:enc,unsealReentry:dec,proOnboarding:{
  regionAdvisory,
  profileId:workProfileId,secondary:secondaryProfile,getName:()=>workProfiles.get(workProfileId).name,getIdentity:()=>workProfiles.get(workProfileId).identity??null,inspectEnvironment:()=>require('./onboarding-environment').inspectEnvironment({base:app.getPath('userData'),root:workProfiles.root}),
  rename:(name,appearance)=>{if(secondaryProfile)throw Error('Название рабочего профиля изменяется в основном окне');const row=workProfiles.handle(appearance?'identity:update':'rename',{id:workProfileId,name,...(appearance?{identity:appearance}:{})},workProfileId,()=>!secondaryProfile);Object.assign(workProfileView,{name:row.name,identity:row.identity??null});return true},
   createProfile:args=>workProfiles.handle('create',args,workProfileId,isPro),
   routeRequest:command=>requestLicense(loadSettings().licenseKey,getHwid(),AbortSignal.timeout(25000),command),
   canCreate:id=>{const rows=workProfiles.list(workProfileId);return rows.length<profilesModule.LIMIT&&!rows.some(p=>p.id===id)},
   verify:(p,{flexible=false}={})=>require('./proxy-connection-check')[flexible?'probeFlexible':'probeProxy'](p,{includeAddress:true})
 },onLock:reason=>{
  workspaceCtl?.reset();neuroOffice?.leave();nestBrowser.stop()
  if(reason==='expired'&&mainWin&&!mainWin.isDestroyed())mainWin.webContents.send('work:event',{kind:'locked'});
}});
const resourceSnapshot=require('./resources').create(app)
handle('app:resources',(_,detail)=>{if(!isAuthorized())throw Error('Нужна подписка');return resourceSnapshot(detail)})
let fullBounds=null
handle('app:compact',(_,on)=>{
 if(typeof on!=='boolean'||!isAuthorized()||mainWin.isFullScreen())throw Error('Сначала выйдите из полноэкранного режима')
 const win=mainWin,screen=require('electron').screen
 if(on&&!fullBounds){
  fullBounds={bounds:win.getNormalBounds(),maximized:win.isMaximized()}
  const area=screen.getDisplayMatching(win.getBounds()).workArea
  if(fullBounds.maximized)win.unmaximize()
  win.setMinimumSize(360,540)
  const width=Math.min(472,area.width),height=Math.min(900,area.height)
  win.setBounds({x:area.x+area.width-width,y:area.y+Math.round((area.height-height)/2),width,height})
 }else if(!on&&fullBounds){
  const {bounds,maximized}=fullBounds
  win.setMinimumSize(1020,640);win.setBounds(bounds);if(maximized)win.maximize()
  fullBounds=null
 }
 return !!fullBounds
})
handle('app:info', () => ({ internalNeuroOffice:internalNeuroOffice&&isAuthorized()&&!lightSession(), project: app.getPath('documents'), hwid: getHwid(), backendUrl: CONFIG.backendUrl, platform: process.platform, workProfile:{...workProfileView}, version: currentRelease || CONFIG.displayVersion, release: {lineage:releaseContract.LINEAGE,mode:'in-place',receiptStatus:releaseState} }));
handle('settings:get', () => {
  const s=loadSettings();
  return {hasLicenseKey:!!s.licenseKey,hasDolphinToken:false,loginBrowser:'nest',backendUrl:s.backendUrl};
});

const requestLicense=route.licensing({load:loadSettings,save:saveSettings,enc,dec,profileId:workProfileId,binding:workProfile.routeBinding,deferSave:true,endpoint:CONFIG.backendUrl.replace(/\/$/,'')+'/v1/license/validate'})
let validating=false
async function validate(key){
 if(validating)throw Error('Проверка уже запущена')
 validating=true
 try{return await requestLicense(key.trim(),getHwid(),AbortSignal.timeout(25000))}
 finally{validating=false}
}
function syncProfileIdentity(){
  if(!isPro())return
  const row=workProfiles.get(workProfileId),next={id:workProfileId,name:row.name,secondary:secondaryProfile,identity:row.identity||null}
  if(JSON.stringify(next)===JSON.stringify(workProfileView))return
  if(workspaceCtl?.profileIdentityChanged)workspaceCtl.profileIdentityChanged(next)
  else Object.assign(workProfileView,next)
 }
 guard('working-profiles:call',(_,op,args)=>{if(op==='create')throw Error('Use profile onboarding');const result=workProfiles.handle(op,args,workProfileId,isPro);syncProfileIdentity();return result})
guard('proxy:check',async e=>{
 try{
  // Capture this already-authorized license route and window. A late reply must not cross a lock/re-entry.
  const initialRoute=proxy(),initialProfile=profileInfo(),initialWorkProfile=workProfileId,initialFrame=e.senderFrame
  const current=()=>isMainFrame(e)&&e.senderFrame===initialFrame&&isAuthorized()&&!lightSession()&&workProfileId===initialWorkProfile&&proxy()===initialRoute&&profileInfo()===initialProfile
  if(!initialRoute||!current())return {ok:false}
  const checks=require('./proxy-connection-check'),advisory=checks.diagnosticAdvisory(initialProfile,regionAdvisory)
  if(advisory){
   const result=await checks.probeFlexible(initialRoute,{includeAddress:true})
   if(!current())return {ok:false}
   if(!result.ok)return {ok:false,reason:result.reason}
   const expected=initialProfile?.declaredRouteCountry??initialProfile?.routeCountry
   if(!net.isIP(result.address))return {ok:false,reason:'comparison-failed'}
   if(!result.country||!expected)return {ok:true,reason:'region-unconfirmed',regionAdvisory:true,data:{ip:result.address,country:result.country,city:null}}
   if(result.country!==expected)return {ok:true,reason:'region-mismatch',expectedCountry:expected,observedCountry:result.country,regionAdvisory:true,data:{ip:result.address,country:result.country,city:null}}
   return {ok:true,data:{ip:result.address,country:result.country,city:null}}
  }
  const {status,body:data}=await fetchJson('https://ipinfo.io/json')
  if(!current())return {ok:false}
  if(!Number.isInteger(status)||status<200||status>=300||!data||typeof data.ip!=='string'||!net.isIP(data.ip))return {ok:false}
  const expected=initialProfile?.routeCountry
  if(typeof data.country!=='string'||!/^[A-Z]{2}$/.test(data.country)||['XX','ZZ'].includes(data.country)||expected===null)
   return {ok:false,reason:'region-unconfirmed',regionAdvisory:advisory}
  if(expected&&expected!==data.country)return {ok:false,reason:'region-mismatch',expectedCountry:expected,observedCountry:data.country,regionAdvisory:advisory}
  return {ok:true,data:{ip:data.ip,country:data.country,city:typeof data.city==='string'&&data.city.length<=80&&!/[\x00-\x1f\x7f]/.test(data.city)?data.city:null}}
 }catch{return {ok:false,error:'Прокси недоступен. Прямой выход заблокирован.'}}
})
guard('dolphin:open',()=>{throw Error('В режиме Kill Switch доступен только Nest Browser')})
handle('shell:open-external',async(_,url)=>{
 if(!['https://t.me/nestdesk_bot','https://nd.start-don.ru/guide'].includes(url))return
 if(!isAuthorized()||lightSession()){require('electron').clipboard.writeText(url);return 'copied'}
 return nestBrowser.open(url)
})
guard('dialog:select-folder', async () => {
  const r = await dialog.showOpenDialog(mainWin, { properties: ['openDirectory'] });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});

guard('claude:check',async()=>({ok:true,out:'Среда проекта · WSL 2'}))
const nestBrowser=require('./browser').browser({base:app.getPath('userData'),settings:loadSettings,proxy,profileInfo,authorized:isAuthorized,protect:require('./guard').prepare,allowInternal:url=>neuroOffice?.canOpen(url)===true})
neuroOffice=neuroOfficeModule.controller({enabled:internalNeuroOffice,authorized:()=>isAuthorized()&&!lightSession(),alive:()=>nestBrowser.status().running,open:(url,signal,target)=>nestBrowser.open(url,signal,target)})
app.on('before-quit',()=>{neuroOffice?.leave();nestBrowser.stop()})
guard('browser:control',async(_,op,key)=>{
  if(typeof op==='string'&&op.startsWith('neurooffice:'))return neuroOffice.handle(op.slice('neurooffice:'.length))
 if(op==='open')await nestBrowser.page(key)
 else if(op==='pause'||op==='resume')nestBrowser.pause(op==='pause')
 else if(op!=='status'&&!(op==='use'&&key==='nest'))throw Error('Для защиты подключения используется Nest Browser')
 return {...nestBrowser.status(),provider:'nest',paired:false}
})
async function prepareLogin(){
 const current=proxy()
 if(nestBrowser.status().paused)throw Error('Для входа возобновите сеть в разделе «Браузер»')
 return async(url,kind,signal)=>{
  if(!isAuthorized()||current!==proxy())throw Error('Сеанс изменился')
  return nestBrowser.open(url,signal)
 }
}
workspaceCtl=require('./workspace').workspace({guard,lightSession,backend:CONFIG.backendUrl,win:()=>mainWin,proxyUrl,proxy,isAuthorized,neuroOfficeEnabled:()=>internalNeuroOffice&&isAuthorized()&&!lightSession(),prepareLogin,setLocalTest,localTest,loadSettings,saveSettings,encrypt:enc,decrypt:dec,mediaPreview,workProfile:workProfileView,openWorkingProfile:(id,showQueue)=>{
 const r=workProfiles.handle('open',{id,showQueue},workProfileId,isPro)
 syncProfileIdentity()
 if(showQueue&&r.alreadyCurrent)mainWin.webContents.send('work:event',{kind:'command-center:show-queue',profileId:id})
 return r
},activityShare:{base:workProfiles.root,profiles:()=>workProfiles.list(workProfileId),authorized:isPro}})

guard('ssh:generate', async () => {
  const dir = path.join(app.getPath('userData'), 'ssh');
  fs.mkdirSync(dir, { recursive: true });
  const keyPath = path.join(dir, 'nestdesk_ed25519');
  if (fs.existsSync(keyPath)) return { ok: true, exists: true, publicKeyPath: keyPath + '.pub', publicKey: fs.readFileSync(keyPath + '.pub', 'utf8') };
  const r = await run('ssh-keygen', ['-t', 'ed25519', '-f', keyPath, '-N', '', '-C', 'nestdesk'], {});
  if (r.code !== 0) return { ok: false, error: r.err || r.out };
  return { ok: true, exists: false, publicKeyPath: keyPath + '.pub', publicKey: fs.readFileSync(keyPath + '.pub', 'utf8') };
});

guard('logs:save', async (_e, text) => {
  const r = await dialog.showSaveDialog(mainWin, { defaultPath: 'nestdesk-logs.txt' });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  fs.writeFileSync(r.filePath, text);
  return { ok: true, path: r.filePath };
});

