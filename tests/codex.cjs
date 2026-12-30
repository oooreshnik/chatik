const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('fs'),os=require('os'),path=require('path')
const {Readable,PassThrough,Writable}=require('stream'),{EventEmitter}=require('events')
const cli=require('../main/codex'),{validCodex,validLogin}=require('../main/dolphin')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'nd-cli-test-'))
const url='https://auth.openai.com/oauth/authorize?state=demo&redirect_uri='+encodeURIComponent('http://127.0.0.1:1455/auth/callback')
const deviceURL='https://auth.openai.com/codex/device'
test('Codex URLs restricted to OpenAI and local callback',()=>{
 assert(validCodex(url))
 assert(validCodex(deviceURL,true))
 assert(!validLogin(url))
 for(const s of [url.replace('auth.openai.com','auth.openai.com.attacker.invalid'),url.replace('127.0.0.1','10.0.0.1'),url.replace('https','http'),url+'&redirect_uri=x',deviceURL])assert(!validCodex(s))
 assert(!validCodex(deviceURL+'?x',true))
})
test('unverified download discarded',async()=>{
 const signal=new AbortController().signal
 await assert.rejects(cli.install(temp,signal,()=>{},async()=>({ok:true,body:Readable.from([Buffer.from('bad')])})),/SHA-512/)
 assert.deepEqual(fs.readdirSync(temp),[])
})
test('Codex configuration is local and proxy is retained',()=>{
 const env=cli.environment(temp,{CODEX_HOME:'external',OPENAI_API_KEY:'fake',HTTPS_PROXY:'http://localhost:9999',BROWSER:'browser'})
 assert.equal(env.CODEX_HOME,path.join(temp,'codex-home'))
 assert(!env.BROWSER&&!env.OPENAI_API_KEY)
 assert.equal(env.HTTPS_PROXY,'http://localhost:9999')
})
for(const device of [false,true])test('OAuth notification matching, device='+device,async()=>{
 let opened,code
 const child=new EventEmitter()
 child.stdout=new PassThrough();child.stderr=new PassThrough()
 const respond=m=>child.stdout.write(JSON.stringify(m)+'\n')
 child.stdin=new Writable({write(data,_,cb){
  const m=JSON.parse(data)
  if(m.id===1)setImmediate(()=>respond({id:1,result:{}}))
  if(m.id===2)setImmediate(()=>respond({id:2,result:{type:m.params.type,loginId:'fixture',authUrl:url,userCode:'TEST-ONLY',verificationUrl:deviceURL}}))
  cb()
 }})
 child.kill=()=>child.stdout.end()
 await cli.login({bin:'test',cwd:temp,device,signal:new AbortController().signal,launch:()=>child,progress:v=>code=v,open:async v=>{
  opened=v
  respond({method:'account/login/completed',params:{loginId:'other',success:false}})
  respond({method:'account/login/completed',params:{loginId:'fixture',success:true}})
 }})
 assert.equal(code,device?'TEST-ONLY':'')
 assert.equal(opened,device?deviceURL:url)
})
test('optional real login handoff with cancellation before opening browser',{skip:!process.env.ND_CLI_FIXTURE},async()=>{
 const base=process.env.ND_CLI_FIXTURE
 const ctrl=new AbortController()
 let matched=false
 const env=cli.environment(temp,process.env)
 await assert.rejects(cli.login({bin:cli.binary(base),cwd:temp,env,signal:ctrl.signal,progress(){},open:async address=>{
  matched=validCodex(address);ctrl.abort()
 }}),/отменён/)
 assert(matched)
})
test.after(()=>{if(path.dirname(temp)===os.tmpdir()&&path.basename(temp).startsWith('nd-cli-test-'))fs.rmSync(temp,{recursive:true,force:true,maxRetries:5})})
test('Codex usage windows keep reset time and drop nonnumeric usage',()=>{
 const rows=cli.windowsOf({primary:{windowDurationMins:300,resetsAt:123,usedPercent:22.3},secondary:{usedPercent:-1}})
 assert.deepEqual(rows,[{kind:'primary',label:'5 часов',until:123000,percent:22.3}])
 assert.deepEqual(cli.windowsOf(null),[])
})
