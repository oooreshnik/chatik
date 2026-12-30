
'use strict'
// Actual Electron IPC + preload fixture. All data is generated in an isolated temp profile.
const {app,BrowserWindow,ipcMain,dialog,protocol,session}=require('electron')
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict'),crypto=require('node:crypto'),{pathToFileURL}=require('node:url')
const media=require('../main/media-preview'),{workspace}=require('../main/workspace')
const parent=fs.realpathSync.native(app.getPath('temp'))
const home=fs.mkdtempSync(path.join(parent,'chatik-artifact-electron-'))
const profile=path.join(home,'profile'),documents=path.join(home,'documents'),project=path.join(documents,'NestDesk Projects'),other=path.join(home,'second-project'),external=path.join(home,'outside')
for(const d of [profile,documents,project,other,external])fs.mkdirSync(d)
app.setPath('userData',profile);app.setPath('documents',documents)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
protocol.registerSchemesAsPrivileged([{scheme:media.SCHEME,privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}])
const exact=(head,bytes)=>head+' '.repeat(bytes-Buffer.byteLength(head))
const html=path.join(external,'NeuroOffice-PR17.html'),md=path.join(external,'NeuroOffice-PR17.md'),png=path.join(project,'local.png'),video=path.join(project,'tiny.mp4')
fs.writeFileSync(html,exact('<html><body><h1>Artifact HTML</h1></body></html>',677454))
fs.writeFileSync(md,exact('# Artifact Markdown\n',58396))
fs.copyFileSync(html,path.join(project,'report.html'))
fs.copyFileSync(md,path.join(project,'report.md'))
fs.writeFileSync(png,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPtgAAAAASUVORK5CYII=','base64'))
fs.writeFileSync(path.join(project,'huge.txt'),'a'.repeat(1500001))
fs.writeFileSync(path.join(project,'bad.png'),'not png')
const ffmpeg=process.env.FFMPEG_EXE||'ffmpeg'
execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=red:s=64x64:r=10:d=0.5','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',video],{windowsHide:true,stdio:'ignore'})
let win,ws,authorized=true,local=true,pickerCount=0,nextChoice=html,pendingPicker=null,blockPicker=false,cancelProjectPicker=false
const preview=media.createMediaPreview()
dialog.showOpenDialog=async(_w,opts)=>{
 if(opts.properties.includes('openDirectory'))return cancelProjectPicker?{canceled:true,filePaths:[]}:{canceled:false,filePaths:[other]}
 ++pickerCount
 assert.deepEqual(opts.properties,['openFile'])
 if(blockPicker)return new Promise(r=>pendingPicker=r)
 if(nextChoice===null)return {canceled:true,filePaths:[]}
 return {canceled:false,filePaths:[nextChoice]}
}
const call=(op,args={})=>win.webContents.executeJavaScript('window.nest.call('+JSON.stringify(op)+','+JSON.stringify(args)+')')
const scope=c=>({root:c.root,chatId:c.id,epoch:crypto.randomUUID()})
const check=(value,msg)=>{assert(value,msg);console.log('PASS '+msg)}
const view=async s=>assert.equal(await call('artifact:view',s),true)
const resolve=(s,raw)=>call('artifact:resolve',{...s,raw})
const importing=(s,raw)=>call('artifact:import',{...s,raw})
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function run(){
 session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))
 protocol.handle(media.SCHEME,req=>preview.handle(req))
 win=new BrowserWindow({show:false,webPreferences:{preload:path.resolve(__dirname,'../main/preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
 ws=workspace({guard:(op,fn)=>ipcMain.handle(op,fn),win:()=>win,backend:'https://fixture.invalid',proxy:()=>({}),proxyUrl:()=>'',prepareLogin:()=>{},localTest:()=>local,isAuthorized:()=>authorized,setLocalTest:v=>{local=v;return v},mediaPreview:preview})
 await win.loadURL('data:text/html;charset=utf-8,<html><body>Offline artifact IPC fixture</body></html>')
 const st=await call('state'),root=st.root
 check(path.resolve(root)===project,'unselected folder uses isolated default project')
 const a=await call('chat:create',{root,title:'Agent result'}),sa=scope(a)
 await view(sa)
 const h=await resolve(sa,'report.html'),m=await resolve(sa,'report.md')
 check(h.ok&&h.size===677454&&h.type==='html'&&m.ok&&m.size===58396&&m.type==='markdown','real report sizes accepted below 1.5 MB')
 check((await resolve(sa,pathToFileURL(path.join(project,'report.html')).href)).ok,'file URI project resolution')
 check((await resolve(sa,'local.png')).type==='image','PNG resolution')
 check((await call('previewImage',{root,rel:'local.png'})).startsWith('data:image/png;base64,'),'actual image IPC data')
 check((await resolve(sa,'tiny.mp4')).type==='video','real MP4 resolution')
 const capability=await call('media:open',{root,rel:'tiny.mp4'})
 const played=await win.webContents.executeJavaScript('(async()=>{const v=document.createElement("video");v.muted=true;document.body.append(v);v.src='+JSON.stringify(capability.url)+';return await new Promise(resolve=>{const t=setTimeout(()=>resolve(false),7000);v.onloadeddata=()=>{clearTimeout(t);resolve(v.videoWidth===64&&v.duration>0)};v.onerror=()=>{clearTimeout(t);resolve(false)}})})()')
 check(played,'Chromium decodes real local MP4 using capability')
 await call('media:close',{token:capability.token})
 const missing=await resolve(sa,'not-there.md'),large=await resolve(sa,'huge.txt'),bad=await resolve(sa,'bad.png')
 check(missing.code==='NOT_FOUND'&&large.code==='TOO_LARGE'&&bad.code==='FORMAT_INVALID','missing/size/format errors typed separately')
 const extUri=pathToFileURL(html).href
 const ext=await resolve(sa,extUri)
 check(ext.code==='NEEDS_SELECTION'&&pickerCount===0&&!JSON.stringify(ext).includes(home),'external URI no automatic open/picker/path leak')
 nextChoice=md
 check((await importing(sa,extUri)).code==='SELECTION_MISMATCH','native picker exact file required')
 nextChoice=null
 check((await importing(sa,extUri)).code==='CANCELLED','native cancel respected')
 nextChoice=html
 const imported=await importing(sa,extUri)
 check(imported.ok&&imported.imported&&imported.rel.startsWith('.chatik-artifacts/')&&fs.readFileSync(path.join(root,imported.rel)).equals(fs.readFileSync(html)),'one selected file copied and source intact')
 check((await call('read',{rel:imported.rel})).text.includes('Artifact HTML'),'imported result opens through scoped read IPC')
 blockPicker=true
 const pending=importing(sa,pathToFileURL(md).href)
 for(let i=0;i<100&&!pendingPicker;i++)await wait(20)
 assert(pendingPicker,'picker did not start')
 const b=await call('chat:create',{root,title:'Other chat'}),sb=scope(b)
 await view(sb)
 pendingPicker({canceled:false,filePaths:[md]});blockPicker=false
 check((await pending).code==='CONTEXT_CHANGED','chat switch revokes pending external copy')
 check((await resolve(sa,'report.html')).code==='CONTEXT_CHANGED','stale chat epoch denied')
 cancelProjectPicker=true
 await call('project')
 check((await resolve(sb,'report.html')).ok,'cancelled folder picker preserves current artifact scope')
 cancelProjectPicker=false
 await call('project')
 const stB=await call('state');check(stB.root===other,'explicit folder project switch')
 check((await resolve(sb,'report.html')).code==='CONTEXT_CHANGED','project switch rejects previous scope')
 fs.copyFileSync(md,path.join(other,'report.md'))
 const c=await call('chat:create',{root:other,title:'Folder-bound chat'}),sc=scope(c);await view(sc)
 check((await resolve(sc,'report.md')).ok,'folder-bound Markdown resolution')
 authorized=false
 check((await resolve(sc,'report.md')).code==='CONTEXT_CHANGED','authorization lost during scope')
 authorized=true
 ws.reset()
 check((await resolve(sc,'report.md')).code==='CONTEXT_CHANGED','profile/session reset rejects old scope')
 console.log('ALL ARTIFACT ELECTRON IPC CHECKS PASSED')
}
let done=false
function finish(code,error){
 if(done)return;done=true
 if(error)console.error(error.stack||error)
 // Flush the fixture result synchronously. A redirected Windows Electron
 // runner may remain alive even after app.exit; make this standalone harness
 // terminate deterministically after its offline workspace is stopped.
 try{ws?.stop()}catch{}
 fs.writeFileSync(path.join(home,'fixture-result.json'),JSON.stringify({passed:code===0,code}))
 process.exit(code)
}
app.whenReady().then(run).then(()=>finish(0),e=>finish(1,e))
setTimeout(()=>finish(2,Error('Fixture timed out')),35000).unref()
