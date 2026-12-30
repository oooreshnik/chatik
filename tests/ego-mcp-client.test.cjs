'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),{PassThrough}=require('node:stream')
const {client}=require('../main/ego-mcp-client')
function fixture({version='0.1.7',badList=false}={}){
 let spawned,killed=false,requests=[]
 const launch=(bin,args,opts)=>{
  spawned={bin,args,opts};const p=new EventEmitter()
  p.stdin=new PassThrough();p.stdout=new PassThrough();p.stderr=new PassThrough()
  p.kill=()=>{killed=true};let buffer=''
  p.stdin.setEncoding('utf8');p.stdin.on('data',chunk=>{
   buffer+=chunk;let at
   while((at=buffer.indexOf('\n'))>=0){
    const text=buffer.slice(0,at);buffer=buffer.slice(at+1);const m=JSON.parse(text);requests.push(m)
    if(m.id===undefined)continue
    let result
    if(m.method==='initialize')result={serverInfo:{name:'ego-browser',version},protocolVersion:'2025-11-25'}
    else if(m.method==='tools/list')result={tools:(badList?['device_list']:['device_list','space_open','code_run','code_poll','code_kill']).map(name=>({name}))}
    else if(m.method==='tools/call')result={content:[{type:'text',text:'fixture'}]}
    p.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\n')
   }
  })
  return p
 }
 const c=client({launch,home:'/fixture/home',platform:'win32',stat:()=>({isFile:()=>true}),environment:{PATH:'safe',USERPROFILE:'fixture',SECRET_API_KEY:'must-not-cross',HTTPS_PROXY:'secret-proxy'}})
 return {c,requests,spawned:()=>spawned,killed:()=>killed}
}
test('fixed path/args/env, strict handshake and closed tool surface',async()=>{
 const f=fixture()
 assert.equal(f.c.isOpen(),false)
 const info=await f.c.initialize()
 assert.equal(info.version,'0.1.7');assert.equal(f.c.isOpen(),true)
 assert.deepEqual(f.spawned().args,[]);assert.equal(f.spawned().opts.shell,false)
 assert.ok(f.spawned().bin.replaceAll('\\','/').endsWith('/.local/share/ego/active_version_dir/ego-browser-mcp.exe'))
 assert.deepEqual(f.spawned().opts.env,{PATH:'safe',USERPROFILE:'fixture'})
 await assert.rejects(f.c.call('file_upload',{}))
 assert.deepEqual(await f.c.call('device_list',{}),['fixture'])
 assert.ok(f.requests.every(r=>!JSON.stringify(r).includes('must-not-cross')))
 f.c.close();assert.equal(f.c.isOpen(),false);assert.equal(f.killed(),true)
})
test('unverified vendor version or required tool absence fails closed',async()=>{
 for(const option of [{version:'0.2.0'},{badList:true}]){
  const f=fixture(option);await assert.rejects(f.c.initialize());assert.equal(f.c.isOpen(),false);await assert.rejects(f.c.call('device_list',{}));f.c.close()
 }
})

