"""Actual admin page and actual synthetic FastAPI: honest timeout and expiry UI."""
import os
from urllib.parse import urlsplit
from unittest.mock import patch
from playwright.sync_api import sync_playwright
from test_timeout_renewal import TimeoutRenewal

case=TimeoutRenewal("test_timeout_keeps_original_proof_then_expires_and_recovers")
case.setUpClass();case.setUp()
try:
    pid,old,t=case.positive_bound()
    with case.sql:
        case.sql.execute("UPDATE proxy_geoip_current SET checked_at=checked_at-190000,started_at=started_at-190000,expires_at=expires_at-190000 WHERE proxy_id=?",(pid,))
        case.sql.execute("UPDATE proxy_geoip_last_attempt SET checked_at=checked_at-190000,started_at=started_at-190000,retry_after=retry_after-190000 WHERE proxy_id=?",(pid,))
    proof=case.proof(pid);pins=case.pin()
    denied=[];errors=[]
    real=case.admin_geo.verify_one
    def timeout(path,proxy_id):
        return real(path,proxy_id,run_probe=case.synthetic("timeout"))
    with patch.object(case.admin_geo,"verify_one",side_effect=timeout),sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv("CHATIK_CHROMIUM","/tmp/chromium"),headless=True,
            args=["--no-zygote","--single-process","--disable-dev-shm-usage"])
        page=browser.new_page(viewport={"width":1170,"height":920})
        page.on("pageerror",lambda e: errors.append(str(e)))
        def intercept(route):
            req=route.request;u=urlsplit(req.url)
            if u.netloc!="fixture.invalid":
                denied.append(u.netloc);route.abort();return
            h={"X-Admin-Key":req.headers.get("x-admin-key",""),"Content-Type":"application/json"}
            result=case.client.request(req.method,u.path+("?" + u.query if u.query else ""),headers=h,content=req.post_data_buffer)
            route.fulfill(status=result.status_code,content_type=result.headers.get("content-type","application/json"),body=result.content)
        page.route("**/*",intercept)
        page.goto("http://fixture.invalid/admin")
        page.locator("#key").fill(case.admin["X-Admin-Key"])
        page.get_by_role("button",name="Войти").click()
        page.locator("#panel").wait_for(state="visible")
        row=page.locator(f'[data-proxy-id="{pid}"]')
        row.get_by_role("button",name=f"Проверить прокси №{pid}").click()
        row.locator('[data-geo-attempt="timeout"]').wait_for()
        assert "Прежнее подтверждение действительно до" in row.inner_text()
        assert "эта попытка его НЕ обновила" in row.inner_text()
        assert "Последняя попытка завершилась тайм-аутом" in page.locator("#proxyCapability").inner_text()
        assert case.proof(pid)==proof and case.pin()==pins
        for width in (1170,360):
            page.set_viewport_size({"width":width,"height":850})
            row.scroll_into_view_if_needed()
            assert row.evaluate("(e)=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1")
            page.screenshot(path=f"admin-timeout-{width}.png")
        # Browser re-renders stale cached data according to original proof
        # deadline, rather than 24h GeoIP record TTL.
        page.evaluate(f"""() => {{const x=proxyRows.find(r=>r.id==={pid});const deadline=x.verification.proof_valid_until;
          Date.now=()=>deadline+1;renderProxyRows()}}""")
        assert "Подтверждение связи истекло или отсутствует" in row.inner_text()
        assert not row.locator('header [data-status="verified"]').count()
        assert not errors and not denied,(len(errors),len(denied))
        browser.close()
    print("PASS actual admin UI + FastAPI timeout response, retained original deadline and visible expiry; 1170/360, no external requests.")
finally:
    case.doCleanups();case.doClassCleanups()
