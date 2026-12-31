'use strict'
// Real Chromium renderer fixture with the actual production Goal service and
// recovery handoff module; no Electron, provider credentials or network API.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const {createGoals}=require('../main/task-goals'),{handoff}=require('../main/parachute')
const root=path.resolve(__dirname,'..'),scope={profile:'one',projectId:'pr',root:'/fixture',chatId:'one',epoch:'epoch-1',model:'demo'},now=Date.now()
let rows=[],n=0,calls=[],active={...scope},allow=true
const service=createGoals({read:()=>rows,write:next=>{rows=structuredClone(next)},uuid:()=>`fixture-${++n}`})
const record={...scope,id:'recovery',revision:'rev',status:'waiting-quota',label:'Fixture quota stop',message:'Проверенный локальный журнал',quotaResetAt:now+60000,updatedAt:now,parachutePoints:[{durationMins:300,level:95,percent:97,resetAt:now+60000,observedAt:now}],steps:[],uncertainEffects:true}
const html=`<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>:root{--line:#555;--card:#181818;--muted:#b4b4b4;--accent:#2dc6bd}*{box-sizing:border-box}body{margin:0;padding:16px;background:#0d0d0d;color:#eee;font:14px system-ui}main{max-width:780px;margin:auto}button{padding:8px;color:inherit;background:#262626;border-radius:6px;max-width:100%;overflow-wrap:anywhere}input,textarea{color:inherit}</style><link rel="stylesheet" href="/recovery-panel.css"><main id="host"></main><script type="module">import {mountRecovery} from '/recovery-panel.mjs';window.scope=${JSON.stringify(scope)};window.panel=mountRecovery({mount:document.querySelector('#host'),context:()=>window.scope,call:(op,args)=>window.bridge(op,args),scopedCall:(op,args)=>window.bridge(op,args),confirm:async()=>window.consent!==false,notify:v=>{window.notice=v}});await window.panel.refresh();window.ready=true</script></html>`
const server=http.createServer((req,res)=>{if(req.url==='/'){res.setHeader('content-type','text/html');return res.end(html)}if(['/recovery-panel.css','/recovery-panel.mjs'].includes(req.url)){res.setHeader('content-type',req.url.endsWith('css')?'text/css':'text/javascript');return res.end(fs.readFileSync(path.join(root,'renderer',req.url.slice(1))))}res.statusCode=404;res.end()})
const same=(a,b)=>['profile','projectId','root','chatId','epoch'].every(k=>a?.[k]===b?.[k])
let browser
async function run(){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
 const page=await browser.newPage({viewport:{width:360,height:800}}),errors=[];page.on('pageerror',e=>errors.push(String(e)))
 await page.exposeFunction('bridge',async(op,args)=>{calls.push(op);if(op==='recovery:list')return active.chatId==='one'?[record]:[];if(op==='recovery:check')return {ready:!service.gate(active).blocked,reason:service.gate(active).reason||'Ready',row:record};if(!allow||!same(args,active))throw Error('wrong scope');if(op==='recovery:goal-get')return service.get(active);if(op==='recovery:goal-add')return service.add(active,args);if(op==='recovery:goal-confirm')return service.confirm(active,args);if(op==='recovery:goal-archive')return service.archive(active,args);if(op==='recovery:goal-decision-open')return service.openDecision(active,args);if(op==='recovery:goal-decision-resolve')return service.resolveDecision(active,args);if(op==='recovery:handoff')return handoff(record,service.get(active));if(op==='recovery:goal-capabilities')return {schemaVersion:1,expiresAt:Date.now()+3000,goal:{state:'observed',reason:'synthetic advertisement'},persistence:{state:'unknown',reason:'unknown'}};throw Error(op)})
 await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForFunction(()=>window.ready)
 await page.locator('.goal-card > summary').click();await page.getByLabel('Цель',{exact:true}).fill('Проверить сборку');await page.getByLabel('Критерии',{exact:true}).fill('Нативный запуск\nПроверка результата')
 await page.getByRole('button',{name:'Зафиксировать цель'}).click();await page.getByText('Цель · 0/2 критериев').waitFor();assert.equal(rows.length,1)
 await page.getByText('Нативный запуск',{exact:true}).click();await page.getByText('Цель · 1/2 критериев').waitFor();assert.equal(rows[0].steps[0].confirmedAt!==null,true)
 await page.getByText('Уточнение / пауза цели (GrillMe)',{exact:true}).click();await page.getByLabel('Тип ожидания').selectOption('review_required');await page.getByRole('button',{name:'Вставить шаблон вопроса'}).click();assert.ok((await page.getByLabel('Вопрос для уточнения').inputValue()).includes('проверить'));await page.getByLabel('Вариант решения').fill('Review exact receipt');await page.getByRole('button',{name:'Зафиксировать ожидание цели'}).click();await page.getByText('Цель ожидает: Нужна проверка',{exact:true}).waitFor();assert.equal(await page.getByLabel('Проверка результата').isDisabled(),true)
 await page.getByRole('button',{name:'Проверить, что уже сделано и доступен ли лимит'}).click();await page.getByText('Цель ожидает решения. Ответьте или явно снимите ожидание в карточке цели.',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Продолжить',exact:true}).count(),0)
 // Recreate renderer local view; durable service row still blocks. Inspect at mobile width.
 await page.evaluate(async()=>{window.panel.clear();await window.panel.refresh()});await page.getByText(/Цель · 1\/2 критериев · ожидает решения/).waitFor();await page.locator('.goal-card > summary').click();await page.getByText('Цель ожидает: Нужна проверка',{exact:true}).waitFor()
 if(process.env.GOAL_QA_DIR)await page.screenshot({path:path.join(process.env.GOAL_QA_DIR,'goal-decision-360.png'),fullPage:true})
 await page.getByLabel('Ответ на уточнение').fill('Receipt reviewed');await page.getByRole('button',{name:'Сохранить ответ и снять ожидание'}).click();await page.getByText('История решений · 1',{exact:true}).waitFor();assert.equal(await page.getByLabel('Проверка результата').isDisabled(),false);assert.equal(rows[0].decisions[0].resolution,'Receipt reviewed')

 await page.getByRole('button',{name:'Парашют · открыть снимок передачи'}).click();const preview=page.getByLabel('Снимок передачи');await preview.waitFor();const report=JSON.parse(await preview.inputValue());assert.equal(report.goal.criteria[0].userConfirmed,true);assert.equal(report.possibleExternalEffects,true);assert.equal(report.quotaPoints[0].percent,97)
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 if(process.env.GOAL_QA_DIR)await page.screenshot({path:path.join(process.env.GOAL_QA_DIR,'goal-360.png'),fullPage:true})
 await page.setViewportSize({width:1280,height:850});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 if(process.env.GOAL_QA_DIR)await page.screenshot({path:path.join(process.env.GOAL_QA_DIR,'goal-1280.png'),fullPage:true})
 assert.ok(!calls.includes('recovery:goal-capabilities'));await page.getByRole('button',{name:'Проверить нативные Goal / Persistence'}).click();await page.getByText(/Goal: Обнаружен/).waitFor();assert.equal(calls.filter(s=>s==='recovery:goal-capabilities').length,1)
 // On chat selection old goal/handoff disappears before async new scope response.
 active={...scope,chatId:'two',epoch:'epoch-2'};await page.evaluate(async s=>{window.scope=s;await window.panel.refresh()},active);assert.equal(await page.getByText('Проверить сборку',{exact:true}).count(),0);assert.equal(await preview.count(),0)
 active={...scope};await page.evaluate(async s=>{window.scope=s;await window.panel.refresh()},active);await page.getByText('Цель · 1/2 критериев').waitFor();await page.locator('.goal-card > summary').click();await page.getByText('Проверить сборку',{exact:true}).waitFor();assert.equal(await page.getByLabel('Нативный запуск').isChecked(),true)
 await page.evaluate(()=>window.consent=false);await page.getByText('Проверка результата',{exact:true}).click();assert.equal(rows[0].steps[1].confirmedAt,null)
 assert.ok(!calls.some(s=>['send','recovery:continue'].includes(s)));assert.deepEqual(errors,[])
 console.log(JSON.stringify({ok:true,checks:['360/1280 actual renderer','local persistence','explicit confirmation','typed handoff','explicit capability action','chat isolation','durable decision gate/release','no provider call/replay'],calls:calls.length}))
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await browser?.close();server.close()})
