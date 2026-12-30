'use strict'
const {app,dialog,BrowserWindow,safeStorage}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const home=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-light-ipc-')),docs=path.join(home,'docs'),sess=path.join(home,'session')
fs.mkdirSync(docs);fs.mkdirSync(sess);app.setPath('userData',home);app.setPath('documents',docs);app.setPath('sessionData',sess)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('disable-http-cache')
const base=path.resolve(__dirname,'../main'),wait=ms=>new Promise(r=>setTimeout(r,ms))
let calls=0,confirm=false,stage='startup',done=false
const usage={enabled:true,daily:20,monthly:300,today:1,period:1,reset:1900000000,cost:{flash:1},capabilities:{stream:'ndjson-v1',artifacts:'manifest-v1'}}
const fixture={ok:true,license:{devices_used:1,devices_limit:1,plan:'light',expires_at:'2030-01-01'},profile:{country_name:'Fixture',timezone:'Europe/Amsterdam',locale:'nl_NL'},proxy:{host:'127.0.0.1',type:'http',port:1,login:'fixture',password:'only-test-secret'},light:{account:'a'.repeat(24),token:'private',usage}}
require(path.join(base,'route.js')).via=async(_proxy,url,opts)=>{
 if(!url.pathname.includes('/v1/light/'))return {status:200,text:async()=>''}
 assert.equal(opts.headers['X-Light-Session'],'private')
 if(url.pathname.endsWith('/usage'))return {ok:true,status:200,contentType:'application/json',text:async()=>JSON.stringify({usage})}
 calls++;const payload=JSON.parse(opts.body);assert.equal(payload.stream,'ndjson-v1');assert.equal(payload.model,'flash')
 const cancel=payload.messages.at(-1).content.includes('cancel fixture')
 const encode=x=>new TextEncoder().encode(JSON.stringify(x)+'\n')
 let timer;const body=new ReadableStream({start(c){c.enqueue(encode({type:'delta',text:'actual first'}));timer=setTimeout(()=>{try{c.enqueue(encode({type:'delta',text:' second'}));c.enqueue(encode({type:'done',usage,artifacts:[{name:'notes.md',content:'# Created'}]}));c.close()}catch{}},cancel?12000:650)},cancel(){clearTimeout(timer)}})
 return {ok:true,status:200,contentType:'application/x-ndjson',body}
}
dialog.showMessageBox=async()=>({response:confirm?1:0})
function finish(err){if(done)return;done=true;console.log(JSON.stringify({passed:!err,stage,calls,home,error:err?String(err.stack||err):null}));app.exit(err?1:0)}
setTimeout(()=>finish(Error('fixture timeout')),75000).unref()
app.whenReady().then(async()=>{
 let win,settings={licenseKey:'',dolphinTokenEnc:'plain:fixture-token'}
 const setup=require(path.join(base,'setup.js'))({validate:async key=>key==='fixture-license'?fixture:{ok:false},run:async()=>({out:'fixture'}),fetchJson:async()=>({status:200,body:{success:true}}),loadSettings:()=>settings,saveSettings:s=>settings=s,authorize:e=>e.sender===win?.webContents&&e.senderFrame===e.sender?.mainFrame,secondaryProfile:false,profileActive:()=>true})
 require(path.join(base,'workspace.js')).workspace({guard:setup.guard,lightSession:setup.lightSession,backend:'https://fixture.invalid',win:()=>win,proxyUrl:p=>'http://'+p.login+':'+p.password+'@'+p.host+':'+p.port,proxy:setup.proxy,isAuthorized:setup.isAuthorized,neuroOfficeEnabled:()=>false,prepareLogin:async()=>{throw Error('Live login forbidden')},setLocalTest:setup.setLocalTest,localTest:setup.localTest,loadSettings:()=>settings,saveSettings:s=>settings=s,encrypt:v=>safeStorage.encryptString(v).toString('base64'),decrypt:v=>safeStorage.decryptString(Buffer.from(v,'base64')),workProfile:{id:'primary',name:'Fixture',secondary:false}})
 win=new BrowserWindow({show:false,width:360,height:300,webPreferences:{preload:path.join(base,'preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}})
 await win.loadURL('data:text/html;charset=utf-8,<html><body></body></html>')
 const js=s=>win.webContents.executeJavaScript(s),ipc=(op,a={})=>js("window.nest.call("+JSON.stringify(op)+","+JSON.stringify(a)+")")
 stage='license';const auth=await js("window.nest.validateLicense('fixture-license')");assert.equal(auth.ok,true)
 const w=await js("window.nest.workspace()");assert.equal(w.license.plan,'light')
 await js('window.events=[];window.nest.event(e=>window.events.push(e));true')
 stage='state';const st=await ipc('state');const root=st.root;assert(root)
 const chat=await ipc('chat:create',{title:'Light fixture',root});assert(chat.id)
 const initial=fs.readdirSync(root).sort()
 stage='stream';const turn=await ipc('light:chat',{id:chat.id,root,agent:'flash',prompt:'Build a note',files:[],turnId:'11111111-1111-4111-8111-111111111111'})
 const m=turn.messages.at(-1);assert.equal(m.lightStatus,'completed');assert.equal(m.text,'actual first second');assert.equal(m.streamed,true);assert.equal(turn.lightUsage.today,1)
 const events=await js('window.events');assert.deepEqual(events.filter(e=>e.kind==='text').map(e=>e.value),['actual first',' second'])
 const p=m.lightArtifactProposal;assert(p?.id);assert.deepEqual(fs.readdirSync(root).sort(),initial)
 stage='artifact';const args={chatId:chat.id,index:turn.messages.length-1,proposalId:p.id}
 const preview=await ipc('light:artifact-preview',{...args,fileName:'notes.md'});assert.equal(preview.content,'# Created')
 await assert.rejects(ipc('light:artifact-preview',{...args,fileName:'../escape'}))
 assert.equal((await ipc('light:artifact-apply',args)).cancelled,true);assert.deepEqual(fs.readdirSync(root).sort(),initial)
 confirm=true;const saved=await ipc('light:artifact-apply',args);assert.equal(saved.created.length,1);assert.equal(fs.readFileSync(path.join(root,saved.created[0]),'utf8'),'# Created')
 await assert.rejects(ipc('light:artifact-apply',args))
 stage='cancel';const pending=ipc('light:chat',{id:chat.id,root,agent:'flash',prompt:'cancel fixture',files:[],turnId:'22222222-2222-4222-8222-222222222222'})
 let seen=false;for(let i=0;i<30;i++){const ev=await js('window.events');if(ev.some(e=>e.kind==='text'&&e.turnId==='22222222-2222-4222-8222-222222222222')){seen=true;break}await wait(100)}assert(seen)
 await ipc('stop',{chatId:chat.id,turnId:'22222222-2222-4222-8222-222222222222'});const partial=await pending;assert.equal(partial.messages.at(-1).lightStatus,'cancelled');assert.equal(partial.messages.at(-1).text,'actual first');assert.equal(calls,2);stage='complete';finish()
}).catch(finish)
