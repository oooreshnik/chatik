'use strict'
const assert=require('node:assert/strict')
const {CATALOG,createDownloadCenter,installGodot,wingetEnvironment,GODOT_URL,GODOT_SHA}=require('../main/download-center')
const tick=ms=>new Promise(r=>setTimeout(r,ms))
async function main(){
 let eligible=true,free=4*1024**3,installed=new Set(),started=[],events=[],opened=[],approved=true,confirmation
 const c=createDownloadCenter({inspect:()=>CATALOG.map(x=>({...x,status:installed.has(x.id)?'detected':'not-detected',autoSupported:x.kind!=='manual'})),disk:()=>free,eligible:()=>eligible,confirm:async p=>{confirmation=p;return approved},open:async u=>opened.push(u),installCodex:async(s,progress)=>{started.push('codex');progress(35);installed.add('codex')},installGodot:async({signal,progress})=>{started.push('godot');progress('checking-source');installed.add('godot')},emit:e=>events.push(e)})
 assert.equal((await c.handle('download-center:state')).catalog.length,CATALOG.length)
 await assert.rejects(c.handle('download-center:prepare',{ids:['arbitrary']}));await assert.rejects(c.handle('download-center:open',{id:'ego',url:'https://wrong.test'}))
 free=1;await assert.rejects(c.handle('download-center:prepare',{ids:['godot']}));free=4*1024**3
 let p=await c.handle('download-center:prepare',{ids:['codex','godot','ego']});assert.equal(p.install.length,2);assert.equal(p.manual[0].id,'ego');assert.equal(p.reserve,3*1024**3);assert.equal(started.length,0)
 approved=false;await c.handle('download-center:start',{planId:p.planId});assert.equal(started.length,0)
 p=await c.handle('download-center:prepare',{ids:['codex','godot','ego']});approved=true;await c.handle('download-center:start',{planId:p.planId});while(c.busy())await tick(1)
 assert.deepEqual(started,['codex','godot']);assert.equal(confirmation.kind,'install');assert.equal(confirmation.install[1].version,'4.5.1')
 assert((await c.handle('download-center:state')).queue.every(x=>x.state==='detected-after-install'));assert(events.some(e=>e.downloadCenter.queue.some(x=>x.percent===35)))
 await c.handle('download-center:open',{id:'ego'});assert.deepEqual(opened,['https://lite.ego.app/download'])
 eligible=false;await assert.rejects(c.handle('download-center:prepare',{ids:['godot']}));await assert.rejects(c.handle('download-center:open',{id:'ego'}))
 const calls=[];let controller=new AbortController()
 const inherited={...process.env,OPENAI_API_KEY:'synthetic-provider-key',HTTPS_PROXY:'synthetic-proxy-secret',NODE_OPTIONS:'bad',PSModulePath:'bad',CHATIK_TOKEN:'bad'}
 await installGodot({signal:controller.signal,env:inherited,winget:async()=>'/fixed/winget.exe',execute:async(exe,args,opts)=>{calls.push({exe,args,opts});return {stdout:GODOT_URL+'\n'+GODOT_SHA}}})
 for(const {opts} of calls){assert.deepEqual(opts.env,wingetEnvironment(inherited));assert(!['OPENAI_API_KEY','HTTPS_PROXY','NODE_OPTIONS','PSModulePath','CHATIK_TOKEN'].some(k=>Object.hasOwn(opts.env,k)));assert(!Object.values(opts.env).some(v=>v.includes('synthetic-provider-key')||v.includes('synthetic-proxy-secret')))}
 assert.equal(calls.length,2);assert.equal(calls[0].args[0],'show');assert.equal(calls[1].args[0],'install');assert(calls[1].args.includes('--exact')&&calls[1].args.includes('--source')&&calls[1].args.includes('--scope'))
 assert(!calls.flatMap(x=>x.args).some(x=>/^--accept|--force|--ignore-security-hash/.test(x)))
 let n=0;await assert.rejects(installGodot({signal:controller.signal,winget:async()=>'/fixed/winget.exe',execute:async()=>{n++;return {stdout:'unexpected'}}}),/source-verification/);assert.equal(n,1)
 // Cancel an active queue; no subsequent package starts even if first install exits later.
 let unblock,second=false
 const d=createDownloadCenter({inspect:()=>CATALOG.map(x=>({...x,status:'not-detected',autoSupported:true})),disk:()=>free,eligible:()=>true,confirm:async()=>true,installCodex:()=>new Promise(r=>unblock=r),installGodot:()=>{second=true}})
 p=await d.handle('download-center:prepare',{ids:['codex','godot']});await d.handle('download-center:start',{planId:p.planId});await d.handle('download-center:cancel');unblock();while(d.busy())await tick(1)
 assert.equal(second,false);assert.equal((await d.handle('download-center:state')).queueState,'cancelled-check-system')
 console.log('PASS Download Center exact queue/approval, disk, cancel, source pin, no unsafe flags, manual links and truthful statuses (mock only)')
}
main().catch(e=>{console.error(e);process.exitCode=1})
