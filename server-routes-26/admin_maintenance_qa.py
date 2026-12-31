"""Actual admin page, offline browser transport bound to a real FastAPI TestClient."""
import os
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
import test_maintenance as qa

case=qa.Maintenance("test_detach_legacy_with_owner_ack")
case.setUpClass()
case.setUp()
try:
    pid,old=case.legacy_bound()
    old_primary=case.primary_pin()
    case.assertEqual(case.req("list")["error"],"OCCUPIED")
    denied=[];errors=[];calls=[]
    with patch.dict(os.environ,NEST_ROUTE_HEALTH_PROBE="1"),sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv("CHATIK_CHROMIUM","/tmp/chromium"),headless=True,
            args=["--no-zygote","--single-process","--disable-dev-shm-usage"])
        page=browser.new_page(viewport={"width":1170,"height":920})
        page.on("pageerror",lambda e: errors.append(str(e)))
        saved=case.svc.verify_one
        def service(path,p):
            return saved(path,p,run_probe=lambda _:dict(status="failed",reason="timeout",http_status=None))
        def intercept(route):
            req=route.request;u=urlsplit(req.url)
            if u.netloc!="fixture.invalid":
                denied.append(u.netloc);route.abort();return
            calls.append((req.method,u.path))
            h={"X-Admin-Key":req.headers.get("x-admin-key",""),"Content-Type":"application/json"}
            result=case.client.request(req.method,u.path+("?" + u.query if u.query else ""),headers=h,content=req.post_data_buffer)
            route.fulfill(status=result.status_code,content_type=result.headers.get("content-type","application/json"),body=result.content)
        page.route("**/*",intercept)
        with patch.object(case.svc,"verify_one",side_effect=service):
            page.goto("http://fixture.invalid/admin")
            page.locator("#key").fill(case.admin["X-Admin-Key"])
            page.get_by_role("button",name="Войти").click()
            page.locator("#panel").wait_for(state="visible")
            bound=page.locator(f'[data-proxy-id="{pid}"]')
            candidate=page.locator('[data-proxy-id="3"]')
            assert "Второй слот занят" in candidate.inner_text()
            assert "Сервис Чатик не проверен" in candidate.inner_text()
            candidate.get_by_role("button",name="Проверить сервис прокси №3").click()
            candidate.locator('[data-service-status="failed"]').wait_for()
            assert "Новые назначения заблокированы" in candidate.inner_text()
            # Primary protected: no destructive secondary control.
            assert not page.locator('[data-proxy-id="1"]').get_by_role("button",name="Освободить слот для выбора").count()
            for width in (1170,360):
                page.set_viewport_size({"width":width,"height":920 if width==1170 else 780})
                bound.get_by_role("button",name="Освободить слот для выбора").scroll_into_view_if_needed()
                page.screenshot(path=f"admin-proxy-26-{width}.png")
                assert page.evaluate("""() => [...document.querySelectorAll('.proxy-item,.manual-fields')].every(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1)""")
                bound.get_by_role("button",name="Освободить слот для выбора").click()
                modal=page.locator("#maintenanceDialog")
                modal.wait_for(state="visible")
                assert page.locator("#maintenanceCommit").is_disabled()
                assert "Основной профиль не изменится" in modal.inner_text()
                assert modal.evaluate("(e) => e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().width<=innerWidth")
                page.screenshot(path=f"admin-detach-26-{width}.png")
                page.keyboard.press("Escape")
                modal.wait_for(state="hidden")
                assert case.req("list")["error"]=="OCCUPIED"
            page.set_viewport_size({"width":1170,"height":920})
            bound.get_by_role("button",name="Освободить слот для выбора").click()
            page.locator("#maintenanceDialog").wait_for(state="visible")
            for field in ("#maintenanceOwner","#maintenanceClosed","#maintenanceBackup"):page.locator(field).check()
            page.locator("#maintenanceInput").fill("DETACH wrong")
            assert page.locator("#maintenanceCommit").is_disabled()
            page.locator("#maintenanceInput").fill(page.locator("#maintenancePhrase").inner_text())
            assert page.locator("#maintenanceCommit").is_enabled()
            page.locator("#maintenanceCommit").click()
            page.locator("#maintenanceDialog").wait_for(state="hidden")
            page.locator("#panel").wait_for(state="visible")
            bound.get_by_role("button",name="Вернуть прежнюю привязку").wait_for()
            assert "Второй слот свободен" in candidate.inner_text()
            assert case.primary_pin()==old_primary
            assert case.req("validate",route_id=old["id"])["error"]=="NO_BINDING"
            bound.get_by_role("button",name="Вернуть прежнюю привязку").click()
            page.locator("#maintenanceDialog").wait_for(state="visible")
            assert page.locator("#maintenanceClosedRow").is_hidden()
            page.locator("#maintenanceOwner").check()
            page.locator("#maintenanceInput").fill(page.locator("#maintenancePhrase").inner_text())
            assert page.locator("#maintenanceCommit").is_enabled()
            page.locator("#maintenanceCommit").click()
            page.locator("#maintenanceDialog").wait_for(state="hidden")
            page.locator("#panel").wait_for(state="visible")
            bound.get_by_role("button",name="Освободить слот для выбора").wait_for()
            assert case.req("validate",route_id=old["id"])["ok"]
            assert case.primary_pin()==old_primary
            # Disable feature; controls must disappear, diagnostics remain.
            with patch.dict(os.environ,NEST_ROUTE_MAINTENANCE="0",NEST_ROUTE_HEALTH_PROBE="0"):
                page.get_by_role("button",name="Обновить данные").click()
                page.locator("#panel").wait_for(state="visible")
                assert not bound.get_by_role("button",name="Освободить слот для выбора").count()
                assert not candidate.get_by_role("button",name="Проверить сервис прокси №3").count()
            assert not denied and not errors,(len(denied),errors)
            assert calls.count(("POST",f"/v1/admin/proxies/{pid}/detach-commit"))==1
            assert calls.count(("POST",f"/v1/admin/proxies/{pid}/detach-restore"))==1
            assert calls.count(("POST","/v1/admin/proxies/3/verify-service"))==1
        browser.close()
    print("PASS real admin HTML + FastAPI via offline browser transport; 1170/360, keyboard cancel, capacity, service failure, confirm, release, exact restore, feature off; zero external requests.")
finally:
    case.doCleanups()
    case.doClassCleanups()
