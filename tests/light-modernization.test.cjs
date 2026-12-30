'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const light=require('../main/light'),ctx=require('../main/light-context'),stream=require('../main/light-stream'),art=require('../main/light-artifacts'),route=require('../main/route')
function fixture(t){const base=fs.realpathSync.native(os.tmpdir()),root=fs.mkdtempSync(path.join(base,'chatik-light-192-'));t.after(()=>{const resolved=fs.realpathSync.native(root);if(path.dirname(resolved)===base&&path.basename(resolved).startsWith('chatik-light-192-'))fs.rmSync(resolved,{recursive:true,force:true})});return root}
function wire(lines,chunk=7){const bytes=Buffer.from(lines.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+'\n');let i=0;return new ReadableStream({pull(c){if(i>=bytes.length){c.close();return}c.enqueue(new Uint8Array(bytes.subarray(i,i+=chunk)))}})}
test('bounded local summary preserves recent context, excludes errors and redacts inherited keys',()=>{
 const messages=[];for(let i=0;i<15;i++)messages.push({role:'user',text:'Question '+i+' with detail'},{role:'assistant',text:'Answer '+i+' context'})
 messages.push({role:'user',text:'sk-'+'1234567890'.repeat(3)}, {role:'assistant',text:'ok'})
 messages.push({role:'user',text:'failed user'}, {role:'assistant',text:'bad',error:'failure'})
 const packed=ctx.packHistory({messages})
 assert(packed.messages.length<=8);assert(packed.stats.summaryChars>0);assert(packed.stats.olderSummarized>0);assert(packed.stats.historyChars<=14400)
 const text=JSON.stringify(packed.messages);assert(!text.includes('failed user'));assert(!text.includes('sk-123456'));assert(text.includes('redacted key'))
 assert(ctx.packHistory({messages},{protocol:'history-v1',maxMessages:100,maxMessageChars:9000,maxTotalChars:999999}).messages.length<=16)
})
test('actual NDJSON chunks split UTF8, terminal usage, malformed/truncated and abort partial',async()=>{
 const deltas=[],result=await stream.readNdjson(wire([{type:'delta',text:'Привет '},{type:'delta',text:'Шеф'},{type:'done',usage:{today:2}}],3),{onDelta:d=>deltas.push(d)})
 assert.deepEqual(deltas,['Привет ','Шеф']);assert.equal(result.text,'Привет Шеф');assert.equal(result.streamed,true);assert.equal(result.usage.today,2)
 await assert.rejects(stream.readNdjson(wire([{type:'delta',text:'partial'}])),e=>e.partial==='partial')
 await assert.rejects(stream.readNdjson(wire([{type:'delta',text:'actual'},{type:'done',text:'mismatch'}])),e=>e.partial==='actual')
 const ctl=new AbortController();await assert.rejects(stream.readNdjson(wire([{type:'delta',text:'before abort'},{type:'done'}]),{signal:ctl.signal,onDelta:()=>ctl.abort()}),e=>e.partial==='before abort')
})
test('request negotiates explicit capability only; one legacy JSON response is never fake streamed',async()=>{
 const old=route.via,calls=[]
 try{
  route.via=async(_proxy,_url,opts)=>{calls.push(opts);return {ok:true,status:200,contentType:'application/json',text:async()=>JSON.stringify({text:'legacy',usage:{enabled:true,daily:100,today:7,cost:{flash:1}}})}}
  const d=[];const a=await light.request({token:'fixture'}, {},'https://fixture.invalid','chat',{model:'flash'},null,{onDelta:x=>d.push(x)})
  assert.equal(a.streamed,false);assert.equal(d.length,0);assert.equal(calls.length,1);assert(!JSON.parse(calls[0].body).stream)
  const b=await light.request({token:'fixture',capabilities:{stream:'ndjson-v1'}},{},'https://fixture.invalid','chat',{model:'flash'},null,{onDelta:x=>d.push(x)})
  assert.equal(b.streamed,false);assert.equal(calls.length,2);assert.equal(JSON.parse(calls[1].body).stream,'ndjson-v1')
  route.via=async()=>({ok:true,status:200,contentType:'application/x-ndjson; charset=utf-8',body:wire([{type:'delta',text:'actual'},{type:'done'}])})
  const c=await light.request({token:'fixture',capabilities:{stream:'ndjson-v1'}},{},'https://fixture.invalid','chat',{model:'flash'},null,{onDelta:x=>d.push(x)})
  assert.equal(c.streamed,true);assert.deepEqual(d,['actual'])
 }finally{route.via=old}
})
test('artifact proposals validate manifest and save only explicit new folder, no overwrite or traversal',t=>{
 const root=fixture(t);fs.writeFileSync(path.join(root,'index.html'),'original')
 for(const name of ['../escape.js','C:\\\\escape.js','.env','CON.txt','setup.py','foo.exe'])assert.equal(art.proposal({artifacts:[{name,content:'x'}]}),null,name)
 const p=art.proposal({artifacts:[{name:'index.html',content:'<html><body>Safe preview</body></html>'},{name:'style.css',content:'body{}'}]})
 assert.equal(p.status,'proposed');assert.equal(fs.readdirSync(root).length,1)
 const altered=structuredClone(p);altered.files[0].content='tamper';assert.throws(()=>art.apply(root,altered))
 const result=art.apply(root,p);assert.equal(result.created.length,2);assert(result.preview.endsWith('/index.html'));assert.equal(fs.readFileSync(path.join(root,'index.html'),'utf8'),'original');assert(result.created.every(x=>fs.existsSync(path.join(root,x))))
 assert.equal(art.proposal({text:'\x60\x60\x60js\nx\n\x60\x60\x60'},{legacyHtml:true}),null)
})
function chatFixture(root){const db={root,chats:[{id:'chat',root,title:'Fixture',projectId:'project',messages:[]}]},snapshots=[]
 const opts={a:{id:'chat',agent:'flash',prompt:'Build a website',files:[]},db,root,read:()=>{throw Error('unused')},write:()=>{throw Error('no auto writes')},reference:()=>{throw Error('unused')},save:()=>snapshots.push(structuredClone(db)),alive:()=>true,isCurrent:()=>true,usage:{enabled:true,cost:{flash:1}},turnId:'fixture-turn'}
 return {db,snapshots,opts}
}
test('Lite actual streaming turn checkpoints pending and proposes files without auto-save',async t=>{
 const root=fixture(t),f=chatFixture(root),deltas=[]
 const out=await light.chat({...f.opts,onDelta:x=>deltas.push(x),send:async(op,payload,{onDelta})=>{
  assert.equal(op,'chat');assert.equal(f.snapshots.at(-1).chats[0].messages.at(-1).lightStatus,'pending')
  onDelta('hello ');onDelta('world')
  return {text:'hello world',usage:{enabled:true,daily:100,today:2,cost:{flash:1}},artifacts:[{name:'notes.md',content:'# Created'}]}
 }})
 const reply=out.messages.at(-1);assert.equal(reply.lightStatus,'completed');assert.equal(reply.text,'hello world');assert.deepEqual(deltas,['hello ','world']);assert.equal(reply.streamed,true);assert.equal(reply.lightArtifactProposal.files[0].name,'notes.md');assert.equal(fs.readdirSync(root).length,0);assert.equal(out.lightUsage.today,2)
})
test('legacy complete HTML remains explicit preview; cancelled partial and interrupted recovery preserved',async t=>{
 const root=fixture(t),f=chatFixture(root)
 const out=await light.chat({...f.opts,send:async()=>({text:'<html><body>draft</body></html>'})})
 assert.equal(out.messages.at(-1).lightArtifactProposal.source,'legacy-preview');assert.equal(out.messages.at(-1).streamed,false);assert.equal(fs.readdirSync(root).length,0)
 let alive=true
 const cancelled=await light.chat({...f.opts,a:{...f.opts.a,prompt:'Second'},alive:()=>alive,send:async(_op,_payload,{onDelta})=>{onDelta('partial');alive=false;throw Error('aborted')}})
 assert.equal(cancelled.messages.at(-1).text,'partial');assert.equal(cancelled.messages.at(-1).lightStatus,'cancelled');assert.equal(cancelled.lightUsage,undefined)
 const pending={role:'assistant',provider:'light',text:'saved draft',lightStatus:'streaming'};f.db.chats[0].messages.push(pending)
 assert.equal(light.recoverPending(f.db),true);assert.equal(pending.lightStatus,'interrupted');assert.equal(pending.text,'saved draft');assert.equal(light.recoverPending(f.db),false)
})
test('account replacement never final-saves into new scope; actual model/usage metadata only',async t=>{
 const root=fixture(t),f=chatFixture(root);let current=true
 await assert.rejects(light.chat({...f.opts,isCurrent:()=>current,send:async()=>{current=false;return {text:'not saved'}}}),/Контекст/)
 assert.equal(f.snapshots.length,1);assert.equal(f.snapshots[0].chats[0].messages.at(-1).lightStatus,'pending')
 const usage=light.normalizeUsage({enabled:true,daily:100,today:4,monthly:'bad',models:['flash','unknown'],cost:{flash:2,pro:8}})
 assert.equal(usage.today,4);assert(!Object.hasOwn(usage,'monthly'));assert.deepEqual(usage.models.map(x=>x.id),['flash']);assert(!light.modelAllowed('pro',usage))
 assert.equal(light.normalizeUsage(undefined),undefined)
})
