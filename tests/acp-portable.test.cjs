'use strict'
const {test}=require('node:test'),a=require('assert/strict'),{EventEmitter}=require('events'),{PassThrough}=require('stream'),{initializeACP,discoverAgy}=require('../main/acp-discovery'),{eventEnvelope,applyEvent}=require('../main/portable-events')
function fake(reply){let killed=0;const child=new EventEmitter();child.stdin=new PassThrough();child.stdout=new PassThrough();child.kill=()=>{killed++};child.stdin.once('data',data=>{const x=JSON.parse(data.toString());a.equal(x.method,'initialize');a.equal(x.params.clientCapabilities.fs.writeTextFile,false);a.equal(x.params.clientCapabilities.terminal,false);setImmediate(()=>child.stdout.write(JSON.stringify(reply)+'\n'))});return {child,killed:()=>killed}}
test('ACP v1 discovery handshake only, capabilities normalized, no authenticated claim',async()=>{
 const p=fake({jsonrpc:'2.0',id:1,result:{protocolVersion:1,agentInfo:{name:'Synthetic ACP',version:'1'},agentCapabilities:{loadSession:true,promptCapabilities:{image:true},mcpCapabilities:{http:false}}}})
 const r=await initializeACP({child:p.child});a.equal(r.capabilities.loadSession,true);a.equal(r.capabilities.promptImage,true);a.equal(r.authenticated,false);a.equal(r.execution,'not-tested');a.equal(p.killed(),1);a.equal(discoverAgy({paths:[]}).state,'not-installed')
})
test('ACP rejects unsolicited request before discovery completes',async()=>{const p=fake({jsonrpc:'2.0',id:42,method:'fs/write_text_file',params:{}});await a.rejects(initializeACP({child:p.child}),/неразрешённое/);a.equal(p.killed(),1)})
test('portable envelope has only scoped safe metadata and rejects duplicates and stale revision',()=>{
 const scope={profileId:'p1',projectId:'pr1',chatId:'ch1',taskId:'t1',root:'secret'}
 const e=eventEnvelope({eventId:'e1',kind:'task.status',scope,at:1,state:'running',revision:2,prompt:'secret'});a.equal(e.schemaVersion,1);a.ok(!('root'in e.scope));a.ok(!('prompt'in e))
 const m=new Map();a.equal(applyEvent(m,e),true);a.equal(applyEvent(m,e),false);a.equal(applyEvent(m,{...e,revision:1}),false);a.equal(applyEvent(m,{...e,revision:3,state:'completed'}),true)
 a.throws(()=>eventEnvelope({...e,scope:{...scope,chatId:'C:\\private'}}),/Invalid/)
})
