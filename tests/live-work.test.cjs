'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {normalize,upsert,createPreviewCache}=require('../main/live-work')
test('allowlisted metadata hashes ID, ignores raw labels/path/commands/output/diff/reasoning/credentials',()=>{
 const raw={type:'mcp',phase:'started',itemId:'secret/abc',label:'token sk-private',at:10,status:'running',fileCount:4,outputBytes:200,arguments:'secret',raw:'secret',path:'C:/private',modelTo:'secret',warningCode:'sk-abc',durationMs:NaN}
 const e=normalize(raw,10);assert(e);assert.equal(e.type,'mcp');assert.equal(e.fileCount,4);assert.equal(e.outputBytes,200);assert.equal(e.status,'running');const s=JSON.stringify(e)
 assert(!s.includes('secret'));assert(!s.includes('sk-private'));assert(!s.includes('C:/private'));assert(!('raw' in e));assert(!('durationMs' in e));assert(!('modelTo' in e))
 assert.equal(normalize({...raw,type:'reasoning'},10),null)
 const model=normalize({type:'model',phase:'completed',itemId:'m',modelTo:'gpt-5.3-codex'},10);assert.equal(model.modelTo,'gpt-5.3-codex')
})
test('lifecycle upsert bounded, duplicates and stale update cannot override terminal',()=>{
 const chat={id:'a',root:'project'},turn='turn'
 const e=normalize({type:'command',phase:'started',itemId:'one'},100)
 assert(upsert(chat,turn,e));assert.equal(upsert(chat,turn,{...e,at:101}),null)
 const update=normalize({type:'command',phase:'completed',itemId:'one',exitCode:0,durationMs:120},102)
 assert(upsert(chat,turn,update));assert.equal(chat.liveWork.length,1);assert.equal(chat.liveWork[0].event.phase,'completed')
 assert.equal(upsert(chat,turn,e),null);assert.equal(upsert(chat,turn,update),null);assert.equal(chat.liveWork[0].event.exitCode,0)
 for(let i=0;i<100;i++)upsert(chat,turn,normalize({type:'file',phase:'completed',itemId:'file-'+i},100))
 assert.equal(chat.liveWork.length,80);assert(chat.liveWork.every(x=>x.chatId==='a'&&x.root==='project'&&x.turnId===turn))
})
test('bounded in-memory thumbnails require exact db, root, project, chat and turn; no raw path',()=>{
 const cache=createPreviewCache({maxBytes:100,maxItems:2}),scope={db:{},root:'p',projectId:'project',chatId:'chat',turnId:'turn'}
 const value={dataUrl:'data:image/png;base64,AAAA',mime:'image/png',width:10,height:20,path:'C:/secret'}
 const ref=cache.add(scope,value);assert(ref.token);assert.deepEqual(cache.get(ref.token,scope),{dataUrl:value.dataUrl,mime:value.mime,width:10,height:20});assert(!JSON.stringify(ref).includes('secret'))
 assert.equal(cache.get(ref.token,{...scope,db:{}}),null);assert.equal(cache.get(ref.token,{...scope,root:'other'}),null);assert.equal(cache.get(ref.token,{...scope,projectId:'other'}),null);assert.equal(cache.get(ref.token,{...scope,chatId:'other'}),null);assert.equal(cache.get(ref.token,{...scope,turnId:'other'}),null)
 assert.equal(cache.add(scope,{...value,dataUrl:'data:text/html;base64,AAAA'}),null);assert.equal(cache.add(scope,{...value,width:99999}),null)
 cache.add(scope,value);cache.add(scope,value);assert.equal(cache.get(ref.token,scope),null);cache.clear()
})
