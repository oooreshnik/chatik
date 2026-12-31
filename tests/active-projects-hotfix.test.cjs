'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createChatActivity}=require('../main/chat-activity'),active=require('../main/active-projects'),live=require('../main/live-work')
test('actual registry: two independent active project scopes, typed names/action/elapsed and exact open target',()=>{
 const db={chats:[{id:'a',root:'C:/a',projectId:'pa',title:'Chat A'},{id:'b',root:'C:/b',projectId:'pb',title:'Chat B'}],projectRegistry:[{id:'pa',root:'C:/a',name:'Project A',status:'active'},{id:'pb',root:'C:/b',name:'Project B',status:'active'}]}
 const events=[],reg=createChatActivity(e=>events.push(e)),stopped=[]
 const a=reg.begin({chatId:'a',turnId:'ta',root:'C:/a',provider:'codex',write:true,control:{stop:()=>stopped.push('a')}})
 const b=reg.begin({chatId:'b',turnId:'tb',root:'C:/b',provider:'codex',write:true,control:{stop:()=>stopped.push('b')}})
 assert.equal(active.snapshot(db,reg.items()).rows.length,2)
 reg.progress(a,{kind:'session'});reg.progress(b,{kind:'text'});reg.detail(a,{type:'mcp',raw:'SECRET'})
 assert.equal(active.snapshot(db,reg.items()).rows[0].action,'thinking','unscoped event ignored')
 reg.detail(a,{type:'mcp',phase:'started',itemId:'tool-1',raw:'SECRET'})
 const rows=active.snapshot(db,reg.items()).rows
 assert(rows.every(x=>x.providerStarted&&x.startedAt>0&&x.updatedAt>=x.startedAt&&!Object.hasOwn(x,'root')))
 assert.equal(rows[0].action,'mcp');assert.equal(rows[0].projectName,'Project A')
 assert.equal(rows[1].status,'responding');assert(!JSON.stringify(rows).includes('SECRET'))
 assert.deepEqual(active.openTarget(db,reg.items(),null,{projectId:'pb',chatId:'b',turnId:'tb'}),{root:'C:/b',projectId:'pb',chatId:'b',turnId:'tb'})
 assert.equal(active.openTarget(db,reg.items(),null,{projectId:'pa',chatId:'b',turnId:'tb'}),null)
 reg.pick({chatId:'a',turnId:'ta'}).control.stop();reg.end(a,'cancelled');assert.deepEqual(stopped,['a'])
 assert.equal(active.snapshot(db,reg.items()).rows[0].chatId,'b');assert.equal(active.openTarget(db,reg.items(),null,{projectId:'pa',chatId:'a',turnId:'ta'}),null)
 assert.equal(active.snapshot(null,[]).known,false)
 const light=active.snapshot(db,[],{provider:'light',chatId:'a',turnId:'light',root:'C:/a',status:'responding',started:true,startedAt:1,updatedAt:2});assert.equal(light.rows.length,1);assert.equal(light.rows[0].provider,'light')
})
test('actual first seen timeline anchor remains stable through lifecycle update; old rows not guessed',()=>{
 const c={id:'chat',root:'root'},e=live.normalize({type:'command',phase:'started',itemId:'id'})
 const a=live.upsert(c,'turn',e,80,{messageIndex:4,textOffset:10,sequence:1});assert.deepEqual(a.anchor,{messageIndex:4,textOffset:10,sequence:1})
 const b=live.upsert(c,'turn',{...e,phase:'completed'},80,{messageIndex:4,textOffset:100,sequence:2});assert.deepEqual(b.anchor,a.anchor)
 const old=live.upsert(c,'old',live.normalize({type:'file',phase:'completed',itemId:'older'}));assert(!old.anchor)
})
test('only reduced bounded verified thumbnail record is durable, exact scope and expiry; revoked chat purges',()=>{
 const db={chats:[{id:'chat',root:'root',projectId:'p',liveWork:[]}]},scope={db,chatId:'chat',turnId:'turn',root:'root',projectId:'p'}
 const cache=live.createPreviewCache(),value={mime:'image/png',width:10,height:20,dataUrl:'data:image/png;base64,AAAA'},ref=cache.add(scope,value)
 live.upsert(db.chats[0],'turn',{...live.normalize({type:'image-view',phase:'completed',itemId:'image'}),preview:ref})
 assert(live.rememberThumbnail(db,scope,ref,value,1000));assert.equal(db.liveThumbnailStore.length,1)
 const restored=JSON.parse(JSON.stringify(db)),restoredScope={...scope,db:restored}
 assert.deepEqual(live.storedThumbnail(restored,restoredScope,ref.token,1001),value)
 assert.equal(live.storedThumbnail(restored,{...restoredScope,chatId:'other'},ref.token,1001),null)
 assert.equal(live.storedThumbnail(restored,{...restoredScope,projectId:'other'},ref.token,1001),null)
 assert.equal(live.storedThumbnail(restored,restoredScope,ref.token,7*86400000+1001),null)
 db.chats[0].liveWork=[];live.pruneThumbnails(db,1001);assert.deepEqual(db.liveThumbnailStore,[])
 assert.equal(live.safeImageFilename('C:\\a\\image.png'),'image.png');assert.equal(live.safeImageFilename('C:\\a\\api-key-token.png'),null)
})
