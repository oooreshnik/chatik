"""Offline real Chromium: Command Center 3.0 time picker and scheduling regressions.

Uses actual renderer modules and CSS. Only IPC, profile state and reports are
synthetic. The one CJS module is wrapped as ESM at its module boundary (the
production esbuild bundle performs the equivalent conversion). All external
requests are refused; no real user profile, credentials, LLM or network used.
Run: python tests/command-center30-browser.py [candidate-root] [chromium]
"""
from pathlib import Path
from urllib.parse import urlsplit
import json, sys
from playwright.sync_api import sync_playwright, expect

ROOT=Path(sys.argv[1] if len(sys.argv)>1 else Path(__file__).parent.parent).resolve(strict=True)
BIN=sys.argv[2] if len(sys.argv)>2 else '/usr/bin/chromium'
ORIGIN='http://127.0.0.1:43720'
FILES={ 'tests/command-center30-ui.html','tests/scheduled-ui.html',
 'renderer/command-dispatcher.mjs','renderer/command-timeline.mjs','main/lease-errors.js',
 'renderer/command-center.css','renderer/command-dispatcher.css','renderer/command-timeline.css',
 'renderer/scheduled.mjs','renderer/scheduled.css' }

def prepare(browser,width,zone,path):
    page=browser.new_page(viewport={'width':width,'height':900},timezone_id=zone,locale='ru-RU',reduced_motion='reduce')
    denied=[]; errors=[]
    def route(r):
        u=urlsplit(r.request.url); rel=u.path.lstrip('/')
        if u.scheme!='http' or u.hostname!='127.0.0.1' or u.port!=43720 or rel not in FILES:
            if rel=='favicon.ico' and u.hostname=='127.0.0.1' and u.port==43720:r.fulfill(status=204);return
            denied.append(rel);r.abort();return
        target=(ROOT/rel).resolve(strict=True)
        assert target.is_relative_to(ROOT)
        content=target.read_text(encoding='utf-8-sig')
        if rel=='main/lease-errors.js':content='const module={exports:{}};\n'+content+'\nexport default module.exports;'
        r.fulfill(content_type=('text/html' if rel.endswith('.html') else 'text/css' if rel.endswith('.css') else 'application/javascript'),body=content)
    page.route('**/*',route);page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(ORIGIN+'/'+path,wait_until='domcontentloaded');page.wait_for_function('window.ready===true')
    return page,denied,errors

