'use strict'
// Real renderer + real coordinator/harness over a test-only loopback boundary.
// Provider terminal and approval are synthetic, no account, token or internet use.
const {coordinator}=require('../main/windsurf'),{createSubagentHarness,updateRecord}=require('../main/subagent-harness')
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik27-wind-ui-'))
require('esbuild').buildSync({entryPoints:[path.join(__dirname,'windsurf-27-ui.mjs')],bundle:true,format:'esm',outfile:path.join(tmp,'fixture.js'),target:'chrome128',loader:{'.woff2':'dataurl'}})
let x
function fixture(){
 const chat={id:'chat',projectId:'p'},db={chats:[chat]},scope={db,chat,profileId:'a',root:'fixture',projectId:'p',chatId:'chat',accountStamp:'fixture'}
 const events=[],calls=[],merges=[]
 const alive=s=>s.db===db&&s.chat===chat&&['profileId','projectId','chatId','root','accountStamp'].every(k=>s[k]===scope[k])
 const harness=createSubagentHarness({resolveScope:r=>({...scope,model:r.model,effort:r.effort}),alive,confirm:async()=>true,persist:(_,r)=>updateRecord(chat,r),emit(){},
  launch:async(s,r,{emit})=>{
   const {promise,resolve}=Promise.withResolvers(),task={done:promise,stop:()=>{emit({kind:'provider-terminal',terminal:true,status:'cancelled'});resolve('stop')}}
   calls.push(result=>{emit({kind:'text',value:JSON.stringify(result)});emit({kind:'provider-terminal',terminal:true,status:'completed'});resolve('')})
   emit({kind:'provider-turn'})
   return {task}
  }
 })
 const wind=coordinator({harness,alive,selected:()=>true,available:()=>true,selection:(model,effort)=>({model,effort}),save(){},emit:e=>events.push(e),confirm:async()=>true,
  integrate:async(s,r,rows,guard,started)=>{assert(guard());started();merges.push(rows);return {ok:true}}
 })
 return {chat,scope,calls,merges,events,wind}
}
const server=http.createServer(async(req,res)=>{
 const rel=req.url?.split('?')[0]
 if(req.method==='POST'&&rel==='/rpc'){
  const chunks=[];for await(const c of req)chunks.push(c)
  let value,error
  try{
   const {op,a}=JSON.parse(Buffer.concat(chunks).toString())
   if(op==='fixture:state')value={run:x.chat.windsurf,calls:x.calls.length,merges:x.merges.length,reportIds:x.merges[0]?.map(r=>r.taskId)}
   else if(op==='fixture:finish'){assert(x.calls[a.index]);x.calls[a.index](a.result)}
   else if(op.startsWith('windsurf:')){
    assert(['profileId','projectId','chatId'].every(k=>a[k]===x.scope[k]))
    value=await x.wind.handle(x.scope,op.slice(9),a)
   }else throw Error('Unsupported fixture operation')
   await new Promise(setImmediate)
  }catch(e){error=e.message}
  res.setHeader('content-type','application/json; charset=utf-8');res.end(JSON.stringify({value,events:x.events.splice(0),error}));return
 }
 let file
 if(rel==='/'){
  res.setHeader('content-type','text/html; charset=utf-8')
  res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Windsurf 2.7 synthetic QA</title><link rel="stylesheet" href="/fixture.css"><body style="margin:0;background:#111;color:white"><pre id="result">PENDING</pre><script type="module" src="/fixture.js"></script>');return
 }
 if(rel==='/fixture.js'||rel==='/fixture.css')file=path.join(tmp,rel.slice(1))
 else if(/^\/mode-heroes\/mode-[a-z0-9-]+-hero-preview\.png$/.test(rel))file=path.join(root,'renderer',rel.slice(1))
 if(!file||!fs.existsSync(file)){res.writeHead(404);res.end();return}
 res.setHeader('content-type',rel.endsWith('.css')?'text/css; charset=utf-8':rel.endsWith('.png')?'image/png':'text/javascript; charset=utf-8')
 res.end(fs.readFileSync(file))
})
function browser(url,width){
 return new Promise((resolve,reject)=>{
  // Playwright gives an exact mobile viewport; intercept every non-fixture request.
  const script=`import sys
from playwright.sync_api import sync_playwright
from urllib.parse import urlsplit
url,width,exe=sys.argv[1:]
origin=urlsplit(url)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=exe,headless=True,args=['--no-zygote','--single-process','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':int(width),'height':900},reduced_motion='reduce')
    def route(r):
        target=urlsplit(r.request.url)
        if (target.scheme,target.netloc)==(origin.scheme,origin.netloc):r.continue_()
        else:r.abort()
    page.route('**/*',route)
    page.goto(url,wait_until='domcontentloaded')
    assert page.evaluate('innerWidth')==int(width)
    page.wait_for_function("document.querySelector('#result').textContent!=='PENDING'",timeout=20000)
    print(page.locator('#result').inner_text())
    browser.close()
`
  const child=spawn(process.env.PYTHON_BIN||'python3',['-B','-c',script,url,String(width),process.env.CHROMIUM_BIN||'/tmp/chromium'],{stdio:['ignore','pipe','pipe']})
  let output='',errors='',done=false
  const finish=e=>{if(done)return;done=true;clearTimeout(timer);if(e)reject(e);else resolve(output.trim())}
  const timer=setTimeout(()=>{child.kill();finish(Error('Chromium fixture timeout'))},30000)
  child.stdout.on('data',v=>output+=v);child.stderr.on('data',v=>errors+=v)
  child.on('error',finish);child.on('close',code=>finish(code?Error('Chromium exit '+code+' '+errors.slice(-1500)):null))
 })
}
server.listen(0,'127.0.0.1',async()=>{
 try{
  for(const width of [360,1280]){
   x=fixture()
   const result=await browser('http://127.0.0.1:'+server.address().port+'/',width)
   assert.match(result,/^PASS 30 /,width+'px '+result)
   console.log(width+'px '+result);x.wind.shutdown()
  }
 }catch(e){console.error(e.message);process.exitCode=1}
 finally{x?.wind.shutdown();server.close();fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3})}
})
