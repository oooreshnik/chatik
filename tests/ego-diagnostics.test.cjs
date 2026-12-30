'use strict'
const assert=require('node:assert/strict')
const {diagnostic,preference,liveConfig}=require('../main/ego-diagnostics')
const {createMockBroker}=require('./ego-mock-broker.cjs')
const base={platform:'win32',home:'C:\\mock-user',stat:f=>({isFile:()=>f.endsWith('ego-browser-mcp.exe')})}
const settingsA=preference({},true),settingsB={}
assert.equal(diagnostic({...base,settings:settingsA}).requested,true)
assert.equal(diagnostic({...base,settings:settingsB}).requested,false)
assert.equal(diagnostic(base).installed,true)
assert.equal(diagnostic(base).enabled,false)
assert.equal(diagnostic({...base,stat:()=>{throw Error('not installed')}}).state,'not-detected')
assert.equal(diagnostic({...base,platform:'linux'}).state,'unsupported-platform')
assert.equal(diagnostic({...base,settings:{egoBrowserRequested:'true'}}).requested,false)
assert.equal(preference(settingsA,false).egoBrowserRequested,false)
assert.equal(settingsA.egoBrowserRequested,true)
assert.throws(()=>preference({},'yes'))
const result=diagnostic({...base,settings:settingsA})
assert(!JSON.stringify(result).includes('mock-user'))
assert.equal(liveConfig({requested:true,command:'arbitrary'}),null)
let active=true
const b=createMockBroker({active:()=>active,readStatus:()=>result})
assert.equal(b.config,null)
assert.equal(b.request('ego_status').enabled,false)
assert.throws(()=>b.request('space_open'),/not allowed/)
assert.throws(()=>b.request('code_run',{code:'nope'}),/not allowed/)
assert.throws(()=>b.request('ego_status',{url:'https://example.test/'}),/not allowed/)
active=false
assert.throws(()=>b.request('ego_status'),/inactive/)
active=true
b.close();b.close()
assert.throws(()=>b.request('ego_status'),/inactive/)
console.log('ego-diagnostics: 17 mock assertions passed; live connection remains disabled')
