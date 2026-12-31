"""Offline Chromium QA for actual bundled GitHub Connect dialog (no account/network)."""
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.sync_api import sync_playwright
import sys,runpy,mimetypes,json,subprocess,tempfile
root=Path(sys.argv[1]).resolve();bin=sys.argv[2] if len(sys.argv)>2 else '/tmp/chromium';secondary=len(sys.argv)>3 and sys.argv[3]=='secondary';profile_id='11111111-2222-4333-8444-555555555555' if secondary else 'primary'
bridge=runpy.run_path(str(root/'tests/qa-26-renderer-browser.py'))['BRIDGE']
if secondary:bridge=bridge.replace("const profile={id:'primary',name:'Основной',secondary:false};","const profile={id:'11111111-2222-4333-8444-555555555555',name:'Fixture Secondary',secondary:true};").replace("current:'primary',limit:5","current:profile.id,limit:5")
bridge=bridge.replace("const unknown=[],ops=[];", """db.github={};const importedRoot='C:/Fixture Project/NeuroOffice',importedId='fixture-office-project';
 const imported={id:importedId,root:importedRoot,name:'NeuroOffice',description:'',status:'active',createdAt:Date.now()};
 let pendingConnect=null;window.__gh={args:[],stops:0,opened:0,delay:false,events:[],sends:[]};const eventListeners=[];const eventListener=e=>eventListeners.forEach(h=>h(e));
 window.__resolveGit=(result='ok')=>{if(!pendingConnect)return;let p=pendingConnect;pendingConnect=null;if(result==='ok')p.resolve({root:importedRoot,id:'oooreshnik/NeuroOffice',projectId:importedId});else p.reject(Error('Fixture connection failed'))};
 const unknown=[],ops=[];""")
bridge=bridge.replace("case 'codex:status':return codex;", "case 'codex:status':if(window.__gh.delay)return new Promise(()=>{});return codex;")
bridge=bridge.replace("case 'send':case 'write':case 'github:open':throw Error('No external or data writes');", """case 'github:open':window.__gh.args.push({...a});return new Promise((resolve,reject)=>{pendingConnect={resolve,reject};eventListener({kind:'github',text:'Fixture connecting'})});
 case 'github:stop':window.__gh.stops++;if(pendingConnect){let p=pendingConnect;pendingConnect=null;p.reject(Error('Fixture canceled'));}return true;
 case 'project':if(a.root===importedRoot){window.__gh.opened++;db.projects=[root,importedRoot];db.root=importedRoot;db.projectRegistry.push(imported);db.studio[importedRoot]={memory:'',agents:[],plugins:[],schedules:[],notes:[]};db.github[importedRoot]='oooreshnik/NeuroOffice';return structuredClone(db)}return structuredClone(db);
 case 'skills:state':return {mode:'code',modes:[{id:'code',label:'Разработка',heading:'Fixture',description:'Fixture',examples:[]}],skills:[],effectiveIds:[],activeIds:[]};
 case 'worktree:plan':return {mode:'direct'};
 case 'send':{const c=db.chats.find(x=>x.id===a.id&&x.root===a.root);if(!c)throw Error('Wrong chat');window.__gh.sends.push({profile:profile.id,prompt:a.prompt,root:a.root});c.messages.push({role:'user',text:a.prompt,prompt:a.draft},{role:'assistant',provider:'codex',label:'Fixture',text:'Synthetic reply '+window.__gh.sends.length,turnId:a.turnId,elapsed:100,finishedAt:Date.now()});return structuredClone(c)}
 case 'write':throw Error('Unexpected write');""")
with tempfile.TemporaryDirectory(prefix='chatik27-ui-skills-') as skill_home:
 skill_state=subprocess.check_output(['node','-e',"const L=require('./main/skills-library').SkillsLibrary;console.log(JSON.stringify(new L(process.argv[1]).view('/fixture','code')))",skill_home],cwd=root,text=True).strip()
