"""Offline Chromium smoke for the real built renderer (not Electron IPC/ASAR).

Run against a separate checkout with `npm run ui`, then
  python -B tests/qa-26-renderer-browser.py /path/to/checkout --chromium /tmp/chromium
No actual network is allowed; the synthetic bridge supplies one local chat and a
read-only HTML preview. The main-process window API is mocked, while all real
renderer callbacks, CSS layout, media query and DOM nodes are exercised.
"""
import argparse
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.sync_api import sync_playwright

BRIDGE = r"""
(() => {
 const root='C:/Fixture Project', id='fixture-project', chatId='fixture-chat';
 const profile={id:'primary',name:'Основной',secondary:false};
 const project={id,root,name:'Fixture Project',description:'',status:'active',createdAt:Date.now()};
 const db={taskLimit:6,worktreeRoots:[],activeTurns:[],projects:[root],root,
 chats:[{id:chatId,projectId:id,root,title:'QA compact preview',time:Date.now(),workMode:'code',codexAccess:'read',messages:[{role:'assistant',provider:'codex',label:'Fixture',text:'[Локальный результат](page.html)'}]}],
 model:'auto',theme:'dark',shell:'cmd',studio:{[root]:{memory:'',agents:[],plugins:[],schedules:[],notes:[]}},projectRegistry:[project],
 activeProjects:{known:true,rows:[]},workProfile:profile,linked:false,skillsEnabled:true,roomDefault:false};
 const license={plan:'pro',expires_at:'2035-01-01',devices_used:1,devices_limit:2},state={license,localTest:true,profile:{country:'DE',country_name:'Germany',timezone:'Europe/Berlin',locale:'de_DE'},proxy:{type:'http'},protectedNetwork:false};
 const codex={installed:true,managed:true,source:'local',version:'0.180.0',signed:true};
 const file={text:'<!doctype html><html><body><h1>Offline local preview</h1></body></html>',eol:'lf',hash:'fixture-page'};
 const unknown=[],ops=[];window.__qaCalls=ops;window.__qaUnknown=unknown;window.__qaCompact=false;
 const call=async(op,a={})=>{ops.push(op);switch(op){
  case 'state':return structuredClone(db);
  case 'recovery:view-get':return {chatId,draft:'Unsaved test draft'};
  case 'tree':return [{name:'page.html',dir:false}];
  case 'read':if(a.rel!=='page.html')throw Error('fixture path outside');return {...file};
  case 'codex:status':return codex;
  case 'codex:models':return [{name:'Fixture',model:'fixture',efforts:['low','medium','high']}];
  case 'codex:quota-refresh':return {rows:[],source:'account-read',checkedAt:Date.now(),revision:1};
  case 'codex:limits':return [];
  case 'active-projects:list':return {known:true,rows:[]};
  case 'site:open':case 'media:open':throw Error('Native media grant unavailable in Chromium fixture');
  case 'send':case 'write':case 'github:open':throw Error('No external or data writes');
  default:unknown.push(op);return {};
 }};
 window.nest={windowsOverlay:true,call,event:()=>{},onPreviewSelection:()=>{},dropPaths:()=>[],theme:async()=>true,resources:async()=>({}),compactWindow:async value=>(window.__qaCompact=!!value),
 appInfo:async()=>({version:'2.7.0-preview.3',hwid:'fixture',backendUrl:'http://fixture.invalid',platform:'win32',workProfile:profile}),
 workingProfiles:async()=>({profiles:[{...profile,current:true,running:true}],current:'primary',limit:5,manage:true}),getSettings:async()=>({hasLicenseKey:true,hasDolphinToken:false}),
 validateLicense:async()=>({ok:true,plan:'pro'}),workspace:async()=>state,checkProxy:async()=>({ok:true,country:'DE'}),
 browser:async()=>({}),openExternal:async()=>false,claudeCheck:async()=>({ok:false}),proOnboarding:async()=>({required:false}),saveLogs:async()=>false};
})();
"""

GEOMETRY = """() => {
 const b=id=>{const e=document.getElementById(id),r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,height:r.height,visible:r.width>0&&r.height>0,overflow:e.scrollWidth-e.clientWidth}};
 const c=document.getElementById('previewClose'),r=c.getBoundingClientRect();return {width:innerWidth,rail:b('rail'),tree:b('treePanel'),center:b('center'),code:b('code'),design:b('design'),separator:b('separator'),preview:b('previewBox'),stage:b('previewStage'),close:b('previewClose'),clickable:!!document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('#previewClose'),treeDock:document.getElementById('treePanel').parentElement.classList.contains('layout'),comp:document.body.classList.contains('compact22'),drawer:document.body.classList.contains('drawer22')}
}"""

