import {greeting} from './chatik-assets/greeting.mjs'
import {startup} from './chatik-assets/startup.mjs'
import {createProOnboarding} from './renderer/pro-onboarding.mjs'
export function gate(boot){
const $=id=>document.getElementById(id),state={}
const welcome=greeting(),splash=startup(welcome)
const onboarding=createProOnboarding((op,args)=>window.nest.proOnboarding(op,args))
let page=0,busy=false,useStoredToken=false,retryActivation=null
function show(n,msg=''){
 page=n
 retryActivation=null
 $('gate').hidden=false
 document.querySelector('.layout').hidden=true
 ;['activate','installStep','authorize'].forEach((id,i)=>$(id).hidden=n!==i)
 document.querySelectorAll('.stepsBar b').forEach((b,i)=>b.classList.toggle('done',i<=n))
 $('step').textContent=n?'ДОПОЛНИТЕЛЬНО · DOLPHIN':'ВХОД В ЧАТИК'
 $('backStep').hidden=!n
 $('notice').textContent=msg
 $('retryStartup').hidden=true
}
async function task(action){
 if(busy)return
 busy=true
 const buttons=document.querySelectorAll('#gate button:not(#help)')
 buttons.forEach(b=>b.disabled=true)
 try{await action()}catch(e){$('notice').textContent=e.message.split('Error: ').pop()}
 finally{busy=false;buttons.forEach(b=>b.disabled=false)}
}
async function unlock(stored=false){
 $('notice').textContent='Проверяем токен в Dolphin…'
 const value=stored?null:$('apiToken').value.trim()
 const res=await window.nest.unlock(value)
 return enter(res)
}
async function enter(res,celebrate=false){
 Object.assign(state,res)
 $('apiToken').value='';$('activation').value='';useStoredToken=false
 if(celebrate){$('notice').textContent='Подписка активна';await welcome.done()}
 else splash.preparing()
 await boot(state)
 $('gate').hidden=true
 document.querySelector('.layout').hidden=false
}
async function detect(){
 $('notice').textContent='Ищем запущенный Dolphin Anty…'
 if(!await window.nest.running()){show(1,'Если Dolphin уже установлен, откройте его и нажмите «Проверить».');return}
 show(2)
 if(useStoredToken){useStoredToken=false;await unlock(true)}
}
async function activate(stored=false){
 welcome.check()
 try{await verify(stored)}
 catch(err){welcome.fail();throw err}
}
async function verify(stored){
 if(!stored)useStoredToken=false
 $('notice').textContent='Проверяем подписку…'
 const r=await window.nest.validateLicense(stored?null:$('activation').value.trim())
 if(!r.ok){
  useStoredToken=false;show(0,r.message||'Проверьте ключ и попробуйте ещё раз.');welcome.fail()
  if(r.retryable===true){retryActivation=stored?'stored':'manual';$('retryStartup').textContent='Повторить проверку подключения';$('retryStartup').hidden=false}
  return
 }
 if(r.plan==='pro'&&r.onboardingRequired===true){
  const status=await window.nest.proOnboarding('status')
  if(!await onboarding.run(status)){useStoredToken=false;show(0,'Подписка подтверждена. Завершите настройку профиля, чтобы войти.');$('retryStartup').hidden=false;welcome.reset();return}
 }
 if(!useStoredToken)return enter(await window.nest.workspace(),!stored)
 welcome.reset()
 show(1)
 try{await detect()}catch(e){if(state.license)throw e;useStoredToken=false}
 if(!$('gate').hidden)return enter(await window.nest.workspace())
}
$('activate').onsubmit=e=>{e.preventDefault();task(()=>activate())}
$('authorize').onsubmit=e=>{e.preventDefault();task(()=>unlock())}
$('checkBrowser').onclick=()=>task(detect)
$('getBrowser').onclick=()=>task(async()=>{
 $('notice').textContent='Загружаем и проверяем файл…'
 try{await window.nest.install();$('notice').textContent='Готово. Запустите Dolphin-Anty-Setup.exe из открывшейся папки.'}
 catch{$('notice').textContent='Не удалось загрузить или проверить файл. Скачайте актуальную версию на сайте Dolphin.'}
})
$('backStep').onclick=()=>{show(page-1);$('apiToken').value='';useStoredToken=false}
$('botLink').onclick=async()=>{await window.nest.openExternal('https://t.me/nestdesk_bot');$('notice').textContent='Адрес скопирован. До активации внешние ссылки не открываются.'}
$('browserSite').onclick=()=>window.nest.openExternal('https://dolphin-anty.com/download/')
$('getToken').onclick=()=>window.nest.openExternal('https://dolphin-anty.com/panel/#/api')
$('help').onclick=async()=>{await window.nest.openExternal('https://nd.start-don.ru/guide');$('notice').textContent='Адрес скопирован. До активации внешние ссылки не открываются.'}
let starting=false
async function init(){
 if(starting||busy)return
 starting=true
 splash.begin()
 let stored=false
 try{
  show(0)
  const info=await window.nest.appInfo(),s=await window.nest.getSettings()
  $('hwidLabel').textContent='HWID: '+info.hwid
  stored=!!(s.hasLicenseKey&&(!s.backendUrl||s.backendUrl===info.backendUrl))
  if(stored){
   useStoredToken=s.hasDolphinToken&&s.loginBrowser!=='nest'
   await activate(true)
  }
 }catch(e){
  show(0,'Не удалось восстановить вход: '+String(e?.message||e).split('Error: ').pop())
  // Keep the saved credential available for explicit retry after a transient
  // error (no account change or validation bypass). Never auto-retry in parallel.
  $('retryStartup').hidden=false
 }finally{
  await splash.finish($('gate').hidden)
  starting=false
 }
}
$('retryStartup').onclick=()=>retryActivation==='manual'?task(()=>activate(false)):init()
init()
}
