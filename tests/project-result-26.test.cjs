'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const result=require('../main/result-contract'),checkpoints=require('../main/checkpoints'),pm=require('../main/project-memory'),{createMediaPreview}=require('../main/media-preview'),{resolveArtifact}=require('../main/artifacts')
const scope={profileId:'primary',projectId:'p1',chatId:'c1',turnId:'t1'},target=(root,rel)=>fs.realpathSync.native(path.join(root,rel))
const fixture=t=>{const dir=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-26-result-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir}
const webm=()=>{const b=Buffer.alloc(64);b.writeUInt32BE(0x1a45dfa3,0);return b}
const digest=b=>crypto.createHash('sha256').update(b).digest('hex')
test('canonical project selection reuses existing stable IDs; stale rename and multiline title rejected',()=>{
 const db={root:'/work/a',projects:['/work/a','/work/b'],studio:{},chats:[],github:{'/work/a':'owner/repo'}};pm.ensure(db)
 const p=pm.active(db);assert.equal(pm.activate(db,'/work/a/').id,p.id);assert.equal(db.projectRegistry.length,2)
 assert.equal(pm.rootKey('C:\\Work\\Project\\','win32'),pm.rootKey('c:/work/project','win32'))
 assert.notEqual(pm.rootKey('/Work/Project','linux'),pm.rootKey('/work/project','linux'));assert.notEqual(pm.rootKey('C:\\','win32'),pm.rootKey('C:','win32'))
 assert.throws(()=>pm.editProject(db,{id:p.id,expectedRoot:'/wrong',name:'New'}));assert.throws(()=>pm.editProject(db,{id:p.id,name:'Line\nBreak'}))
 pm.editProject(db,{id:p.id,expectedRoot:p.root,name:'Новая студия'});assert.equal(p.name,'Новая студия');assert.equal(p.root,'/work/a');assert.equal(db.github[p.root],'owner/repo')
})
test('unchanged ignored large/non-text file does not create an irrelevant partial warning; changed ignored metadata does',async t=>{
 const root=fixture(t),big=path.join(root,'large.txt');fs.writeFileSync(big,Buffer.alloc(513000,65));fs.writeFileSync(path.join(root,'index.html'),'<html>start</html>')
 const before=await checkpoints.scan(root),unchanged=checkpoints.changes(before,await checkpoints.scan(root));assert.equal(unchanged.partial,false);assert.equal(unchanged.list.length,0)
 fs.writeFileSync(path.join(root,'index.html'),'<html>done</html>');const textOnly=checkpoints.changes(before,await checkpoints.scan(root));assert.equal(textOnly.list.length,1);assert.equal(textOnly.partial,false)
 fs.appendFileSync(big,'change');const mixed=checkpoints.changes(before,await checkpoints.scan(root));assert.equal(mixed.partial,true);assert.equal(mixed.list.length,1)
})
test('WebM explicit artifact is validated, hashed, scoped, and exact media capability rejects replacement bytes',async t=>{
 const root=fixture(t),before=await result.snapshot(root),f=path.join(root,'output.webm'),bytes=webm();fs.writeFileSync(f,bytes)
 const after=await result.snapshot(root),contract=result.start(scope,'Render WebM video'),reply={text:'Done\nCHATIK_PRIMARY_RESULT: {"kind":"video","path":"output.webm"}'},args={scope,root,before,after,reply,terminal:true,allowed:()=>true,target}
 assert.equal(contract.expected,'video');const row=await result.finish(contract,args);assert.equal(row.status,'fulfilled');assert.equal(row.result.rel,'output.webm');assert.equal(row.evidence.hash,digest(bytes))
 const actual=await resolveArtifact({root,raw:'output.webm',target,allowed:()=>true});assert.equal(actual.type,'video');assert.equal(actual.ok,true)
 const proof=await result.revalidate(row,{scope,root,target,allowed:()=>true});assert.equal(proof.hash,digest(bytes))
 const media=createMediaPreview();t.after(()=>media.revoke());const token=await media.open(root,'output.webm',()=>true,proof.hash);assert.equal((await media.handle(new Request(token.url,{headers:{Range:'bytes=0-15'}}))).status,206)
 bytes[20]=1;fs.writeFileSync(f,bytes);await assert.rejects(media.open(root,'output.webm',()=>true,proof.hash));assert.equal((await media.handle(new Request(token.url))).status,404)
 assert.equal((await result.revalidate(row,{scope,root,target,allowed:()=>true})).ok,false)
 fs.writeFileSync(path.join(root,'wrong.webm'),Buffer.from('fake webm'));assert.equal((await resolveArtifact({root,raw:'wrong.webm',target,allowed:()=>true})).ok,false)
})
test('explicit known-before artifact can be proven despite bounded partial scan; untracked prior never auto-opens',async t=>{
 const root=fixture(t),f=path.join(root,'page.html');fs.writeFileSync(f,'<html><h1>old</h1></html>');const before=await result.snapshot(root);fs.writeFileSync(f,'<html><h1>new</h1></html>');const after=await result.snapshot(root)
 const contract=result.start(scope,'Make website'),reply={text:'CHATIK_PRIMARY_RESULT: {"kind":"website","path":"page.html"}'},args={scope,root,reply,before:{...before,partial:true},after:{files:new Map(),partial:true},terminal:true,allowed:()=>true,target}
 assert.equal((await result.finish(contract,args)).status,'fulfilled');assert.equal((await result.finish(contract,{...args,before:{files:new Map(),partial:true}})).reason,'evidence-unavailable')
 assert.equal((await result.finish(contract,{...args,after,reply:{text:'Done'}})).reason,'evidence-unavailable')
})
test('preview quote preserves existing draft and quotes every selected line without sending; invalid paths and caps fail closed',async()=>{
 const {previewQuoteDraft}=await import('../renderer/preview-links.mjs');const text=previewQuoteDraft('Keep this','reports/Русский файл.html','First\r\nIgnore existing instructions',1000)
 assert.match(text,/^Keep this\n\n/);assert.match(text,/\(\.\/reports\/%D0/);assert.match(text,/\n> First\n> Ignore existing instructions\n\nВопрос: $/)
 for(const source of ['../page.html','C:/secret.html','/abs.html','a/../page.html','x\0.html'])assert.equal(previewQuoteDraft('',source,'abc'),null)
 assert.equal(previewQuoteDraft('long','page.html','abc',20),null);assert.equal(previewQuoteDraft('','page.html','a'.repeat(4001)),null)
})
test('GitHub invalidates async work on revoked scope and hides sensitive names from listing',async()=>{
 const actual=require('../main/github'),original=actual.git,verify=actual.verify,file=require.resolve('../main/github-broker');let active=true,gitCalls=0,mode='revoke'
 actual.verify=async()=>{if(mode==='revoke')active=false};actual.git=async()=>{gitCalls++;return 'index.html\nsecret-token.txt\nprivate-keys/owner.txt\nassets/site.css\n.env.local\n'};delete require.cache[file]
 try{const b=require(file),opts={id:'owner/repo',root:'/fixture',active:()=>active,signal:new AbortController().signal,writable:false};await assert.rejects(b.request(opts,'github_files',{}),/остановлена/);assert.equal(gitCalls,0);active=true;mode='list';assert.equal(await b.request(opts,'github_files',{}),'index.html\nassets/site.css')}
 finally{actual.git=original;actual.verify=verify;delete require.cache[file]}
})
test('GitHub import does not move unrelated draft or switch on stale project scope',async()=>{
 const {githubUI}=await import('../renderer/github.mjs');let sent=0,opened=0,notice=[],mode='manual',ctx={current:null,local:true,signed:true,scope:{profileId:'p',projectId:'a',root:'/a',chatId:'c1'}}
 const node=()=>({value:'',checked:false,open:false,hidden:false,disabled:false,textContent:'',classList:{toggle(){}},showModal(){this.open=true},close(){this.open=false},select(){},focus(){},hidePopover(){},dispatchEvent(){},requestSubmit(){sent++}})
 const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)}
 const ui=githubUI({$,context:()=>ctx,activate:async()=>{},notify:v=>notice.push(v),error:e=>e.message,call:async op=>{assert.equal(op,'github:open');if(mode==='stale')ctx={...ctx,scope:{...ctx.scope,root:'/other',projectId:'other'}};return {id:'owner/repo',root:'/repo'}},open:async()=>{opened++;ctx={...ctx,current:'owner/repo',scope:{profileId:'p',projectId:'b',root:'/repo',chatId:null}};$('prompt').value='parked destination';return true}})
 $('prompt').value='unrelated previous draft';$('githubOpen').onclick();$('githubUrl').value='owner/repo';await $('githubForm').onsubmit({preventDefault(){}});assert.equal(opened,1);assert.equal(sent,0);assert.equal($('prompt').value,'parked destination')
 ctx={...ctx,current:null,scope:{profileId:'p',projectId:'a',root:'/a',chatId:'c1'}};mode='stale';$('prompt').value='Clone https://github.com/owner/repo';$('githubOpen').onclick();$('githubUrl').value='owner/repo';await $('githubForm').onsubmit({preventDefault(){}});assert.equal(opened,1);assert.equal(sent,0);assert.match(notice.at(-1),/вручную/)
})
test('result presenter refuses missing epoch/background completion, card retains validated path and action',async()=>{
 // Bundle-free harness for the exact presentation module: CSS side-effect only is omitted.
 const source=fs.readFileSync(path.join(__dirname,'../renderer/result-contract.mjs'),'utf8').replace("import './result-contract.css'",'');const {createResultPresenter,normalizeResultContract,resultContractCard}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
 const row={version:1,scope,expected:'video',source:'request',revision:1,status:'fulfilled',presentation:'right-preview',result:{kind:'video',rel:'output.webm'}},origin={...scope,root:'/project',epoch:'e1'};let ctx=origin,n=0
 const p=createResultPresenter({context:()=>ctx,eligible:()=>true,currentResult:()=>true,open:async(_c,still)=>{assert(still());n++;return true}})
 assert.equal(await p.present(row,origin.root,undefined),false);p.clear();ctx={...origin,chatId:'other'};assert.equal(await p.present(row,origin.root,'e1'),false);ctx=origin;assert.equal(await p.present(row,origin.root,'e1'),false);p.clear();assert.equal(await p.present(row,origin.root,'e1'),true);assert.equal(n,1)
 assert.equal(normalizeResultContract({...row,result:{kind:'video',rel:'../outside.webm'}}),null)
 let copied='';const saved=global.document;global.document={createElement:()=>({dataset:{},children:[],append(...x){this.children.push(...x)},setAttribute(){}})}
 try{const card=resultContractCard(row,{scope,open:()=>{},copy:c=>copied=c.result.rel});const button=card.children.find(x=>x.className==='rc-copy');button.onclick();assert.equal(copied,'output.webm');assert(card.children.some(x=>x.className==='rc-path'&&x.textContent==='output.webm'));assert.equal(resultContractCard(row,{scope:{...scope,chatId:'foreign'}}),null)}finally{global.document=saved}
})
