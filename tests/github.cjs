const test=require('node:test'),assert=require('node:assert/strict')
const gh=require('../main/github'),{relative,request}=require('../main/github-broker')
test('allow only full HTTPS GitHub repository names or slugs',()=>{
 assert.equal(gh.repo('https://github.com/foo/bar.git/'),'foo/bar')
 assert.equal(gh.source('owner/repo'),'https://github.com/owner/repo.git')
 for(const s of ['../foo','https://github.com.evil/a/b','file:///c:/evil','-c/abc','a/x.git.git','a/con','abc/..','a/.git','a/b?ref=a','a/b/c','https://secret@github.com/foo/bar',undefined,{}])assert.throws(()=>gh.repo(s))
})
test('MCP declines sensitive files and traversal',()=>{
 for(const s of ['.git/config','../env','studio/.env.local','C:/temp','.npmrc','test/server.pem','id_rsa','auth.json','a\\..\\b'])assert.throws(()=>relative(s))
 assert.equal(relative('проект/сцена.js'),'проект/сцена.js')
})
test('revoked task and absent proxy fail before touching git',async()=>{
 await assert.rejects(request({active:()=>false},'github_status',{}),/остановлена/)
 await assert.rejects(gh.git('.',['status'],{}),/прокси/)
})
test('chat detection only on an explicit repository intent',async()=>{
 const {target}=await import('../renderer/github.mjs')
 assert.equal(target('Скачай Нейроофис и подготовь окружение'),gh.office)
 assert.equal(target('зайди в https://github.com/owner/repo и запусти'),'https://github.com/owner/repo')
 assert.equal(target('Посмотри этот код'),'')
 assert.equal(target('Опиши Нейроофис'),'')
})
test('MCP injected per turn with Windows paths, no credentials required',()=>{
 const {serverArgs}=require('../main/agents')
 const script='C:\\Program Files\\Чатик\\github-mcp.cjs'
 const args=serverArgs({},{command:'node',args:[script,'pipe','read']})
 assert(args.includes('mcp_servers.chatik_github.args='+JSON.stringify([script,'pipe','read'])))
 assert(!serverArgs({}).join(' ').includes('chatik_github'))
})
test('publish limited to an approved new branch, rejection prevents push',async()=>{
 const actual=require('../main/github'),original=actual.git,verify=actual.verify
 const file=require.resolve('../main/github-broker')
 const head='a'.repeat(40),base='b'.repeat(40)
 const pushes=[]
 let changed='studio/episode.js'
 actual.verify=async()=>{}
 actual.git=async(root,args)=>{
  const [op,key]=args
  if(op==='symbolic-ref')return 'refs/remotes/origin/main'
  if(op==='rev-parse')return key==='--verify'?head:base
  if(op==='log')return key==='--format='?changed:'aaaaaa episode'
  if(op==='diff')return 'A '+changed
  if(op==='push')pushes.push(args)
  return ''
 }
 delete require.cache[file]
 try{
  const {request}=require(file)
  const opt={root:'fixture',id:'user/demo',signal:new AbortController().signal,active:()=>true,writable:false,confirm:async()=>false}
  await assert.rejects(request(opt,'github_publish',{}),/недоступна/)
  opt.writable=true
  await assert.rejects(request(opt,'github_publish',{}),/отменена/)
  changed='studio/.env'
  opt.confirm=async()=>true
  await assert.rejects(request(opt,'github_publish',{}),/путь/)
  assert.equal(pushes.length,0)
  changed='studio/episode.js'
  await request(opt,'github_publish',{})
  assert.equal(pushes.length,1)
  assert.equal(pushes[0].at(-1),head+':refs/heads/chatik/review-aaaaaaaaaa')
  assert(pushes[0].includes('--force-with-lease=refs/heads/chatik/review-aaaaaaaaaa:'))
 }finally{actual.git=original;actual.verify=verify;delete require.cache[file]}
})
