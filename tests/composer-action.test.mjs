import test from 'node:test'
import assert from 'node:assert/strict'
import {composerIntent,createComposerSteer} from '../renderer/composer-action.mjs'
const turn={id:'a',chatId:'chat',root:'root',provider:'codex'}
const base={working:true,turn,chatId:'chat',root:'root',profileId:'p',text:'',files:0}
test('steer files stay pinned through confirmation, edits, failed receipt and retry',async()=>{
 let s={...base,text:'go',files:1,paths:['один.png']},cleared=0,confirm,respond
 const sent=[]
 const c=createComposerSteer({read:()=>s,confirmFiles:()=>new Promise(r=>confirm=r),send:async request=>{sent.push(request);return respond()},clear:()=>cleared++})
 let p=c.run();s.paths[0]='два.png';confirm(true);assert.equal(await p,false)
 p=c.run();s.profileId='other';confirm(true);assert.equal(await p,false)
 s.profileId='p';p=c.run();confirm(false);assert.equal(await p,false);assert.equal(sent.length,0)
 respond=()=>{throw Error('rejected')}
 p=c.run();confirm(true);assert.equal(await p,false);assert.equal(cleared,0)
 respond=()=>{s.paths=['edited.png']}
 p=c.run();confirm(true);assert.equal(await p,true);assert.equal(cleared,0)
 assert.deepEqual(sent.at(-1),{text:'go',chatId:'chat',turnId:'a',profileId:'p',root:'root',files:['два.png']})
 respond=()=>{}
 p=c.run();confirm(true);assert.equal(await p,true);assert.equal(cleared,1)
})
test('exact selected turn distinguishes stop, steer, normal send and unsupported drafts',()=>{
 assert.equal(composerIntent({...base,working:false}).kind,'send')
 assert.equal(composerIntent(base).kind,'stop')
 assert.equal(composerIntent({...base,text:'clarify'}).kind,'steer')
 assert.equal(composerIntent({...base,chatId:'other',text:'clarify'}).disabled,true)
 assert.equal(composerIntent({...base,turn:{...turn,provider:'light'},text:'clarify'}).kind,'unavailable')
 assert.equal(composerIntent({...base,text:'clarify',files:1}).kind,'unavailable')
 assert.equal(composerIntent({...base,turn:{...turn,stopping:true}}).disabled,true)
 assert.equal(composerIntent({...base,text:'clarify',pending:true}).disabled,true)
 assert.equal(composerIntent({...base,pending:true}).kind,'stop')
})
test('receipt clears only unchanged draft, failed request retained, duplicate denied',async()=>{
 let current={...base,text:'one'},calls=[],clears=0,parked=[],resolve,reject
 const c=createComposerSteer({read:()=>current,send:x=>{calls.push(x);return new Promise((a,b)=>{resolve=a;reject=b})},clear:()=>{clears++;current.text=''},clearParked:p=>parked.push(p)})
 let p=c.run();assert(c.pending());assert.equal(await c.run(),false);assert.equal(calls.length,1);assert.deepEqual(calls[0],{text:'one',chatId:'chat',turnId:'a'});resolve();assert.equal(await p,true);assert.equal(clears,1)
 current={...base,text:'retry'};p=c.run();reject(Error('not available'));assert.equal(await p,false);assert.equal(current.text,'retry')
 p=c.run();current={...base,chatId:'other',turn:{...turn,id:'b',chatId:'other'},text:'new draft'};resolve();assert.equal(await p,true);assert.equal(current.text,'new draft');assert.equal(parked[0].chatId,'chat')
 current={...base,text:'typed'};p=c.run();current.text='typed more';resolve();assert.equal(await p,true);assert.equal(current.text,'typed more');assert.equal(clears,1)
 current={...base,text:'unsupported',turn:{...turn,provider:'light'}};assert.equal(await c.run(),false);assert.equal(current.text,'unsupported');assert.equal(calls.length,4)
})
