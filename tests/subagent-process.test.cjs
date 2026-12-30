'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process'),{createInterface}=require('node:readline'),net=require('node:net')
const {createSubagentHarness,updateRecord,records}=require('../main/subagent-harness'),agents=require('../main/agents'),{createSubagentBroker,TOKEN_ENV}=require('../main/subagent-broker')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function until(fn){for(let i=0;i<100;i++){const v=fn();if(v)return v;await wait(30)}throw Error('fixture timeout')}
function temp(t){const base=fs.realpathSync.native(os.tmpdir()),root=fs.mkdtempSync(path.join(base,'chatik-child-test-'));t.after(()=>{if(path.dirname(root)===base&&path.basename(root).startsWith('chatik-child-test-'))fs.rmSync(root,{recursive:true,force:true})});return root}
const cleanEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(?:SystemRoot|WINDIR|PATH|TEMP|TMP|COMSPEC|PATHEXT)$/i.test(k)))
test('actual two child processes through real Codex JSONL adapter; read-only, scoped independent stop and verified result',async t=>{
 const root=temp(t),db={chats:[{id:'chat',projectId:'project'}]},chat=db.chats[0],scope={db,chat,profileId:'profile',projectId:'project',chatId:'chat',root,accountStamp:'fixture',parentTurnId:'parent',model:'gpt-test',effort:'low'},processes=[]
 t.after(()=>{for(const child of processes)if(child.exitCode===null)child.kill()})
 const harness=createSubagentHarness({resolveScope:()=>scope,alive:s=>s.db===db,confirm:async()=>true,persist:(s,r)=>updateRecord(s.chat,r),emit(){},
 launch:async(_s,row,ctl)=>{
  const role=row.role==='research'?'a':'b'
  const task=agents.codex({cwd:root,env:{...cleanEnv(),CODEX_HOME:root},prompt:row.prompt,emit:ctl.emit,bin:'fixture',writable:false,launch:(_bin,args,opts)=>{assert(args.includes('features.multi_agent=false'));assert(args.includes('features.multi_agent_v2=false'));const child=spawn(process.execPath,[path.join(__dirname,'subagent-provider-fixture.cjs'),role],{cwd:opts.cwd,env:opts.env,windowsHide:true,stdio:['pipe','pipe','pipe']});processes.push(child);return child}})
  return {task}
 }})
 const input={chatId:'chat',projectId:'project',parentTurnId:'parent',role:'research',prompt:'Read fixture'}
 const a=await harness.start(input,{source:'parent'}),b=await harness.start({...input,role:'review'},{source:'parent'})
 await until(()=>records(chat).length===2&&records(chat).every(r=>r.status==='running'&&r.result))
 assert.equal(processes.length,2);assert.notEqual(processes[0].pid,processes[1].pid)
 harness.stop(scope,b.child.id)
 await until(()=>harness.count()===0)
 const rows=records(chat),ra=rows.find(x=>x.id===a.child.id),rb=rows.find(x=>x.id===b.child.id)
 assert.equal(ra.status,'completed');assert.equal(ra.terminalVerified,true);assert.equal(ra.result,'Synthetic a result')
 assert.equal(rb.status,'cancelled');assert(rb.stopRequested);assert(!JSON.stringify(rows).includes('fixture-secret-output'));assert(!JSON.stringify(rows).includes('fixture-private-command'))
 assert.equal(harness.parentResult(scope,a.child.id).result,'Synthetic a result')
 await until(()=>processes.every(c=>c.exitCode!==null))
})
test('actual local MCP stdio/pipe bridge, token not argv, exact request and denied wrong token',async t=>{
 const root=temp(t),env=cleanEnv(),calls=[]
 const broker=await createSubagentBroker({node:process.execPath,script:path.join(__dirname,'../main/subagent-mcp.cjs'),env,allowed:()=>true,request:async(name,args,active)=>{assert(active());calls.push({name,args});return name==='request_subagent'?{id:'fixture-child',status:'queued'}:{id:args.id,status:'completed',terminalVerified:true,result:'fixture'}}})
 t.after(()=>broker.close())
 assert(env[TOKEN_ENV]);assert(!JSON.stringify(broker.config).includes(env[TOKEN_ENV]));assert.deepEqual(broker.config.env_vars,[TOKEN_ENV])
 const child=spawn(broker.config.command,broker.config.args,{cwd:root,env,windowsHide:true,stdio:['pipe','pipe','pipe']});t.after(()=>{child.stdin.end();if(child.exitCode===null)child.kill()})
 const answers=new Map();createInterface({input:child.stdout}).on('line',line=>{try{const m=JSON.parse(line);answers.set(m.id,m)}catch{}})
 const rpc=async(id,method,params={})=>{child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');return until(()=>answers.get(id))}
 assert((await rpc(1,'tools/list')).result.tools.some(x=>x.name==='request_subagent'))
 const a=await rpc(2,'tools/call',{name:'request_subagent',arguments:{role:'research',prompt:'Fixture only'}});assert.equal(JSON.parse(a.result.content[0].text).id,'fixture-child')
 const b=await rpc(3,'tools/call',{name:'subagent_status',arguments:{id:'fixture-child'}});assert.equal(JSON.parse(b.result.content[0].text).result,'fixture');assert.equal(calls.length,2)
 const denied=await new Promise((resolve,reject)=>{let out='';const s=net.createConnection(broker.config.args[1]);s.on('connect',()=>s.write(JSON.stringify({token:'0'.repeat(64),name:'request_subagent',args:{role:'research',prompt:'bad'}})+'\n'));s.on('data',v=>out+=v);s.on('error',reject);s.on('end',()=>resolve(JSON.parse(out)))})
 assert(denied.error);assert.equal(calls.length,2);broker.close();assert(!env[TOKEN_ENV]);child.stdin.end();await until(()=>child.exitCode!==null)
})