bridge=bridge.replace("case 'skills:state':return {mode:'code',modes:[{id:'code',label:'Разработка',heading:'Fixture',description:'Fixture',examples:[]}],skills:[],effectiveIds:[],activeIds:[]};","case 'skills:state':return "+skill_state+";")
bridge=bridge.replace("event:()=>{}", "event:h=>{eventListeners.push(h)}")
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=bin,headless=True,args=['--no-zygote','--single-process','--disable-dev-shm-usage'])
 page=browser.new_page(viewport={'width':1280,'height':820},reduced_motion='reduce')
 denied=[];errors=[];checks=[]
 def route(req):
  u=urlsplit(req.request.url)
  if u.hostname!='127.0.0.1' or u.port!=43719 or u.scheme!='http':denied.append(req.request.url);req.abort();return
  f=(root/unquote(u.path).lstrip('/')).resolve()
  if not f.is_file() or not f.is_relative_to(root):req.fulfill(status=404,body='not found');return
  mime=mimetypes.guess_type(f.name)[0] or 'application/octet-stream'
  if f.suffix in ('.js','.mjs'):mime='text/javascript'
  req.fulfill(content_type=mime,body=f.read_bytes())
 page.route('**/*',route);page.add_init_script(bridge);page.on('pageerror',lambda e:errors.append(str(e)))
 def wait(expr,timeout=5000):
  for _ in range(timeout//100):
   if page.evaluate(expr):return
   page.wait_for_timeout(100)
  raise AssertionError('timeout '+expr)
 def ok(v,label):assert v,label;checks.append(label)
 try:
  page.goto('http://127.0.0.1:43719/renderer/index.html',wait_until='domcontentloaded');wait("!document.querySelector('.layout').hidden&&document.querySelector('#startup').hidden",15000)
  wait("document.querySelector('#prompt').value==='Unsaved test draft'")
  wait("window.__qaCalls.includes('codex:status') && document.querySelector('#agent').value==='codex'")
  page.wait_for_timeout(1000)
  wait("!!document.querySelector('#sessions .session.selected')")
  for i,prompt in enumerate(['Привет, как дела?', 'Подготовь сценарий для Нейроофиса', 'Что означает checkout в https://github.com/oooreshnik/NeuroOffice?' ]):
   page.locator('#prompt').fill(prompt);page.locator('#send').click()
   wait(f"window.__gh.sends.length>{i} || document.querySelector('#githubPanel').open")
   ok(page.evaluate(f'window.__gh.sends.length==={i+1} && !document.querySelector("#githubPanel").open'),'ordinary send does not intercept GitHub '+str(i))
   row=page.evaluate('window.__gh.sends.at(-1)');ok(row['profile']==profile_id and row['prompt'].startswith(prompt),'exact same-profile ordinary message '+str(i));wait("document.querySelector('#prompt').value===''")
  ok(page.evaluate('window.__gh.args.length===0'),'no GitHub IPC from composer')
  page.locator('#prompt').fill('Unsaved test draft')
  page.locator('#githubOpen').click();page.locator('#githubOffice').click()
  ok(not page.locator('#githubSetup').is_checked(),'NeuroOffice clone defaults to no environment install')
  if secondary:ok('Системные учётные данные не используются' in page.locator('#githubHelp').inner_text(),'secondary explicitly states distinct credential scope')
  page.locator('#githubSubmit').click();wait('window.__gh.args.length===1')
  ok(page.evaluate('window.__gh.args[0].prepare===false'),'explicit plain repository checkout')
  ok(page.locator('#githubCancel').is_enabled(),'cancel available during connect')
  page.locator('#githubCancel').click();wait('window.__gh.stops===1')
  wait("!document.querySelector('#githubSubmit').disabled || !document.querySelector('#githubPanel').open")
  ok(page.evaluate('window.__gh.opened===0'),'cancellation cannot activate new project')
  ok(page.locator('#prompt').input_value()=='Unsaved test draft','source draft preserved on cancel')
  if not page.locator('#githubPanel').evaluate('(el)=>el.open'):
   page.locator('#githubOpen').click();page.locator('#githubOffice').click()
  page.locator('#githubSubmit').click();wait('window.__gh.args.length===2')
  page.evaluate("window.__resolveGit('fail')");wait("!document.querySelector('#githubSubmit').disabled")
  ok('Fixture connection failed' in page.locator('#githubStatus').inner_text(),'visible failure and retry')
  page.locator('#githubCancel').click();wait("!document.querySelector('#githubPanel').open")
  page.locator('#prompt').fill('Обычный чат после ошибки GitHub');page.locator('#send').click();wait('window.__gh.sends.length===4');ok(page.evaluate("!document.querySelector('#githubPanel').open && window.__gh.sends.at(-1).prompt.startsWith('Обычный чат после ошибки GitHub')"),'normal send remains available after failed explicit connect')
  page.locator('#githubOpen').click();page.locator('#githubOffice').click();page.locator('#githubSubmit').click();wait('window.__gh.args.length===3')
  page.evaluate("window.__resolveGit('ok')")
  wait("window.__gh.opened===1&&!document.querySelector('#githubPanel').open",12000)
  ok('NeuroOffice' in page.locator('#githubLabel').inner_text(),'connected exact repository shown')
  ok(page.evaluate("window.__qaCalls.filter(x=>x==='send').length===4"),'manual connect never sends source draft')
  ok(not errors,'no page error');ok(not denied,'no external request')
  print(json.dumps({'profile':profile_id,'checks':checks,'gh':page.evaluate('window.__gh')},ensure_ascii=False))
 except Exception:
  print(json.dumps({'checks':checks,'gh':page.evaluate('window.__gh'),'errors':errors,'denied':denied,'ops':page.evaluate('window.__qaCalls'),'unknown':page.evaluate('window.__qaUnknown'),'form':page.evaluate("({prompt:document.querySelector('#prompt').value,sendDisabled:document.querySelector('#send').disabled,sendForm:document.querySelector('#send').form?.id,sendType:document.querySelector('#send').type,valid:document.querySelector('#composer').checkValidity(),agent:document.querySelector('#agent').value,codexStatus:document.querySelector('#codexStatus').textContent,signInHidden:document.querySelector('#signIn').hidden,settings:document.querySelector('#settings').open,needLocal:document.querySelector('#mainCodexBanner').hidden,loadUsage:document.querySelector('#loadUsage').disabled})"),'status':page.locator('#githubStatus').inner_text(),'panelOpen':page.locator('#githubPanel').evaluate('(el)=>el.open'),'toast':page.locator('#toast').inner_text() if page.locator('#toast').count() else None},ensure_ascii=False));raise
 finally:browser.close()
