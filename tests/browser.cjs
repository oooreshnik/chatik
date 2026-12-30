const test=require('node:test'),assert=require('node:assert/strict')
const http=require('node:http'),path=require('node:path'),os=require('node:os'),fs=require('node:fs')
const {tunnel,windowsOwner,allowed}=require('../main/browser-proxy')
const {profile,executable,args,launch,receive,forward,browser}=require('../main/browser')
const proxy={type:'http',host:'127.0.0.1',login:'fixture',password:'only-fixture'}
function connect(port,target){
 return new Promise((ok,no)=>{
  const req=http.request({host:'127.0.0.1',port,path:target,method:'CONNECT',agent:false})
  req.on('error',no);req.on('connect',(r,s)=>{s.destroy();ok(r.statusCode)});req.end()
 })
}
async function fixture(t){
 const list=[]
 const server=http.createServer()
 server.on('connect',(r,s)=>{
  s.on('error',()=>{})
  list.push([r.url,r.headers['proxy-authorization']])
  s.end('HTTP/1.1 200 OK\r\n\r\n')
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>server.close())
 return {server,list,config:{...proxy,port:server.address().port}}
}
test('license profile, target and argv boundaries',()=>{
 const dir=profile(os.tmpdir(),'sample-secret','Chrome')
 assert.notEqual(dir,profile(os.tmpdir(),'other','Chrome'))
 assert(!dir.includes('sample-secret'))
 assert(!args(dir,8888,'https://example.org').join(' ').includes('only-fixture'))
 for(const x of ['localhost:443','127.0.0.1:443','user@example.org:443','example.org:80','example.org:443\n'])assert(!allowed(x))
 assert.throws(()=>browser({}).page('constructor'))
 assert.throws(()=>browser({}).open('https://example.org/'))
})
test('authorized CONNECT, no access for foreign client, expired session or dead upstream',async t=>{
 const {server,list,config}=await fixture(t)
 let valid=true,owned=false
 const link=await tunnel(config,()=>owned,()=>valid)
 t.after(()=>link.stop())
 const send=()=>connect(link.port,'example.org:443')
 assert.equal(await send(),403)
 owned=true
 assert.equal(await send(),200)
 assert.deepEqual(list,[['example.org:443','Basic '+Buffer.from('fixture:only-fixture').toString('base64')]])
 link.pause(true)
 await assert.rejects(send())
 assert.equal(list.length,1)
 link.pause(false)
 assert.equal(await send(),200)
 valid=false
 assert.equal(await send(),403)
 valid=true
 server.close()
 assert.equal(await send(),502)
 link.stop()
 await assert.rejects(send())
})
test('Claude login helper accepts only one valid handoff',{skip:process.platform!=='win32'},async t=>{
 let url
 const p=await receive(v=>{url=v})
 t.after(p.close)
 await assert.rejects(forward(p.target,'https://evil.example/'))
 const address='https://claude.ai/oauth/authorize?state=fixture'
 await forward(p.target,address)
 assert.equal(url,address)
 await assert.rejects(forward(p.target,address))
})
test('real Windows Chromium with temporary profile and synthetic upstream',{skip:!process.env.ND_CHROME_TEST,timeout:35000},async t=>{
 const {list,config}=await fixture(t)
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nd-browser-'))
 const {bin}=executable()
 let proc
 const link=await tunnel(config,windowsOwner(()=>proc?.pid),()=>true)
 t.after(()=>{link.stop();if(proc?.exitCode===null)proc.kill()})
 proc=launch(bin,['--headless=new','--dump-dom',...args(dir,link.port,'https://example.org/')])
 assert.equal(await connect(link.port,'unauthorized.example:443'),403)
 for(let n=0;n<100&&!list.some(([u])=>u==='example.org:443');n++)await new Promise(r=>setTimeout(r,200))
 assert(list.some(([u])=>u==='example.org:443'),JSON.stringify(list.map(x=>x[0])))
 assert(!list.some(([u])=>u==='unauthorized.example:443'))
 if(proc.exitCode===null)await Promise.race([new Promise(ok=>proc.once('exit',ok)),new Promise(ok=>setTimeout(ok,3000))])
 if(proc.exitCode!==null&&path.dirname(dir)===os.tmpdir()&&path.basename(dir).startsWith('nd-browser-'))fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
})
test('second link reuses Chromium session, stop invalidates queued requests',{skip:!process.env.ND_CHROME_TEST,timeout:45000},async t=>{
 const {list,config}=await fixture(t)
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'nd-dual-'))
 const cp=require('node:child_process'),original=cp.spawn,children=[]
 const file=require.resolve('../main/browser')
 delete require.cache[file]
 t.mock.method(cp,'spawn',(bin,argv,opts)=>{
  const child=original(bin,['--start-minimized',...argv],opts)

  children.push(child)
  return child
 })
 const isolated=require(file)
 t.mock.restoreAll()
 delete require.cache[file]
 const app=isolated.browser({protect:async file=>file,profileInfo:()=>({locale:'nl_NL',timezone:'Europe/Amsterdam'}),base:fs.realpathSync.native(base),settings:()=>({licenseKey:'test'}),proxy:()=>config,authorized:()=>true})
 t.after(async()=>{
  app.stop()
  for(const proc of children)if(proc.exitCode===null&&!proc.signalCode)proc.kill()
  await new Promise(ok=>setTimeout(ok,800))
  if(path.dirname(base)===os.tmpdir()&&path.basename(base).startsWith('nd-dual-'))fs.rmSync(base,{recursive:true,force:true,maxRetries:4})
 })
 const waitFor=async host=>{
  for(let n=0;n<65&&!list.some(([u])=>u===host+':443');n++)await new Promise(r=>setTimeout(r,200))
  assert(list.some(([u])=>u===host+':443'),host+JSON.stringify(list.map(x=>x[0])))
 }
 await app.page('chatgpt')
 await waitFor('chatgpt.com')
 app.pause(true)
 assert(app.status().paused)
 await assert.rejects(app.page('claude'),/Возобновите/)
 app.pause(false)
 assert(!app.status().paused)
 assert.equal(children.length,1)
 const failure=await app.page('claude').catch(e=>e)
 await waitFor('claude.ai')
 if(failure instanceof Error)throw failure
 assert.equal(app.status().running,true)
 const next=app.page('ip')
 app.stop()
 await assert.rejects(next)
 assert.equal(app.status().running,false)
})
test('pause disconnects an established CONNECT tunnel without changing the listener',{timeout:6000},async t=>{
 const server=http.createServer()
 server.on('connect',(_,remote)=>{
  remote.on('error',()=>remote.destroy())
  remote.on('end',()=>remote.end())
  remote.write('HTTP/1.1 200 OK\r\n\r\n')
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>server.close())
 const link=await tunnel({...proxy,port:server.address().port},()=>true,()=>true)
 t.after(()=>link.stop())
 const client=await new Promise((ok,no)=>{
  const req=http.request({host:'127.0.0.1',port:link.port,path:'example.org:443',method:'CONNECT',agent:false})
  req.on('error',no)
  req.on('connect',(r,s)=>{s.on('error',()=>s.destroy());s.resume();ok(s)})
  req.end()
 })
 const closed=new Promise(ok=>client.once('close',ok))
 link.pause(true)
 await closed
 assert(link.status().paused)
 link.pause(false)
 assert.equal(await connect(link.port,'example.org:443'),200)
})
