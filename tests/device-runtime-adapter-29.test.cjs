'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events')
const {createDevBridgeAdapter29}=require('../main/device-runtime-adapter-29')
const packet=o=>{const b=Buffer.from(JSON.stringify(o));return Buffer.concat([Buffer.from([74,b.length>>8,b.length&255]),b])}
const status=state=>({kind:'pairing-status',version:1,protocol:'chatik-v10/1',mode:'chatik',host:'192.168.9.2',voice_port:18655,control_port:18656,fingerprint:'a'.repeat(64),state})
function fixture(){
 let state='unpaired',current=true,installed=false
 const calls=[],children=[],catalog={moduleId:'chatik-bridge',version:'0.2.0-candidate',executableSha256:'b'.repeat(64),executableBytes:123,providerPin:'c'.repeat(64)}
 const native={verifyInstalled:async()=>({ok:installed,path:'C:\\Users\\Demo\\AppData\\Local\\ChatikDeviceBridge-V10\\packages\\chatik-bridge\\0.2.0-candidate\\ChatikBridge.exe',sha256:catalog.executableSha256,bytes:123}),inspectModule:async()=>installed?'installed':'not-installed',installFromPinnedArchive:async()=>{installed=true;return {ok:true,status:'staged'}}}
 const spawnChild=(file,args,opts)=>{
  const child=new EventEmitter(),stdout=child.stdout=new EventEmitter();child.stderr={resume(){}};let op,ended=false
  const emit=(o)=>stdout.emit('data',packet(o)),finish=()=>child.emit('close',0)
  child.stdin=new EventEmitter();child.stdin.end=()=>{ended=true};child.kill=()=>child.emit('close',1)
  child.stdin.write=(b,cb)=>{
   const msg=JSON.parse(String(b));calls.push(msg.kind||msg.op);cb?.()
   setImmediate(()=>{
    if(msg.kind!=='stop')assert.equal(ended,false,'stdin must remain open throughout operation')
    if(msg.version===2){op=msg.op;if(op==='status'){emit(state==='unpaired'?{kind:'runtime-state',state}:status(state));finish()}if(op==='provision'){state='pending';emit(status(state));finish()}if(op==='run')emit({kind:'listening'})}
    else if(msg.kind==='usb-configure'){assert.equal(op,'pairing');assert.deepEqual(msg.selection,{port:'COM5'});state='configured';emit(status(state))}
    else if(msg.kind==='verify'){assert.equal(op,'pairing');emit({kind:'runtime-state',state:'verifying'});emit({kind:'pairing-role',role:'control',state:'verified'});emit({kind:'pairing-role',role:'voice',state:'verified'});state='paired';emit(status(state));finish()}
    else if(msg.kind==='stop')finish() // normal stop flushes then parent may close
   })
   return true
  }
  children.push({file,args,opts,child});return child
 }
 const ctx={owner:{profileId:'primary'},scopeBinding:'d'.repeat(64),current:()=>current}
 const adapter=createDevBridgeAdapter29({native,catalog,chooseArchive:async()=>'C:\\fixture\\bridge.zip',spawnChild,childEnv:{SystemRoot:'C:\\Windows'},timeout:1000})
 return {adapter,ctx,calls,children,revoke:()=>{current=false}}
}
test('real parent adapter keeps writer through provision and pair result; launches pinned path only',async()=>{
 const f=fixture(),a=f.adapter,c=f.ctx
 assert.equal((await a.inspect(c)).module,'not-installed');await a.install(c);assert.equal((await a.inspect(c)).pairing,'unpaired');assert.equal((await a.provision({...c,host:'192.168.9.2',voicePort:18655})).pairing,'pending')
 assert.equal((await a.configure({...c,port:'COM5',ssid:'fixture',password:'synthetic'})).pairing,'configured')
 assert.equal((await a.verify(c)).pairing,'paired');assert.equal((await a.inspect(c)).pairing,'paired')
 const r=await a.openRun(c);const first=await new Promise(resolve=>r.onData(resolve));assert.deepEqual(first,packet({kind:'listening'}));assert.equal(f.children.at(-1).opts.shell,false);assert.equal(f.children.at(-1).opts.windowsHide,true);assert.deepEqual(f.children.at(-1).args,['--dev-session'])
 f.revoke();await assert.rejects(a.inspect(c));assert.equal(r.writeLine('{"kind":"stop"}\n'),false);r.stop();await new Promise(resolve=>setImmediate(resolve))
})
test('null catalog prevents any operation',async()=>{const a=createDevBridgeAdapter29({});assert.equal(a.available,false);assert.deepEqual(await a.inspect({}),{module:'unknown',pairing:'unpaired'});await assert.rejects(a.openRun({}))})
