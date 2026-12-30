'use strict'
// Real local Git fixture only. No network, provider, credentials or user repository.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process')
const gh=require('../main/github')
const tmpBase=fs.realpathSync.native(os.tmpdir()),base=fs.mkdtempSync(path.join(tmpBase,'chatik-worktree-config-')),root=path.join(base,'demo')
const gitBin=process.platform==='win32'?path.join(process.env.ProgramFiles,'Git','cmd','git.exe'):'git'
const localEnv={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_TERMINAL_PROMPT:'0',GIT_ALLOW_PROTOCOL:''}
const invoke=(cwd,args)=>execFileSync(gitBin,['-c','core.hooksPath='+os.devNull,'-c','commit.gpgsign=false',...args],{cwd,env:localEnv,stdio:['ignore','pipe','pipe'],encoding:'utf8'}).trim()
const verify=r=>gh.verify(r,'owner/demo',{...process.env,HTTPS_PROXY:'http://127.0.0.1:1',CHATIK_PROFILE_ISOLATED:'1'},new AbortController().signal)
let n=0
;(async()=>{
 fs.mkdirSync(root)
 invoke(root,['init','-b','main'])
 fs.writeFileSync(path.join(root,'README.md'),'Synthetic local fixture')
 invoke(root,['add','README.md']);invoke(root,['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-m','Initial'])
 invoke(root,['remote','add','origin','https://github.com/owner/demo.git'])
 await verify(root);n++
 invoke(root,['config','extensions.worktreeConfig','true'])
 const linked=[]
 for(let i=1;i<=4;i++){const p=path.join(base,'worktree-'+i);invoke(root,['worktree','add','-b','fixture-'+i,p]);linked.push(p)}
 const dot=path.join(root,'.git'),config=path.join(dot,'config'),mainWorktree=path.join(dot,'config.worktree'),safe=fs.readFileSync(config,'utf8')
 assert.equal(fs.existsSync(mainWorktree),false)
 assert.equal(invoke(root,['worktree','list','--porcelain']).split(/\r?\n/).filter(x=>x.startsWith('worktree ')).length,5)
 await verify(root);n++
 // A config on another linked checkout is not the main root's effective config.
 const linkedGit=fs.readFileSync(path.join(linked[0],'.git'),'utf8').trim().replace(/^gitdir: /,'')
 const otherConfig=path.join(linkedGit,'config.worktree');fs.writeFileSync(otherConfig,'[credential]\n helper = fixture-never-run\n')
 await verify(root);n++
 await assert.rejects(verify(linked[0]));n++
 assert.equal(fs.readFileSync(otherConfig,'utf8'),'[credential]\n helper = fixture-never-run\n')
 for(const v of ['[core]\n ignorecase = false\n','[include]\n path = unsafe\n']){
  fs.writeFileSync(mainWorktree,v);await assert.rejects(verify(root));n++;fs.unlinkSync(mainWorktree)
 }
 for(const name of ['commondir','gitdir']){
  const p=path.join(dot,name);fs.writeFileSync(p,'fixture-never-follow');await assert.rejects(verify(root));n++;fs.unlinkSync(p)
 }
 const malformed=[
  safe.replace(/worktreeConfig\s*=\s*true/i,'worktreeConfig = yes'),
  safe.replace(/worktreeConfig\s*=\s*true/i,'worktreeConfig = 1'),
  safe.replace(/worktreeConfig\s*=\s*true/i,'worktreeConfig = invalid'),
  safe.replace(/worktreeConfig\s*=\s*true/i,'worktreeConfig'),
  safe+'\n[extensions]\n worktreeConfig = true\n',
  safe+'\n[extensions]\n unknownExtension = true\n',
  safe+'\n[include]\n path = fixture-never-follow\n',
  safe+'\n[url "https://example.invalid/"]\n insteadOf = https://github.com/\n',
  safe+'\n[http]\n proxy = http://127.0.0.1:2\n',
  safe+'\n[credential]\n helper = fixture-never-run\n',
  safe+'\n[filter "fixture"]\n smudge = fixture-never-run\n',
  safe+'\n[remote "origin"]\n pushurl = https://example.invalid/\n',
  safe+'\n[core]\n sshCommand = fixture-never-run\n',
  safe.replace('https://github.com/owner/demo.git','https://github.com/owner/other.git')
 ]
 for(const [i,raw] of malformed.entries()){
  assert.notEqual(raw,safe,'fixture mutation '+i);fs.writeFileSync(config,raw)
  await assert.rejects(verify(root),undefined,'malicious config '+i);n++
 }
 fs.writeFileSync(config,safe.replace(/worktreeConfig\s*=\s*true/i,'worktreeConfig = false'));await verify(root);n++
 fs.writeFileSync(config,safe)
 const hard=path.join(base,'config-hardlink');fs.linkSync(config,hard);await assert.rejects(verify(root));n++;fs.unlinkSync(hard)
 const fake=path.join(base,'fake-root'),junction=path.join(fake,'.git');fs.mkdirSync(fake)
 fs.symlinkSync(dot,junction,process.platform==='win32'?'junction':'dir');try{await assert.rejects(verify(fake));n++}finally{fs.unlinkSync(junction)}
 await verify(root);n++
 assert.equal(fs.readFileSync(config,'utf8'),safe)
 console.log('PASS '+n+' real Git checks: main root with 4 worktrees, strict extension booleans, effective config rejection, prior malicious config checks, linked/symlink/hardlink deny; no network.')
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 const resolved=fs.realpathSync.native(base);if(path.dirname(resolved)===tmpBase&&path.basename(resolved).startsWith('chatik-worktree-config-'))fs.rmSync(resolved,{recursive:true,force:true})
})
