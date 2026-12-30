const test=require('node:test'),assert=require('node:assert/strict'),{URLS,flag,controller}=require('../main/neurooffice')
test('internal flag is explicit, production blocks entry and direct lazy open',async()=>{
 assert.equal(flag({}),false);assert.equal(flag({CHATIK_INTERNAL_NEUROOFFICE:'true'}),false);assert.equal(flag({CHATIK_INTERNAL_NEUROOFFICE:'1'}),true)
 let n=0;const c=controller({enabled:false,authorized:()=>true,open:async()=>{n++}})
 assert.equal((await c.handle('status')).enabled,false)
 await assert.rejects(c.handle('enter'));await assert.rejects(c.handle('activate'));await assert.rejects(c.handle('youtube'));assert.equal(n,0);assert.equal(c.canOpen(URLS.github),false)
})
test('authorized explicit mode opens actual repo first; YouTube only first click, target reuse/fixed allowlist',async()=>{
 let seq=0,live=true,authorized=true,calls=[]
 const c=controller({enabled:true,authorized:()=>authorized,alive:()=>live,open:async(url,signal,target)=>{calls.push({url,target});return {running:true,targetId:target||'target-'+(++seq)}}})
 await assert.rejects(c.handle('youtube'));assert.equal(calls.length,0)
 const s=await c.handle('enter');assert.equal(s.githubOpened,true);assert.equal(s.youtubeOpened,false);assert.deepEqual(calls.map(x=>x.url),[URLS.github])
 assert.equal(c.canOpen(URLS.github),true);assert.equal(c.canOpen('https://example.invalid'),false)
 await c.handle('youtube');assert.deepEqual(calls.map(x=>x.url),[URLS.github,URLS.youtube])
 await c.handle('youtube');assert.equal(calls.at(-1).target,'target-2')
 c.leave();assert.equal(c.canOpen(URLS.youtube),false);await assert.rejects(c.handle('youtube'))
 await c.handle('enter');assert.equal(calls.at(-1).target,'target-1')
 live=false;await c.handle('github');assert.equal(calls.at(-1).target,undefined)
 authorized=false;assert.equal(c.canOpen(URLS.github),false);await assert.rejects(c.handle('enter'))
})
test('restoring local panel never opens GitHub or YouTube; click opens only selected tab',async()=>{
 const calls=[];let authorized=true;const c=controller({enabled:true,authorized:()=>authorized,open:async(url)=>{calls.push(url);return {targetId:'x'}}})
 const s=await c.handle('activate');assert.equal(s.active,true);assert.equal(s.page,'github');assert.equal(s.githubOpened,false);assert.equal(calls.length,0);await c.handle('activate');assert.equal(calls.length,0)
 await c.handle('youtube');assert.deepEqual(calls,[URLS.youtube]);c.leave();await c.handle('activate');assert.deepEqual(calls,[URLS.youtube]);authorized=false;assert.equal(c.canOpen(URLS.github),false);await assert.rejects(c.handle('activate'))
})
test('leave aborts in-flight browser launch without background YouTube or stale status',async()=>{
 let signal,resolve;const c=controller({enabled:true,authorized:()=>true,open:(_,s)=>{signal=s;return new Promise(r=>resolve=r)}})
 const running=c.handle('enter');assert.equal(c.status().active,true);c.leave();assert.equal(signal.aborted,true);resolve({targetId:'late'});const reply=await running
 assert.equal(reply.active,false);assert.equal(reply.githubOpened,false);assert.equal(reply.youtubeOpened,false)
})
