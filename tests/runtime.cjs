'use strict'
// Explicit integration test. Provisions only the separate NestDesk distribution.
const {test}=require('node:test'),assert=require('node:assert/strict')
const {rooms}=require('../main/rooms'),runtime=require('../main/runtime')
const enabled=process.env.ND_WSL_TEST==='1'
test('WSL, projects, files, offline command and both guest CLIs',{skip:!enabled,timeout:720000},async()=>{
 const state={}
 const room=rooms({db:()=>state,save(){},inform(){},authorized:()=>true,proxy:()=>{throw Error('offline')}})
 const invoke=(op,a={})=>room.handle(op,{id:state.room?.current,...a})
 const id=(await invoke('enter')).current
 await invoke('init')
 const file='проект.py'
 await invoke('write',{file,text:"print('Привет')"})
 assert.equal(await invoke('read',{file}),"print('Привет')")
 await assert.rejects(invoke('write',{file,before:'x',existing:true,text:'changed'}))
 assert.deepEqual(await invoke('list'),[file])
 assert.equal((await invoke('syntax',{file,text:"print('Привет')"})).code,0)
 await assert.rejects(invoke('execute',{file,text:"print('Другой текст')"}))
 await assert.rejects(invoke('execute',{file:"bad'file.py",text:''}))
 await invoke('write',{file:'hello.js',text:'console.log(24*2)'})
 assert.equal((await invoke('execute',{file:'hello.js',text:'console.log(24*2)'})).text.trim(),'48')
 let r=await invoke('terminal',{text:"python3 проект.py && node -v && git --version"})
 assert.equal(r.code,0); assert.match(r.text,/Привет\nv\d+.*\ngit version/)
 r=await invoke('terminal',{text:'python3 - <<\'PY\'\n'+
 'import socket,os\nassert os.getuid()==1000\nassert not os.path.exists("/mnt/c") and not os.path.exists("/var/lib/nestdesk")\nassert not any("PROXY" in k for k in os.environ)\nfor af in [40,17]:\n try:socket.socket(af)\n except PermissionError:pass\n else:raise ValueError("socket")\ns=socket.socket();s.settimeout(1)\ntry:s.connect(("192.0.2.1",443))\nexcept OSError:print("offline")\nelse:raise ValueError("direct")\nPY'})
 assert.equal(r.code,0,r.text);assert.match(r.text,/offline/)
 for(const kind of ['claude','codex']){
  const proc=runtime.launch({id,kind,argv:['--version'],proxy:'http://127.0.0.1:9'})
  let out=''
  proc.stdout.on('data',d=>out+=d)
  proc.stdin.end()
  assert.equal(await new Promise(resolve=>proc.once('close',resolve)),0)
  assert.match(out,/\d+\.\d+\.\d+/)
 }
 await invoke('new',{name:'Другой'})
 assert.deepEqual(await invoke('list'),[])
 await assert.rejects(invoke('terminal',{id,text:'pwd'}))
 await invoke('switch',{next:id})
 assert.equal(await invoke('read',{file}),"print('Привет')")
 await invoke('exit')
 await assert.rejects(invoke('terminal',{text:'pwd'}))
})