def run_dispatch(browser,width,zone):
    page,denied,errors=prepare(browser,width,zone,'tests/command-center30-ui.html'); checks=[]
    def passed(label): checks.append(label); print(f'{width} {zone}: PASS {label}',flush=True)
    def mode(trigger):return page.locator(f'.ccd-launch-mode[data-trigger="{trigger}"]')
    due=page.locator('.ccd-schedule-detail input[type=datetime-local]')
    prompt=page.get_by_role('textbox',name='Текст поручения',exact=True)
    save=page.get_by_role('button',name='Подтвердить планирование',exact=True)
    reason=page.locator('.ccd-launch-status')
    def calls(op):return page.evaluate('(op)=>fixture.records.filter(x=>x[0]===op).map(x=>x[1])',op)
    def select(label,value):page.get_by_role('combobox',name=label,exact=True).select_option(value)
    def future(minutes):return page.evaluate('(m)=>{const d=new Date(Date.now()+m*60000);return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}',minutes)
    def choose_primary():
        select('Профиль','primary');select('Проект','p1');select('Чат','c1');select('Действие','start');
    expect(page.locator('.ccd-profile-card')).to_have_count(3)
    # The exact discovery problem: timing intent must be visible even before scope selection.
    for key in ('now','queue','timer','quota'): expect(mode(key)).to_be_visible()
    expect(mode('timer')).to_be_disabled();expect(reason).to_be_visible();assert reason.inner_text().strip()
    passed('launch choices always discoverable, disabled reason before choosing chat')
    choose_primary();expect(mode('timer')).to_be_enabled();expect(mode('now')).to_be_disabled()
    # Keyboard activation and semantic pressed state, not just styling.
    mode('timer').focus();page.keyboard.press('Space');expect(mode('timer')).to_have_attribute('aria-pressed','true')
    expect(due).to_be_visible();assert due.get_attribute('aria-label')=='Дата и время запуска'
    default=due.input_value();assert default and page.evaluate('(v)=>Date.parse(v)>Date.now()',default)
    assert due.get_attribute('min'), 'input must indicate lower date bound'
    expect(reason).to_be_visible(); expect(page.locator('.ccd-zone')).to_be_visible(); assert zone in page.locator('.ccd-zone').inner_text(); passed('keyboard-accessible timer with default, min and timezone label')
    # Empty/past time must be blocked before any IPC call. Test native value change.
    prompt.fill('Проверка точного времени');due.fill('');expect(save).to_be_disabled()
    due.fill(future(-60));expect(save).to_be_disabled();assert not calls('command-center:schedule-create')
    passed('empty and past dates blocked in UI')
    # A preset uses local clock; choose an exact date/time thereafter and compare UTC epoch.
    page.locator('.ccd-preset[data-preset="15m"]').click()
    assert page.evaluate('(v)=>{let diff=Date.parse(v)-Date.now();return diff>=14*60000&&diff<=16*60000}',due.input_value())
    scheduled=future(87);due.fill(scheduled); expected_epoch=page.evaluate('(v)=>Date.parse(v)',scheduled)
    expect(page.locator('.ccd-schedule-confirm')).to_be_visible()
    summary=page.locator('.ccd-schedule-confirm').inner_text();assert summary.strip()
    assert not calls('command-center:schedule-create');expect(save).to_be_enabled();passed('preset and explicit confirmation summary; no pre-confirm send')
    # Lost receipt must not create another request ID on a retry of the same payload.
    page.evaluate('fixture.failNextCreate()');save.click();expect(save).to_be_enabled()
    assert len(calls('command-center:schedule-create'))==1;failed=calls('command-center:schedule-create')[0]
    expect(prompt).to_have_value('Проверка точного времени');save.click()
    page.wait_for_function('fixture.rows.length===1');c=calls('command-center:schedule-create')
    assert len(c)==2 and c[0]['requestId']==c[1]['requestId'],c
    assert c[1]['trigger']=='timer' and c[1]['dueAt']==expected_epoch and c[1]['targetProfileId']=='primary' and c[1]['projectId']=='p1' and c[1]['chatId']=='c1' and c[1]['access']=='read' and c[1]['model']=='mock' and c[1]['effort']=='high' and c[1]['missedPolicy']=='pause',c
    assert not calls('command-center:control-submit')
    passed('exact timer IPC payload, local-to-epoch, retries same request ID, no direct send')
    # Schedule appears in local timeline, then edit/cancel by exact revision.
    row=page.locator('.ct-row[data-status="planned"]').filter(has_text='Проверка точного времени');expect(row).to_have_count(1)
    row.get_by_role('button',name='Перенести',exact=True).click();editor=page.locator('.ct-editor');expect(editor).to_be_visible()
    changed=future(125)
    editor.locator('input[type=datetime-local]').fill(changed);editor.get_by_role('button',name='Подтвердить перенос').click()
    page.wait_for_function('fixture.rows[0].revision==="rev2"');assert calls('command-center:schedule-edit')[0]['dueAt']==page.evaluate('(v)=>Date.parse(v)',changed)
    row.get_by_role('button',name='Отменить',exact=True).click();page.wait_for_function('fixture.rows[0].status==="cancelled"')
    assert calls('command-center:schedule-cancel')[0]['revision']=='rev2';passed('timeline edit/cancel uses exact current revision')
    # Existing quota path stays valid and rejects offset >180.
    mode('quota').click();prompt.fill('После сброса');off=page.locator('.ccd-schedule-detail input[type=number]');expect(off).to_be_visible()
    off.fill('181');expect(save).to_be_disabled();off.fill('5');expect(save).to_be_enabled();save.click()
    page.wait_for_function('fixture.rows.length===2');q=calls('command-center:schedule-create')[-1];assert q['trigger']=='quota' and q['offsetMinutes']==5 and 'dueAt' not in q
    passed('quota path preserved and bounds enforced')
    # Peer can still send direct commands but never a scheduled command; reason visible.
    select('Профиль','peer');select('Проект','p2');select('Чат','c2');select('Действие','start');expect(mode('timer')).to_be_disabled();expect(reason).to_be_visible();assert reason.inner_text().strip()
    expect(mode('now')).to_be_enabled();assert not due.is_visible()
    prompt.fill('Peer direct');page.get_by_role('button',name='+ Подготовить поручение',exact=True).click();assert not calls('command-center:control-submit')
    page.get_by_role('button',name='Проверить поручения',exact=True).click();page.get_by_role('button',name='Подтвердить и отправить (1)',exact=True).click()
    page.wait_for_function('fixture.records.some(x=>x[0]==="command-center:control-submit")');assert calls('command-center:control-submit')[0]['targetProfileId']=='peer';assert len(calls('command-center:schedule-create'))==3
    passed('peer scheduling unavailable with explanation; independent direct confirmation preserved')
    # Missing model/effort and new chat remain explicit restrictions; no invented authority.
    choose_primary();page.evaluate('fixture.setContext(null)');page.evaluate('fixture.ctl.refresh(true)');expect(mode('timer')).to_be_disabled();expect(reason).to_be_visible();assert reason.inner_text().strip()
    page.evaluate('fixture.setContext({model:"mock",effort:"high"})');page.evaluate('fixture.idle();fixture.ctl.refresh(true)');expect(mode('timer')).to_be_enabled()
    select('Действие','create-chat');expect(mode('timer')).to_be_disabled();expect(reason).to_be_visible();assert reason.inner_text().strip()
    passed('missing runtime context and new chat restrictions visible')
    # Timer selection on idle local scope; changing launch intent must remove hidden timer payload.
    select('Действие','start');mode('timer').click();expect(due).to_be_visible();mode('now').click();assert not due.is_visible();prompt.fill('Local direct');page.get_by_role('button',name='+ Подготовить поручение',exact=True).click();assert len(calls('command-center:schedule-create'))==3
    passed('switching timer to now stays a draft, no hidden timer mutation')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),page.evaluate('({body:document.documentElement.scrollWidth,width:innerWidth})')
    passed('no horizontal overflow')
    assert not errors and not denied,(errors,denied)
    page.close();return checks