def main():
    args = argparse.ArgumentParser()
    args.add_argument('repo', type=Path)
    args.add_argument('--chromium', default='/tmp/chromium')
    opts = args.parse_args()
    root = opts.repo.resolve(strict=True)
    assert (root / 'renderer/app.js').is_file(), 'Run npm run ui in isolated checkout'
    assert (root / 'renderer/app.css').is_file()
    denied, errors, checks = [], [], []

    def route(request):
        url = urlsplit(request.request.url)
        if url.scheme != 'http' or url.hostname != '127.0.0.1' or url.port != 43719:
            denied.append(request.request.url.split('?')[0]); request.abort(); return
        file = (root / unquote(url.path).lstrip('/')).resolve()
        if not file.is_relative_to(root) or not file.is_file():
            request.fulfill(status=404, body='Not found'); return
        mime = mimetypes.guess_type(file.name)[0] or 'application/octet-stream'
        if file.suffix in ('.js', '.mjs'): mime = 'text/javascript'
        request.fulfill(status=200, content_type=mime, body=file.read_bytes())

    def ok(condition, label):
        assert condition, label
        checks.append(label)

    def near(a, b): return abs(a-b) <= 2
    def within(a, b): return a['left'] >= b['left']-1 and a['right'] <= b['right']+1
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=opts.chromium,headless=True,args=['--no-zygote','--single-process','--disable-dev-shm-usage'])
        page=browser.new_page(viewport={'width':1280,'height':820},reduced_motion='reduce')
        page.route('**/*',route);page.add_init_script(BRIDGE);page.on('pageerror',lambda e: errors.append(str(e)))
        def wait_eval(expr, timeout=5000):
            # Playwright's string waitForFunction uses eval, disallowed by
            # production CSP. Poll direct CDP evaluation without relaxing CSP.
            for _ in range(timeout//100):
                if page.evaluate(expr): return
                page.wait_for_timeout(100)
            raise AssertionError('timeout '+expr)
        page.goto('http://127.0.0.1:43719/renderer/index.html',wait_until='domcontentloaded')
        try:
            wait_eval("!document.querySelector('.layout').hidden&&document.querySelector('#startup').hidden",timeout=15000)
            wait_eval("!!document.querySelector('#sessions .session.selected')",timeout=5000)
            wait_eval("document.querySelector('#prompt').value==='Unsaved test draft'",timeout=5000)
            page.locator('#files').click()
            page.locator('#tree .entry').filter(has_text='page.html').click()
            page.locator('#previewMode').click()
            wait_eval("!document.querySelector('#previewBox').hidden",timeout=5000)
            # Single preview active; restore right tree only if paired view hid it.
            if not page.evaluate("!document.querySelector('.layout').classList.contains('noright')"):
                page.locator('#files').click()
            page.wait_for_timeout(250)
            prior=page.evaluate("() => ({chat:document.querySelector('#sessions .session.selected button')?.textContent,draft:document.getElementById('prompt').value,file:document.querySelector('#fileTabs .fileTab.active .tabName')?.textContent})")
            ok(prior['draft']=='Unsaved test draft' and prior['chat'] and prior['file'],'selected chat, draft and preview file')
            wide=page.evaluate(GEOMETRY)
            ok(wide['treeDock'] and wide['tree']['visible'] and near(wide['tree']['right'],1280) and within(wide['preview'],wide['center']),'wide tree/preview docked')
            for i in range(2):
                page.set_viewport_size({'width':360,'height':800});wait_eval("document.body.classList.contains('narrow22')")
                page.wait_for_timeout(250);n=page.evaluate(GEOMETRY)
                ok(n['width']==360 and not n['rail']['visible'] and not n['tree']['visible'] and near(n['center']['width'],360) and within(n['preview'],n['center']) and n['stage']['width']>=290 and within(n['close'],n['preview']) and n['clickable'],f'narrow preview geometry {i}')
                page.set_viewport_size({'width':1280,'height':820});wait_eval("!document.body.classList.contains('narrow22')")
                page.wait_for_timeout(250);w=page.evaluate(GEOMETRY)
                ok(w['treeDock'] and near(w['tree']['width'],wide['tree']['width']) and within(w['close'],w['preview']) and w['clickable'],f'wide dock restored {i}')
            page.locator('#compactWindow').click();wait_eval("document.body.classList.contains('compact22')")
            page.set_viewport_size({'width':360,'height':800});page.locator('#compactRail').click();page.locator('#fileTab').click()
            wait_eval("document.querySelector('#treePanel').parentElement.id==='sideTree'")
            # The compact drawer is intentionally an overlay, which owns pointer
            # hit-testing while open. Real user interaction must dismiss it
            # via Escape or the drawer control, not programmatic .click() behind it.
            page.keyboard.press('Escape');wait_eval("!document.body.classList.contains('drawer22')")
            ok(page.evaluate("document.querySelector('#treePanel').parentElement.id==='sideTree'"),'Escape dismisses overlay without replacing file tree')
            page.locator('#compactWindow').click();wait_eval("!document.body.classList.contains('compact22')")
            page.set_viewport_size({'width':1280,'height':820});page.wait_for_timeout(250);w=page.evaluate(GEOMETRY)
            ok(w['treeDock'] and w['tree']['visible'] and not w['drawer'] and w['clickable'],'compact drawer returns actual file-tree + preview dock')
            page.locator('#collapse').click();wait_eval("document.querySelector('.layout').classList.contains('noleft')")
            collapsed=page.evaluate(GEOMETRY)
            page.locator('#compactWindow').click();wait_eval("document.body.classList.contains('compact22')")
            page.set_viewport_size({'width':360,'height':800});page.locator('#compactRail').click();page.locator('#fileDock').click()
            wait_eval("document.querySelector('#treePanel').parentElement.id==='sideTree'")
            page.keyboard.press('Escape');wait_eval("!document.body.classList.contains('drawer22')")
            page.locator('#compactWindow').click();wait_eval("!document.body.classList.contains('compact22')")
            page.set_viewport_size({'width':1280,'height':820});page.wait_for_timeout(250);w=page.evaluate(GEOMETRY)
            ok(w['treeDock'] and w['tree']['visible'] and near(w['rail']['width'],collapsed['rail']['width']) and w['clickable'] and page.evaluate("document.querySelector('.layout').classList.contains('noleft')&&localStorage.getItem('ndCompactRail')==='1'"),'collapsed desktop rail preference restored')
            page.locator('#collapse').click();wait_eval("!document.querySelector('.layout').classList.contains('noleft')")
            page.locator('#together').click();wait_eval("document.querySelector('.layout').classList.contains('paired')")
            pair=page.evaluate(GEOMETRY)
            ok(pair['code']['visible'] and pair['design']['visible'] and pair['separator']['visible'] and near(pair['code']['right'],pair['separator']['left']) and near(pair['separator']['right'],pair['design']['left']),'paired desktop divider anchored')
            page.set_viewport_size({'width':360,'height':800});wait_eval("document.body.classList.contains('narrow22')")
            page.wait_for_timeout(250);n=page.evaluate(GEOMETRY)
            ok(not n['code']['visible'] and not n['separator']['visible'] and n['design']['visible'] and within(n['preview'],n['center']),'paired narrow shows only active preview')
            page.set_viewport_size({'width':1280,'height':820});wait_eval("!document.body.classList.contains('narrow22')")
            page.wait_for_timeout(250);w=page.evaluate(GEOMETRY)
            ok(w['code']['visible'] and w['design']['visible'] and w['separator']['visible'] and near(w['separator']['left'],pair['separator']['left']),'paired wide divider restored')
            final=page.evaluate("() => ({chat:document.querySelector('#sessions .session.selected button')?.textContent,draft:document.getElementById('prompt').value,file:document.querySelector('#fileTabs .fileTab.active .tabName')?.textContent})")
            ok(final==prior,'chat draft and file scope preserved')
            ok(not errors,'no page error')
            ok(not denied,'no external requests')
            print(json.dumps({'checks':checks,'pageErrors':errors,'blockedExternalRequests':len(denied),'scope':final},ensure_ascii=False))
        except Exception:
            print(json.dumps({'checks':checks,'pageErrors':errors,'unknown':page.evaluate('window.__qaUnknown||[]'),'ops':page.evaluate('window.__qaCalls||[]'),'gate':page.locator('#notice').inner_text() if page.locator('#notice').count() else None,'geometry':page.evaluate(GEOMETRY),'toast':page.locator('#toast').inner_text() if page.locator('#toast').count() else None},ensure_ascii=False))
            raise
        finally:
            browser.close()

if __name__=='__main__': main()
