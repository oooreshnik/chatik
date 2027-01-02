// Run from the patched backend root. This DOM harness allows local files only.
const {app, BrowserWindow, session} = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const home = fs.mkdtempSync(path.resolve('fixture-catalog-'))
app.setPath('userData', home)
app.disableHardwareAcceleration()

async function test() {
  const page = path.resolve('app/static/admin.html')
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({cancel: !d.url.startsWith('file:')}))
  const win = new BrowserWindow({show:false, width:1170, height:900,
    webPreferences:{nodeIntegration:false, contextIsolation:true, sandbox:true, backgroundThrottling:false}})
  await win.loadFile(page)
  const run = script => win.webContents.executeJavaScript(script)
  await run(`
    window.confirm = () => true
    window.calls = []
    window.rows = [
      {id:1,country:'DE',type:'https',status:'free',catalog:{name:'Берлин',state:'available',license_id:7}},
      {id:2,country:'NL',type:'http',status:'assigned',catalog:{name:'Амстердам',state:'bound',slot:2,owner:8,license_id:8}},
      {id:3,country:'DE',type:'http',status:'free',catalog:{name:'Франкфурт',state:'reserved',license_id:7}}
    ]
    rows=rows.map(({country,id,...rest})=>{
      const observed=id===1?'NL':country
      return {country,id,...rest,verification:{
        declared_country:country,observed_country:observed,
        checked_at:Date.now()-1000,expires_at:Date.now()+240000,connection_verified:true,
        status:observed===country?'verified':'mismatch',
        geo_status:observed===country?'verified':'country_mismatch'
      }}
    })
    window.fetch = async (url,opt={})=>{
      const body=opt.body&&JSON.parse(opt.body)
      calls.push({url,body})
      let result=[]
      if(url.endsWith('/verification-capabilities'))result={version:1,quarantined_import:true,manual_catalog:true}
      if(url.endsWith('/stats'))result={licenses_active:2,proxies_assigned:1,payments_issued:0,countries:{},proxies_free:{}}
      if(url.endsWith('/proxies'))result=rows
      if(url.endsWith('/import'))result={imported:1,proxy_ids:[4]}
      if(url.endsWith('/1/verify')){
        rows=rows.map(x=>x.id===1?{...x,status:'quarantined',verification:{status:'error'},catalog:{...x.catalog,state:'quarantined'}}:x)
        result={id:1,verification:{}}
      }
      if(url.endsWith('/1/catalog')){
        rows[0].status='disabled'
        rows[0].catalog.state='disabled'
        result={ok:true}
      }
      return {ok:true,json:async()=>result}
    }
    $('key').value='fixture'
    loadAll()
  `)
  assert.ok(await run(`!$('manualAdd').disabled && !$('panel').hidden`))
  assert.ok(await run(`document.querySelector('[data-proxy-id="2"]').textContent.includes('профиль 2')`))
  assert.ok(await run(`!document.querySelector('[data-proxy-id="3"] .manual-edit')`))
  assert.ok(await run(`!document.querySelector('[data-proxy-id="3"]').textContent.includes('Свободен')`))
  for (const width of [1170,360]) {
    win.setContentSize(width,900)
    await run("$('proxiesTable').closest('.card').scrollIntoView()")
    await new Promise(resolve=>setTimeout(resolve,300))
    assert.ok(await run(`[...document.querySelectorAll('.proxy-item,.manual-fields')].every(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth)`))
    fs.writeFileSync(path.join(home,'catalog-'+width+'.png'),(await win.webContents.capturePage()).toPNG())
  }
  await run(`
    const form=$('manualForm')
    for(const [k,v] of Object.entries({label:'Роттердам',license:7,host:'demo.invalid',port:1234,secret:'synthetic'}))
      form.elements.namedItem(k).value=v
    form.onsubmit({currentTarget:form,preventDefault(){}})
  `)
  assert.ok(await run(`calls.some(c=>c.body?.catalog?.name==='Роттердам'&&c.body.catalog.license_id===7)&&!$('manualForm').elements.namedItem('secret').value`))
  await run(`verifyProxy(1,generation)`)
  assert.ok(await run(`calls.some(c=>c.url.endsWith('/1/verify'))&&document.querySelector('[data-proxy-id="1"]').textContent.includes('На проверке')&&!document.querySelector('[data-proxy-id="1"]').textContent.includes('Доступен для ручного выбора')`))
  await run(`document.querySelector('[data-proxy-id="1"] .proxy-actions button:nth-child(2)').click()`)
  await new Promise(resolve=>setTimeout(resolve,200))
  assert.ok(await run(`calls.some(c=>c.body?.action==='disable')&&document.querySelector('[data-proxy-id="1"]').textContent.includes('Отключён')`))
  console.log('PASS synthetic catalog',home)
}
app.whenReady().then(test).then(()=>app.exit(0),err=>{console.error(err.message.slice(0,160));app.exit(1)})
setTimeout(()=>app.exit(2),30000)
