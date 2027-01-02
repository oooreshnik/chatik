"""Run the existing scheduler UI fixture in an offline real Chromium page.
No listen socket or user profile is used; local fixture URLs only.
"""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
import sys
root=Path(sys.argv[1]).resolve(strict=True)
origin='http://127.0.0.1:43719'
files={'tests/usage-scheduler-26-ui.html','renderer/scheduled.mjs','renderer/task-quota-view.mjs','renderer/activity-status.mjs','renderer/chat-activity.mjs','renderer/activity-status.css','renderer/scheduled.css','renderer/task-quota-view.css'}
with sync_playwright() as pw:
    for width in (360,1280):
        browser=pw.chromium.launch(executable_path=sys.argv[2] if len(sys.argv)>2 else '/tmp/chromium',headless=True,args=['--no-zygote','--single-process','--disable-dev-shm-usage'])
        page=browser.new_page(viewport={'width':width,'height':900},reduced_motion='reduce')
        denied=[]; errors=[]
        def route(r):
            url=urlsplit(r.request.url)
            rel=url.path.lstrip('/')
            if url.scheme!='http' or url.hostname!='127.0.0.1' or url.port!=43719 or rel not in files:
                denied.append(rel);r.abort();return
            path=(root/rel).resolve(strict=True)
            assert path.is_relative_to(root)
            if rel.endswith('.css') and r.request.resource_type=='script':
                r.fulfill(content_type='application/javascript',body='export {}');return
            content_type='text/html' if rel.endswith('.html') else 'text/css' if rel.endswith('.css') else 'application/javascript'
            r.fulfill(content_type=content_type,body=path.read_bytes())
        page.route('**/*',route);page.on('pageerror',lambda e: errors.append(str(e)))
        page.goto(origin+'/tests/usage-scheduler-26-ui.html',wait_until='domcontentloaded')
        for _ in range(160):
            text=page.locator('#result').inner_text()
            if text!='PENDING': break
            page.wait_for_timeout(100)
        print(width,text,'page errors',errors,'denied requests',denied)
        assert text.startswith('PASS 14 '),text
        assert not errors and not denied
        page.close()
        browser.close()
