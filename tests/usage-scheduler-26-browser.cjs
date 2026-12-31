'use strict'
// Real isolated Chromium fixture; no real user profile and no provider calls.
// Native module server treats the existing bundler CSS import as empty JS,
// while the same stylesheet is linked in the fixture document.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),allowed=new Set(['tests/usage-scheduler-26-ui.html','renderer/scheduled.mjs','renderer/task-quota-view.mjs','renderer/activity-status.mjs','renderer/chat-activity.mjs','renderer/activity-status.css','renderer/scheduled.css','renderer/task-quota-view.css'])
const server=http.createServer((req,res)=>{
 const rel=req.url?.split('?')[0].replace(/^\//,'')
 if(!allowed.has(rel)){res.writeHead(404);res.end();return}
 if(rel.endsWith('.css')&&req.headers['sec-fetch-dest']==='script'){res.setHeader('content-type','text/javascript; charset=utf-8');res.end('export {}');return}
 res.setHeader('content-type',rel.endsWith('.html')?'text/html; charset=utf-8':rel.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8')
 res.end(fs.readFileSync(path.join(root,rel)))
})
function browser(url,width){
 return new Promise((resolve,reject)=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik26-synthetic-browser-')),bin=process.env.CHROMIUM_BIN||'chromium'
  const child=spawn(bin,['--headless=new','--disable-gpu','--disable-background-networking','--disable-component-update','--no-first-run','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--user-data-dir='+tmp,'--window-size='+width+',900','--virtual-time-budget=3000','--dump-dom',url],{stdio:['ignore','pipe','pipe']})
  let output='',errors='',done=false
  const finish=(e)=>{if(done)return;done=true;clearTimeout(timer);const expected=path.join(os.tmpdir(),'chatik26-synthetic-browser-');if(tmp.startsWith(expected)&&path.dirname(tmp)===os.tmpdir())fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});if(e)reject(e);else resolve(output)}
  const timer=setTimeout(()=>{child.kill();finish(Error('Chromium fixture timeout'))},30000)
  child.stdout.on('data',x=>output+=x);child.stderr.on('data',x=>errors+=x)
  child.on('error',finish);child.on('close',code=>finish(code?Error('Chromium exit '+code+' '+errors.slice(-1200)):null))
 })
}
server.listen(0,'127.0.0.1',async()=>{
 try{for(const width of [360,1280]){
  const html=await browser('http://127.0.0.1:'+server.address().port+'/tests/usage-scheduler-26-ui.html',width)
  const result=/<pre id="result">([^<]+)<\/pre>/.exec(html)?.[1]||'missing'
  assert.match(result,/^PASS 12 /,width+'px '+result);console.log(width+'px '+result)
 }}catch(e){console.error(e.message);process.exitCode=1}finally{server.close()}
})