def run_composer(browser):
    page,denied,errors=prepare(browser,390,'Europe/Moscow','tests/scheduled-ui.html');page.locator('#scheduledButton').click()
    dialog=page.locator('.scheduled-dialog');expect(dialog).to_be_visible();expect(dialog.locator('textarea')).to_have_value('Initial message')
    when=dialog.locator('input[type=datetime-local]');expect(when).to_be_visible();value=page.evaluate('()=>{const d=new Date(Date.now()+120*60000);return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}');when.fill(value)
    save=dialog.locator('button[type=submit]');save.click();assert page.evaluate('!operations.some(x=>x[0]==="scheduled:create")')
    expect(dialog.locator('.scheduled-zone')).to_be_visible();assert 'Europe/Moscow' in dialog.locator('.scheduled-zone').inner_text()
    dialog.locator('input[type=checkbox]').check();save.click();page.wait_for_function('operations.some(x=>x[0]==="scheduled:create")')
    data=page.evaluate('operations.find(x=>x[0]==="scheduled:create")[1]');assert data['trigger']=='timer' and data['dueAt']==page.evaluate('(v)=>Date.parse(v)',value) and data['offsetMinutes']==0 and data['consent'] is True and data['receiptRequired'] is True and len(data['requestId'])==36 and data['root']=='C:/mock' and data['chatId']=='c1' and data['model']=='mock-model' and data['effort']=='high' and data['access']=='write',data
    expect(dialog.locator('.scheduled-card')).to_have_count(1)
    assert not errors and not denied,(errors,denied)
    print('Composer: PASS actual timer control, consent, exact dueAt, scope and receipt payload',flush=True); page.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=BIN,headless=True,args=['--disable-dev-shm-usage','--no-sandbox'])
    try:
        total=sum(len(run_dispatch(browser,w,z)) for w,z in ((1280,'Europe/Moscow'),(390,'America/New_York')))
        run_composer(browser)
        print(json.dumps({'passed':total+1,'dispatch':total,'composer':1,'real_browser':'chromium','synthetic_ipc':True}))
    finally:browser.close()
