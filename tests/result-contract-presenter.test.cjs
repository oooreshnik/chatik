'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module')
const src=path.resolve(__dirname,'../renderer/result-contract.mjs')
const out=require('esbuild').buildSync({entryPoints:[src],bundle:true,format:'cjs',platform:'node',write:false,loader:{'.css':'empty'},logLevel:'silent'}).outputFiles[0].text
const moduleFixture=new Module(src,module);moduleFixture.filename=src;moduleFixture._compile(out,src)
const {createResultPresenter,normalizeResultContract}=moduleFixture.exports
const scope={profileId:'primary',projectId:'p1',chatId:'c1',turnId:'t1'}
const contract={version:1,scope,expected:'website',source:'request',revision:1,status:'fulfilled',presentation:'right-preview',result:{kind:'website',rel:'gallery.html'}}
test('confirmed scoped result auto-presents once even when preview already open; stale epoch and foreign chat never open',async()=>{
 let context={...scope,root:'C:/project',epoch:'epoch-1'},eligible=true,latest=true,opened=[]
 const p=createResultPresenter({context:()=>({...context}),eligible:()=>eligible,currentResult:()=>latest,open:async(c,still)=>{assert(still());opened.push(c.result.rel);return true}})
 assert.equal(await p.present(contract,context.root,'epoch-1'),true)
 assert.equal(await p.present(contract,context.root,'epoch-1'),false)
 assert.deepEqual(opened,['gallery.html'])
 p.clear();context.chatId='foreign';assert.equal(await p.present(contract,context.root,'epoch-1'),false)
 p.clear();context.chatId='c1';context.epoch='epoch-2';assert.equal(await p.present(contract,context.root,'epoch-1'),false)
 p.clear();context.epoch='epoch-2';assert.equal(await p.present({...contract,expected:'undetermined',presentation:'manual'},context.root,'epoch-2'),false)
 p.clear();eligible=false;assert.equal(await p.present(contract,context.root,'epoch-2'),false)
 p.clear();eligible=true;latest=false;assert.equal(await p.present(contract,context.root,'epoch-2'),false)
 assert.equal(opened.length,1)
})
test('scope revalidation after async opening and invalid result metadata fails closed',async()=>{
 let context={...scope,root:'C:/project',epoch:'e'},attempt=0
 const p=createResultPresenter({context:()=>({...context}),eligible:()=>true,currentResult:()=>true,open:async(c,still)=>{attempt++;assert(still());context={...context,root:'C:/other'};assert.equal(still(),false);return false}})
 assert.equal(await p.present(contract,'C:/project','e'),false);assert.equal(attempt,1)
 assert.equal(normalizeResultContract({...contract,result:{kind:'website',rel:'https://example.test/a.html'}}),null)
 assert.equal(normalizeResultContract({...contract,result:{kind:'website',rel:'../outside.html'}}),null)
 assert.equal(normalizeResultContract({...contract,result:{kind:'video',rel:'a.mp4'}}),null)
 assert.equal(normalizeResultContract({...contract,status:'expected'}).result,undefined)
})
