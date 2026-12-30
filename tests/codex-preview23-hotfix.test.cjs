'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),crypto=require('node:crypto')
const runtime=require('../main/codex-runtime')
test('known preview AppData root discovers only the exact sibling runtime',()=>{
 const appData=path.resolve('fixture-appdata')
 const root=path.join(appData,'Чатик Preview 2.3'),legacy=path.join(appData,'nestdesk-desktop')
 const profile=path.join(root,'working-profiles-v1',crypto.randomUUID())
 const bins=runtime.candidates({base:profile,root,appData,env:{PATH:''},platform:'win32',arch:'x64'})
 const bin=path.join(legacy,'codex-0.180.0',runtime.vendor,'bin','codex.exe')
 const hit=bins.find(x=>x.bin===bin)
 assert.ok(hit);assert.equal(hit.source,'shared');assert.equal(hit.managed,true)
 assert.ok(bins.findIndex(x=>x.bin===bin)>bins.findIndex(x=>x.source==='local'))
 assert.ok(!bins.some(x=>x.bin.includes('codex-home')))
})
test('unrelated roots never gain sibling path',()=>{
 const appData=path.resolve('fixture-appdata')
 for(const root of [path.join(appData,'NotChatik'),path.join(appData,'other','Чатик Preview 2.3')]){
  const bins=runtime.candidates({base:root,root,appData,env:{PATH:''},platform:'win32',arch:'x64'})
  assert.ok(bins.every(x=>x.bin.startsWith(root+path.sep)))
 }
})
