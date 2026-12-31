'use strict'
// Explicit Git worktree opt-in. The original checkout is read-only until a user
// confirms a fresh fast-forward-only merge. No stash, file copy, auto commit,
// forced cleanup, network fetch, or conflict resolution is performed here.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {promisify}=require('node:util'),exec=promisify(require('node:child_process').execFile)
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const SHA=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i
const hash=v=>crypto.createHash('sha256').update(v).digest('hex')
const cmp=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p)
const equal=(a,b)=>cmp(a)===cmp(b)
const inside=(base,p)=>{const r=path.relative(cmp(base),cmp(p));return r!==''&&!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep)}
const overlaps=(a,b)=>equal(a,b)||inside(a,b)||inside(b,a)
function dir(p){
 if(typeof p!=='string'||!path.isAbsolute(p)||p.includes('\0'))throw Error('Требуется абсолютная папка.')
 const q=fs.realpathSync.native(p)
 if(!fs.statSync(q).isDirectory())throw Error('Требуется папка.')
 return q
}
const env=()=>({...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k))),GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0',GIT_LFS_SKIP_SMUDGE:'1',GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:''})
const safeOpts=['--no-optional-locks','-c','core.hooksPath='+os.devNull,'-c','core.fsmonitor=false','-c','core.untrackedCache=false','-c','submodule.recurse=false','-c','fetch.recurseSubmodules=false','-c','gc.auto=0','-c','maintenance.auto=false','-c','protocol.allow=never',
 '-c','filter.lfs.process=','-c','filter.lfs.clean=','-c','filter.lfs.smudge=','-c','filter.lfs.required=false']
