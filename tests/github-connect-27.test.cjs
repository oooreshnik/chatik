'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),{execFileSync}=require('node:child_process')
const gh=require('../main/github')
const env={...process.env,HTTPS_PROXY:'http://127.0.0.1:1',CHATIK_PROFILE_ISOLATED:'1'}
const fixture=t=>{const dir=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-github27-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir}
test('real process timeout and cancel settle without waiting for helper pipes',async()=>{
 const options={cwd:process.cwd(),env:process.env,timeout:80}
 const start=Date.now();await assert.rejects(gh.boundedExec(process.execPath,['-e','setInterval(()=>{},1000)'],options),e=>e.code==='ETIMEDOUT'&&e.uncertain===true);assert(Date.now()-start<1800)
 const controller=new AbortController(),start2=Date.now(),timer=setTimeout(()=>controller.abort(),80)
 try{await assert.rejects(gh.boundedExec(process.execPath,['-e','setInterval(()=>{},1000)'],{...options,timeout:5000,signal:controller.signal}),e=>e.code==='ABORT_ERR')}finally{clearTimeout(timer)}assert(Date.now()-start2<1800)
 // The immediate child quits while its short-lived synthetic helper owns stdout.
 const script='const {spawn}=require("node:child_process");spawn(process.execPath,["-e","setTimeout(()=>{},1600)"],{stdio:["ignore",1,2]}).unref()'
 const start3=Date.now();await assert.rejects(gh.boundedExec(process.execPath,['-e',script],{...options,timeout:250}),/ETIMEDOUT/);assert(Date.now()-start3<1300)
})
test('actual Git goes through only assigned loopback CONNECT proxy, 407 fails clearly',async t=>{
 let requests=0
 const server=http.createServer();server.on('connect',(_req,socket)=>{requests++;socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')})
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
 t.after(()=>server.close())
 const endpoint='http://127.0.0.1:'+server.address().port
 await assert.rejects(gh.git(process.cwd(),['ls-remote','--symref',gh.source('owner/fixture'),'HEAD'],{...env,HTTPS_PROXY:endpoint,NO_PROXY:'*',no_proxy:'*',https_proxy:'http://127.0.0.1:9',http_proxy:'http://127.0.0.1:9',all_proxy:'http://127.0.0.1:9'},undefined,{timeout:3000}),/407|прокси/i)
 assert(requests>0)
})
test('profile-specific Git credential policy and sanitized diagnostics',async()=>{
 const seen=[]
 const runner=async(_bin,args,options)=>{seen.push({args,options});options.onStderr('Receiving objects: 15% FAKE_SECRET_SHOULD_NOT_APPEAR');throw Object.assign(Error('raw forbidden'),{stderr:'fatal: could not read Username for https://FAKE_SECRET_SHOULD_NOT_APPEAR@github.com: terminal prompts disabled'})}
 const progress=[]
 for(const isolated of [false,true]){
  await assert.rejects(gh.git('.',['clone'],{...env,CHATIK_PROFILE_ISOLATED:isolated?'1':'0',GITHUB_TOKEN:'NEVER_IN_CHILD',GH_TOKEN:'NEVER_IN_CHILD',NO_PROXY:'*',no_proxy:'*',https_proxy:'http://127.0.0.1:9'},undefined,{timeout:100,runner,progress:v=>progress.push(v)}),e=>!e.message.includes('FAKE_SECRET')&&(isolated?/дополнительном профиле/.test(e.message):/Credential Manager/.test(e.message)))
 }
 assert(seen[0].args.includes('credential.helper=manager'));assert(!seen[1].args.includes('credential.helper=manager'))
 for(const {args,options} of seen){assert(args.includes('credential.helper='));assert(args.includes('protocol.https.allow=always'));assert(args.includes('http.followRedirects=false'));assert(!args.includes('http.sslVerify=false'));assert.equal(options.env.GIT_CONFIG_VALUE_0,env.HTTPS_PROXY);assert.equal(options.env.GIT_CONFIG_VALUE_1,'true');assert.equal(options.env.NO_PROXY,'localhost,127.0.0.1,::1');assert.equal(options.env.no_proxy,undefined);assert.equal(options.env.https_proxy,undefined);assert.equal(options.env.HTTP_PROXY,env.HTTPS_PROXY);assert.equal(options.env.ALL_PROXY,env.HTTPS_PROXY);assert.equal(options.env.GITHUB_TOKEN,undefined);assert.equal(options.env.GH_TOKEN,undefined);assert.equal(options.env.GIT_TERMINAL_PROMPT,'0')}
 assert(progress.every(v=>v.includes('15%')&&!v.includes('FAKE_SECRET')))
 for(const [stderr,re] of [['CONNECT tunnel failed, response 407',/407/],['SSL certificate problem: ignored FAKE_SECRET',/TLS/],['Failed to connect to github.com',/назначенный прокси/]])await assert.rejects(gh.git('.',['status'],env,undefined,{runner:async()=>{throw Object.assign(Error('raw'),{stderr})}}),e=>re.test(e.message)&&!e.message.includes('FAKE_SECRET'))
})
test('checkout preflight separates access, no destination/stage on denial; success registers only verified local fixture',async t=>{
 const docs=fixture(t),repo='owner/fixture',base=path.join(docs,'Chatik GitHub','owner'),root=path.join(base,'fixture'),steps=[],calls=[]
 const runner=async(cwd,args,e,signal,options)=>{calls.push(args[0]);assert.equal(options.timeout,args[0]==='ls-remote'?25000:180000);if(args[0]==='ls-remote')throw Error('fixture access denied');throw Error('unexpected clone')}
 await assert.rejects(gh.checkout(docs,repo,env,undefined,s=>steps.push(s),runner),/denied/);assert.deepEqual(calls,['ls-remote']);assert.equal(fs.existsSync(root),false);assert.deepEqual(fs.readdirSync(base),[]);assert.match(steps[0],/до 25 с/)
 let cloneCount=0
 const gitBin=process.platform==='win32'?path.join(process.env.ProgramFiles,'Git','cmd','git.exe'):'git'
 const localEnv={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_ALLOW_PROTOCOL:''}
 const success=async(cwd,args,_e,_signal,options)=>{if(args[0]==='ls-remote')return '';assert.equal(args[0],'clone');cloneCount++;const stage=args.at(-1);execFileSync(gitBin,['init','-b','main'],{cwd:stage,env:localEnv,stdio:'ignore'});execFileSync(gitBin,['remote','add','origin',gh.source(repo)],{cwd:stage,env:localEnv,stdio:'ignore'});options.progress('Скачиваю репозиторий · 50%');return ''}
 const result=await gh.checkout(docs,repo,env,undefined,s=>steps.push(s),success);assert.equal(result.root,fs.realpathSync.native(root));assert.equal(result.id,repo);assert.equal(cloneCount,1)
 await gh.checkout(docs,repo,env,undefined,s=>steps.push(s),()=>{throw Error('existing verified copy should not connect')});assert.equal(cloneCount,1);assert.match(steps.at(-1),/без скачивания/)
})
test('cancellation before clone does not create staging or destination',async t=>{
 const docs=fixture(t),abort=new AbortController(),calls=[]
 await assert.rejects(gh.checkout(docs,'owner/fixture',env,abort.signal,()=>{},async(_cwd,args)=>{calls.push(args[0]);abort.abort()}),/остановлено/i)
 assert.deepEqual(calls,['ls-remote']);assert.deepEqual(fs.readdirSync(path.join(docs,'Chatik GitHub','owner')),[])
})

test('exited POSIX process leader cannot leave its detached helper writing staging after timeout',{skip:process.platform==='win32'},async t=>{
 const root=fixture(t),marker=path.join(root,'helper-write')
 const helper='setTimeout(()=>require("node:fs").writeFileSync('+JSON.stringify(marker)+',"fixture"),1200)'
 const script='require("node:child_process").spawn(process.execPath,["-e",'+JSON.stringify(helper)+'],{stdio:["ignore",1,2]}).unref()'
 await assert.rejects(gh.boundedExec(process.execPath,['-e',script],{cwd:root,env:process.env,timeout:300}),e=>e.code==='ETIMEDOUT'&&e.uncertain===true)
 await new Promise(r=>setTimeout(r,1400));assert(!fs.existsSync(marker))
})
test('interrupted in-place Studio preparation leaves no-secret marker and denies retry, while confirmed completion releases its own marker',async t=>{
 const root=fixture(t),dot=path.join(root,'.git'),marker=path.join(dot,'chatik-studio-preparation-pending');fs.mkdirSync(dot);fs.writeFileSync(path.join(dot,'config'),'[core]\n repositoryformatversion = 0\n')
 let finish,ran=0
 const running=gh.studioMutation(root,async()=>{ran++;await new Promise(r=>finish=r);return 'complete'})
 assert(fs.existsSync(marker));await assert.rejects(gh.studioMutation(root,async()=>ran++),/не подтверждено/);assert.equal(ran,1);finish();assert.equal(await running,'complete');assert(!fs.existsSync(marker))
 await assert.rejects(gh.studioMutation(root,async()=>{throw Error('known child failure')}),/known child failure/);assert(!fs.existsSync(marker))
 await assert.rejects(gh.studioMutation(root,async()=>{throw Object.assign(Error('unknown process outcome'),{uncertain:true})}),e=>e.uncertain===true&&/Обычный чат/.test(e.message));assert(fs.existsSync(marker));await assert.rejects(gh.studioMutation(root,async()=>ran++),/не подтверждено/);assert.equal(ran,1)
})

test('specific GitHub URL proxy/TLS settings are overridden in environment without proxy secret argv',async t=>{
 const root=fixture(t),gitBin=process.platform==='win32'?path.join(process.env.ProgramFiles,'Git','cmd','git.exe'):'git',remote=gh.source('owner/fixture')
 const isolatedEnv={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_ALLOW_PROTOCOL:''}
 execFileSync(gitBin,['init','-b','main'],{cwd:root,env:isolatedEnv,stdio:'ignore'});execFileSync(gitBin,['config','--local','http.'+remote+'.proxy',''],{cwd:root,env:isolatedEnv,stdio:'ignore'});execFileSync(gitBin,['config','--local','http.'+remote+'.sslVerify','false'],{cwd:root,env:isolatedEnv,stdio:'ignore'})
 const runner=async(bin,args,options)=>{assert(!args.includes(env.HTTPS_PROXY));assert.equal(options.env.GIT_CONFIG_KEY_2,'http.'+remote+'.proxy');assert.equal(options.env.GIT_CONFIG_VALUE_2,env.HTTPS_PROXY);assert.equal(options.env.GIT_CONFIG_VALUE_3,'true');assert.equal(options.env.GIT_CONFIG_VALUE_4,'false');const out=execFileSync(bin,[...args.slice(0,args.indexOf('ls-remote')),'config','--get-urlmatch','http.proxy',remote],{cwd:options.cwd,env:options.env,encoding:'utf8'});assert.equal(out.trim(),env.HTTPS_PROXY);const tls=execFileSync(bin,[...args.slice(0,args.indexOf('ls-remote')),'config','--get-urlmatch','http.sslVerify',remote],{cwd:options.cwd,env:options.env,encoding:'utf8'});assert.equal(tls.trim(),'true');return {stdout:''}}
 await gh.git(root,['ls-remote','--symref',remote,'HEAD'],env,undefined,{timeout:100,runner})
})
