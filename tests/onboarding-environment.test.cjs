'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {inspectEnvironment,desiredProvider}=require('../main/onboarding-environment')
test('read-only provider inventory reports presence and planned adapter honestly',()=>{
 const env={PATH:'C:\\Fixture\\Tools',SystemRoot:'C:\\Windows'}
 const view=inspectEnvironment({base:'C:\\Fixture\\Profile',platform:'win32',arch:'x64',env,scan:()=>[{id:'codex',status:'detected'},{id:'node',status:'not-detected'},{id:'git',status:'ready',secret:'private-fixture'}],file:f=>/wsl\.exe$|agy\.exe$/i.test(f)})
 assert.equal(view.providers[0].checks[0].state,'detected')
 assert.equal(view.providers[0].checks[1].state,'unknown')
 assert.equal(view.providers[1].checks.find(c=>c.id==='protected-room').state,'unverified')
 assert.equal(view.providers[2].integration,'planned');assert.equal(view.providers[2].checks[0].state,'detected')
 assert.equal(view.providers[2].checks[1].state,'not-supported')
 assert(!JSON.stringify(view).includes('Fixture'));assert(!JSON.stringify(view).includes('private'))
})
test('desired provider is explicit closed enum and does not imply capability',()=>{
 for(const id of ['codex','claude','antigravity'])assert.equal(desiredProvider(id),id)
 for(const x of [undefined,null,'light','gemini','claude.exe','anything'])assert.throws(()=>desiredProvider(x))
 assert.equal(desiredProvider(undefined,{legacy:true}),null)
 const view=inspectEnvironment({platform:'linux',scan:()=>{throw Error('unavailable')},env:{}})
 assert.equal(view.providers[0].integration,'unknown');assert.equal(view.providers[2].integration,'planned')
})