async function git(root,args,allowFailure=false){
 try{
  const {stdout}=await exec('git',[...safeOpts,'-C',root,...args],{windowsHide:true,timeout:60000,maxBuffer:2*1024*1024,env:env(),encoding:'utf8'})
  return {ok:true,text:stdout}
 }catch(e){
  if(allowFailure&&typeof e.code==='number')return {ok:false,text:''}
  const reason=typeof e.stderr==='string'?e.stderr.trim().split(/\r?\n/)[0].slice(0,350):''
  throw Error('Git: '+args[0]+(reason?' — '+reason:' не выполнено.'))
 }
}
async function repo(input){
 const root=dir(input)
 const top=dir((await git(root,['rev-parse','--show-toplevel'])).text.trim())
 if(!equal(root,top))throw Error('Выберите корневую папку Git-проекта, не вложенную папку.')
 const head=(await git(root,['rev-parse','--verify','HEAD^{commit}'])).text.trim()
 if(!SHA.test(head))throw Error('Не удалось определить сохранённый коммит.')
 const bref=await git(root,['symbolic-ref','--quiet','HEAD'],true)
 const branch=bref.text.trim()
 if(!bref.ok||!branch.startsWith('refs/heads/'))throw Error('Откройте именованную ветку проекта; detached HEAD не поддержан.')
 const common=dir(path.resolve(root,(await git(root,['rev-parse','--git-common-dir'])).text.trim()))
 const partial=await git(root,['config','--get-regexp','^(extensions\\.partialclone|remote\\..*\\.(promisor|partialclonefilter))$'],true)
 if(partial.ok)throw Error('Частичный клон Git требует ручной подготовки: автоматическая загрузка объектов отключена.')
 const config=await git(root,['config','--name-only','--get-regexp','^filter\\..*\\.(process|smudge|clean|required)$'],true)
 const extraFilters=config.text.split(/\r?\n/).some(k=>k&&!/^filter\.lfs\.(?:process|smudge|clean|required)$/i.test(k))
 if(extraFilters)throw Error('Проект содержит пользовательские Git-фильтры. Автоматическое создание рабочей копии недоступно.')
 // Never open a worktree during another unresolved Git operation.
 for(const marker of ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','REBASE_HEAD','rebase-merge','rebase-apply','sequencer']){
  const p=path.resolve(root,(await git(root,['rev-parse','--git-path',marker])).text.trim())
  if(fs.existsSync(p))throw Error('Сначала завершите текущую операцию Git в проекте.')
 }
 const status=(await git(root,['status','--porcelain=v1','-z','--untracked-files=normal','--ignore-submodules=none'])).text
 let tracked=0,untracked=0
 const fields=status.split('\0')
 for(let i=0;i<fields.length;i++){
  const line=fields[i];if(!line)continue
  const mark=line.slice(0,2);if(mark==='??')untracked++;else tracked++
  if(/[RC]/.test(mark))i++
 }
 return {root,head,branch,common,dirty:!!status,tracked,untracked,fingerprint:hash(status)}
}
const stamp=r=>[cmp(r.root),cmp(r.common),r.branch,r.head,r.fingerprint].join('\0')
const publicRepo=r=>({root:r.root,head:r.head,branch:r.branch.replace(/^refs\/heads\//,''),dirty:r.dirty,tracked:r.tracked,untracked:r.untracked})
const scopeValue=s=>{
 if(!s||typeof s.profileId!=='string'||!s.profileId||typeof s.projectId!=='string'||!s.projectId||['profileId','projectId'].some(k=>s[k].length>128||/[\0\r\n]/.test(s[k]))||s.chatId!=null&&(typeof s.chatId!=='string'||s.chatId.length>128||/[\0\r\n]/.test(s.chatId)))throw Error('Не задан контекст профиля и проекта.')
 return {profileId:s.profileId,projectId:s.projectId,chatId:s.chatId||null}
}
const scopeKey=s=>JSON.stringify(scopeValue(s))
const branchName=id=>'chatik-worktree/'+id
function createWorktreeService({home,now=()=>Date.now(),ttl=120000,isBusy=()=>false,isCurrent=()=>true,allowMerge=()=>false}={}){
 const baseHome=dir(home),base=path.join(baseHome,'worktrees'),tokens=new Map(),pending=new Map()
 let generation=0
 const prune=()=>{for(const [k,v] of tokens)if(now()>=v.expires)tokens.delete(k);while(tokens.size>=32)tokens.delete(tokens.keys().next().value)}
 const issue=(type,value)=>{prune();const token=crypto.randomUUID();tokens.set(token,{type,...value,generation,expires:now()+ttl});return token}
 const use=(type,token,scope,confirmed)=>{
  if(confirmed!==true)throw Error('Нужно явное подтверждение пользователя.')
  const p=tokens.get(token)
  if(!p||p.type!==type||now()>=p.expires||p.scope!==scopeKey(scope))throw Error('Подтверждение устарело или контекст изменён.')
  tokens.delete(token);return p
 }
 function still(p,context){
  if(p.generation!==generation||isCurrent(context)!==true)throw Error('Контекст подтверждения изменился. Операция требует новой проверки.')
 }
 function baseDir(create=false){
  if(create)fs.mkdirSync(base,{recursive:true})
  const st=fs.lstatSync(base,{throwIfNoEntry:false})
  if(st&&(!st.isDirectory()||st.isSymbolicLink()||!equal(dir(base),base)))throw Error('Папка изолированных копий подменена.')
  return base
 }
 const verifySource=async root=>{
  const r=await repo(root)
  if(overlaps(r.root,base)||overlaps(r.common,base))throw Error('Нельзя создать изолированную копию внутри исходного проекта или вложенной копии.')
  return r
 }
 async function prepare(root,scope){
  const r=await verifySource(root)
  const token=issue('create',{scope:scopeKey(scope),r})
  return {...publicRepo(r),token,expiresAt:now()+ttl,warning:r.dirty?'Незакоммиченные и новые файлы останутся только в исходной папке. Копия создаётся из указанного HEAD.':'Копия создаётся из указанного HEAD. Игнорируемые файлы, локальные зависимости и секреты не копируются.',lfs:'LFS и подмодули не загружаются автоматически.'}
 }
 async function create({token,scope,confirmed,acceptDirty=false}={}){
  const p=use('create',token,scope,confirmed)
  if(p.r.dirty&&acceptDirty!==true)throw Error('Подтвердите, что незакоммиченные файлы не попадут в рабочую копию.')
  const lock=cmp(p.r.common)
  if(pending.has(lock))throw Error('Дождитесь другой операции Git.')
  pending.set(lock,{operation:'create',sourceRoot:p.r.root,worktreeRoot:null})
  let dest,id,branch,started=false
  try{
   const fresh=await verifySource(p.r.root)
   if(stamp(fresh)!==stamp(p.r))throw Error('HEAD или состояние исходного проекта изменились. Проверьте копию повторно.')
   baseDir(true);id=crypto.randomUUID();branch=branchName(id);dest=path.join(base,'chatik-'+id)
   pending.get(lock).worktreeRoot=dest
   if(!inside(base,dest)||fs.existsSync(dest))throw Error('Не удалось выбрать отдельную папку.')
   const context={operation:'create',sourceRoot:fresh.root,worktreeRoot:dest,scope:scopeValue(scope)}
   still(p,context)
   started=true
   await git(fresh.root,['worktree','add','-b',branch,dest,fresh.head])
   still(p,context)
   if(!equal(dir(dest),dest))throw Error('Рабочая копия подменена.')
   const out=await repo(dest)
   if(!equal(out.common,fresh.common)||out.branch!=='refs/heads/'+branch||out.head!==fresh.head||out.dirty)throw Error('Созданную копию не удалось подтвердить.')
   still(p,context)
   return {id,sourceRoot:fresh.root,sourceBranch:fresh.branch,commonDir:fresh.common,baseHead:fresh.head,root:out.root,branch,createdAt:now(),scope:scopeValue(scope)}
  }catch(e){
   // A partially created worktree may contain user data; never remove it implicitly.
   if(started)e.worktree={id,root:dest,branch,sourceRoot:p.r.root,baseHead:p.r.head,status:'review-required'}
   throw e
  }finally{pending.delete(lock)}
 }
 async function verify(record,scope){
  if(!record||!UUID.test(record.id||'')||record.branch!==branchName(record.id)||!SHA.test(record.baseHead||'')||scopeKey(record.scope)!==scopeKey(scope))throw Error('Недействительная запись рабочей копии.')
  const expected=path.join(baseDir(),'chatik-'+record.id)
  if(!equal(record.root,expected)||!inside(base,expected)||!equal(dir(expected),expected))throw Error('Недействительная папка рабочей копии.')
  const source=await verifySource(record.sourceRoot),copy=await repo(expected)
  if(!equal(source.common,record.commonDir)||!equal(copy.common,source.common)||copy.branch!=='refs/heads/'+record.branch||source.branch!==record.sourceBranch)throw Error('Ветка или Git-репозиторий изменились; требуется ручная проверка.')
  const registered=(await git(source.root,['worktree','list','--porcelain','-z'])).text.split('\0').some(line=>line.startsWith('worktree ')&&equal(line.slice(9),expected))
  if(!registered)throw Error('Рабочая копия больше не зарегистрирована Git.')
  if(!(await git(source.root,['merge-base','--is-ancestor',record.baseHead,copy.head],true)).ok)throw Error('История рабочей копии изменена; требуется ручная проверка.')
  return {source,copy}
 }
 async function inspect(record,scope){
  const {source,copy}=await verify(record,scope)
  return {source:publicRepo(source),copy:publicRepo(copy),baseHead:record.baseHead}
 }
 const busy=({source,copy},scope)=>isBusy({operation:'merge',sourceRoot:source.root,worktreeRoot:copy.root,scope:scopeValue(scope)})
 async function mergePreview(record,scope){
  const r=await verify(record,scope)
  const {source,copy}=r
  const view={source:publicRepo(source),copy:publicRepo(copy),baseHead:record.baseHead,canMerge:false}
  // Compare both sides against the pinned base, including uncommitted
  // tracked files and untracked paths. Same paths are candidates for review.
  const paths=async root=>{
   const tracked=await git(root,['diff','--no-ext-diff','--no-textconv','--no-renames','--name-only','-z',record.baseHead,'--'])
   const added=await git(root,['ls-files','--others','--exclude-standard','-z'])
   return new Set([...tracked.text.split('\0'),...added.text.split('\0')].filter(Boolean))
  }
  const left=await paths(source.root),right=await paths(copy.root)
  view.conflicts=[...right].filter(f=>left.has(f)).slice(0,40)
  view.diff=(await git(copy.root,['diff','--no-ext-diff','--no-textconv','--stat',record.baseHead,'--'])).text.slice(0,6000)
  view.files=[...right].slice(0,100)
  if(allowMerge()!==true)return {...view,reason:'Слияние через Чатик отключено: невозможно подтвердить отсутствие работы с исходной папкой в других профилях. Сохрани коммиты в отдельной ветке и проверь их вручную.'}
  if(await busy(r,scope))return {...view,reason:'Сначала завершите задачи в исходной и изолированной папках.'}
  if(source.dirty||copy.dirty)return {...view,reason:'Сначала сохраните/проверьте изменения вручную; автокоммит, stash и перезапись запрещены.'}
  if(source.head===copy.head)return {...view,reason:'Нет новых коммитов для переноса.'}
  if(!(await git(source.root,['merge-base','--is-ancestor',source.head,copy.head],true)).ok)return {...view,reason:'Ветки разошлись. Нужна ручная проверка конфликта; автоматическое слияние запрещено.'}
  const diff=(await git(source.root,['diff','--no-ext-diff','--no-textconv','--stat',source.head,copy.head,'--'])).text.slice(0,12000)
  const commits=(await git(source.root,['rev-list','--count',source.head+'..'+copy.head])).text.trim()
  const token=issue('merge',{scope:scopeKey(scope),recordId:record.id,source:stamp(source),copy:stamp(copy)})
  return {...view,canMerge:true,token,commits:Number(commits),diff,expiresAt:now()+ttl,warning:'После подтверждения исходная ветка будет обновлена только fast-forward до показанного коммита. Рабочая копия сохраняется.'}
 }
 async function merge({record,scope,token,confirmed}={}){
  if(allowMerge()!==true)throw Error('Слияние через Чатик отключено без межпрофильной блокировки.')
  const p=use('merge',token,scope,confirmed)
  if(p.recordId!==record?.id)throw Error('Контекст слияния изменён.')
  const lock=cmp(record.commonDir)
  if(pending.has(lock))throw Error('Дождитесь другой операции Git.')
  pending.set(lock,{operation:'merge',sourceRoot:record.sourceRoot,worktreeRoot:record.root})
  try{
   const r=await verify(record,scope),{source,copy}=r
   if(stamp(source)!==p.source||stamp(copy)!==p.copy||source.dirty||copy.dirty||await busy(r,scope))throw Error('Состояние изменилось. Нужен свежий просмотр слияния.')
   if(!(await git(source.root,['merge-base','--is-ancestor',source.head,copy.head],true)).ok)throw Error('Ветки разошлись: перенос отменён.')
   // Pin the confirmed commit, not a mutable branch name. Git rechecks fast-forward.
   const context={operation:'merge',sourceRoot:source.root,worktreeRoot:copy.root,scope:scopeValue(scope)}
   still(p,context)
   if(allowMerge()!==true)throw Error('Слияние отключено.')
   await git(source.root,['merge','--ff-only','--no-edit','--no-overwrite-ignore',copy.head])
   try{still(p,context)}catch(e){e.worktree={id:record.id,sourceRoot:source.root,root:copy.root,status:'merge-uncertain'};throw e}
   const after=await repo(source.root)
   try{still(p,context)}catch(e){e.worktree={id:record.id,sourceRoot:source.root,root:copy.root,status:'merge-uncertain'};throw e}
   if(after.branch!==source.branch||after.head!==copy.head||after.dirty)throw Error('Результат Git требует ручной проверки; рабочая копия сохранена.')
   return {merged:true,sourceRoot:source.root,head:after.head,worktreeRoot:copy.root}
  }finally{pending.delete(lock)}
 }
 // The workspace must call this before dispatch and again immediately before
 // registering provider activity. Global check without root is conservative.
 function isPending(root){
  if(root===undefined)return pending.size>0
  if(typeof root!=='string'||!path.isAbsolute(root))throw Error('Invalid worktree gate root')
  let actual=root
  try{actual=dir(root)}catch{}
  return [...pending.values()].some(op=>overlaps(op.sourceRoot,actual)||op.worktreeRoot&&overlaps(op.worktreeRoot,actual))
 }
 return {prepare,create,inspect,mergePreview,merge,isPending,clear:()=>{generation++;tokens.clear()}}
}
module.exports={createWorktreeService}
