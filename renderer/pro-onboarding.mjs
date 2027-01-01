// First-run Pro UI. All assigned routes and verification proofs come from the main process.
import './pro-onboarding.css'
import './proxy-onboarding-view.css'
import {countryPresentation,regionFlag,paintConnection,paintRouteFacts,canCompleteConnection,providerHealthPresentation} from './proxy-onboarding-view.mjs'
import {mountProfileAppearance} from './profile-identity.mjs'
import {mountProviderOnboarding} from './onboarding-environment.mjs'
export function createProOnboarding(api,{requestRecovery}={}){
 let dialog=null
 async function run(status){
  if(status?.required!==true)return true
  if(dialog?.open)throw Error('Настройка профиля уже открыта.')
  dialog=document.createElement('dialog');dialog.className='pro-welcome';dialog.setAttribute('aria-labelledby','pro-welcome-title')
  dialog.innerHTML=`
  <div class="pw-body">
  <div class="pw-head"><div class="pw-mark" aria-hidden="true">◈</div><div><span class="pw-kicker">ЧАТИК PRO</span><h2 id="pro-welcome-title">Создайте свой профиль</h2><p>Выберите, как будет выглядеть ваш Чатик.</p></div><button type="button" class="pw-close" aria-label="Закрыть настройку">×</button></div>
  <div class="pw-progress" aria-label="\u042d\u0442\u0430\u043f\u044b"><span data-pw-progress="1"><b>1</b> \u041f\u0440\u043e\u0444\u0438\u043b\u044c</span><span data-pw-progress="2"><b>2</b> \u0421\u0440\u0435\u0434\u0430</span><span data-pw-progress="3"><b>3</b> \u041f\u0440\u043e\u043a\u0441\u0438</span><span data-pw-progress="4"><b>4</b> \u041f\u0440\u043e\u0432\u0435\u0440\u043a\u0430</span></div>
  <section class="pw-step" data-pw-step="1"><span class="pw-eyebrow">01 · Личное пространство</span><label class="pw-field">Название профиля<input id="pw-name" placeholder="Например, Студия" required maxlength="60" autocomplete="off"></label></section>
  <section class="pw-step" data-pw-step="2" hidden><span class="pw-eyebrow">02 \u00b7 \u041e\u041a\u0420\u0423\u0416\u0415\u041d\u0418\u0415</span><h3>\u0427\u0442\u043e \u043f\u043e\u043d\u0430\u0434\u043e\u0431\u0438\u0442\u0441\u044f \u0434\u043b\u044f \u0440\u0430\u0431\u043e\u0442\u044b?</h3><p>\u041f\u0440\u043e\u0432\u0435\u0440\u044f\u0435\u043c \u043d\u0430\u043b\u0438\u0447\u0438\u0435 \u0444\u0430\u0439\u043b\u043e\u0432. \u0412\u0445\u043e\u0434 \u0432 \u0430\u043a\u043a\u0430\u0443\u043d\u0442 \u0438 \u0443\u0441\u0442\u0430\u043d\u043e\u0432\u043a\u0430 \u043d\u0435 \u0437\u0430\u043f\u0443\u0441\u043a\u0430\u044e\u0442\u0441\u044f.</p><div id="pw-environment"></div></section>
  <section class="pw-step" data-pw-step="3" hidden><span class="pw-eyebrow">03 · Подключение</span><h3>Прокси</h3><p>Регион назначает сервер подписок. Настроенный прокси ещё не означает, что связь подтверждена. Прямой выход заблокирован.</p><div id="pw-routes" class="pw-routes"></div><p id="pw-route-options" class="pw-route-options" hidden></p><button id="pw-retry" class="pw-secondary" type="button" hidden>Повторить проверку</button></section>
  <section class="pw-step" data-pw-step="4" hidden><span class="pw-eyebrow">04 · Подтверждение</span><h3>Проверим соединение</h3><p id="pw-summary"></p><div id="pw-route-facts" class="pw-route-facts" aria-label="Диагностика подключения"></div><div class="pw-check"><span id="pw-indicator" aria-hidden="true">◷</span><div><strong id="pw-check-title">Подключение ещё не проверено</strong><small id="pw-check-info">Запрос выполняется только через назначенный прокси.</small></div><button id="pw-verify" type="button">Проверить связь</button></div><p id="pw-support" class="pw-support" hidden>Если проверка повторно не пройдёт, обратитесь к администратору. Сообщите код ошибки; не передавайте пароль или ключ подписки.</p><label class="pw-confirm"><input id="pw-confirm" type="checkbox" disabled> <span>Подтверждаю создание профиля с указанным названием и назначенным сервером маршрутом.</span></label></section>
  <button id="pw-recover-existing" class="pw-secondary" type="button" hidden>Открыть существующие профили</button>
  </div>
  <p class="pw-message" role="status" aria-live="polite"></p>
  <div class="pw-footer"><button id="pw-cancel" type="button" class="pw-secondary">Отмена</button><button id="pw-back" type="button" class="pw-secondary">Назад</button><button id="pw-next" type="button" class="pw-primary">Продолжить</button></div>`
  document.body.append(dialog)
  const q=s=>dialog.querySelector(s),name=q('#pw-name'),routes=q('#pw-routes'),confirm=q('#pw-confirm'),next=q('#pw-next'),back=q('#pw-back'),verify=q('#pw-verify'),msg=q('.pw-message'),info=q('#pw-check-info'),title=q('#pw-check-title'),indicator=q('#pw-indicator')
  name.value=status.creation?'':status.name||'Основной'
  if(status.creation){q('.pw-head h2').textContent='Новый рабочий профиль';q('.pw-head p').textContent='Текущий профиль останется без изменений.';q('[data-pw-step="3"] p').textContent='Для второго профиля нужен отдельный прокси Pro. Проверим назначенный сервером регион и разные внешние IP профилей.';q('#pw-route-options').hidden=false;q('#pw-route-options').textContent='Сейчас сервер предоставляет назначенный доступный маршрут. Выбор другого региона возможен только при подтверждённых сервером вариантах; существующий профиль не меняется.';q('.pw-confirm span').textContent='Подтверждаю создание отдельного рабочего профиля с этим именем, образом и проверенным маршрутом.'}
  if(status.regionAdvisory){
   q('[data-pw-step="3"] p').textContent=(status.creation?'Для профиля нужен отдельный прокси с другим внешним IP. ':'')+'На следующем шаге связь проверится автоматически. Разница стран не мешает входу.'
   q('.pw-check').setAttribute('role','status')
   q('#pw-verify').textContent='Проверить ещё раз'
   q('.pw-confirm span').textContent='Подтверждаю создание профиля с этим именем и назначенным маршрутом.'
  }
  if(!status.creation){
   q('.pw-head h2').textContent='Настройка текущего профиля'
   q('.pw-head p').textContent='Подтвердите текущий профиль. Существующие рабочие профили и история остаются на месте.'
   q('.pw-confirm span').textContent='Подтверждаю параметры текущего профиля и назначенное сервером подключение.'
  }
  const manual=status.manualSelection===true
  if(manual){
   q('[data-pw-step="3"] h3').textContent='Выберите прокси'
   q('[data-pw-step="3"] p').textContent='Сервер показывает доступные маршруты. На следующем шаге проверим связь и сравним внешние IP обоих профилей.'
   q('.pw-check').setAttribute('role','status')
   q('#pw-route-options').textContent='Можно вернуться и изменить выбор до подтверждения. Прямой выход заблокирован.'
   routes.setAttribute('role','radiogroup')
   routes.setAttribute('aria-label','Разрешённые прокси')
  }
  const appearance=mountProfileAppearance(q('[data-pw-step="1"]'),{identity:status.identity??null}),checkNodes={indicator,title,info}
  const providers=mountProviderOnboarding(q('[data-pw-step="1"]'),q('#pw-environment'),{environment:status.environment,desired:status.desiredProvider,onChange:()=>{confirm.checked=false;update()},refresh:async()=>{const r=await api('status',{});return r?.required===true?r.environment:null}})
  const available=s=>Array.isArray(s?.assigned)?s.assigned.filter(x=>x?.status==='assigned'&&typeof x.id==='string'&&typeof x.region==='string'):[]
  let assigned=available(status),candidates=[],choice='',recovering=false,recoveryNeeded=status.recoveryRequired==='occupied-secondary'
  let committing=false,selected=assigned[0]?.id||'',step=1,proof=null,busy=false,closed=false,resolveDone,routeHealth=status.routeHealth,observation=status.connection||{status:'unknown'}
  const initialProof={...status.connection,...status.proof};if(canCompleteConnection(initialProof,assigned[0]?.country))proof=initialProof
  const done=new Promise(resolve=>resolveDone=resolve)
  const tell=(text='')=>{msg.textContent=text}
  function validName(){return !!name.value.trim()&&name.value.trim().length<=60&&!/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(name.value)}
  function selectedRoute(){return assigned.find(x=>x.id===selected)}
  function proofReady(){const h=routeHealth?.status&&routeHealth.status!=='unknown'?routeHealth:selectedRoute()?.providerHealth;const a=selectedRoute(),flex=a?.regionPolicy==='flexible'&&a.connectionVerified===true,advisory=status.regionAdvisory===true&&proof?.regionAdvisory===true&&proof?.ok===true;return h?.status!=='auth_required'&&(flex||advisory||h?.status!=='region_mismatch')&&(!proof||proof.regionPolicy!=='flexible'||flex)&&canCompleteConnection(proof,a?.country)}
  function paintFacts(){const a=selectedRoute(),h=routeHealth?.status&&routeHealth.status!=='unknown'?routeHealth:a?.providerHealth;paintRouteFacts(q('#pw-route-facts'),{health:h,assigned:a,observation})}
  function paintCheck(result){observation=result||{status:'unknown'};paintConnection(checkNodes,observation);paintFacts()}

  const intro=q('.pw-head p').textContent
  let lastStep=0
  function update(){
   dialog.dataset.step=step
   dialog.dataset.busy=String(busy)
   dialog.querySelector('.pw-body').setAttribute('aria-busy',String(busy))
   appearance.setActive(step===1&&!closed)
   for(const node of dialog.querySelectorAll('[data-pw-step]'))node.hidden=Number(node.dataset.pwStep)!==step
   for(const node of dialog.querySelectorAll('[data-pw-progress]')){const n=Number(node.dataset.pwProgress);node.classList.toggle('current',n===step);node.classList.toggle('done',n<step);node.setAttribute('aria-current',n===step?'step':'false')}
   if(lastStep!==step){
    lastStep=step
    q('.pw-head p').textContent=[null,intro,'Проверьте, что уже установлено на компьютере.','Настройте подключение для этого профиля.',status.creation?'Проверьте параметры и подтвердите создание.':'Проверьте параметры текущего профиля.'][step]
    q('.pw-body').scrollTop=0
    const heading=step===1?name:q('[data-pw-step="'+step+'"] h3')
    if(step!==1)heading.tabIndex=-1
    if(dialog.open)heading.focus({preventScroll:true})
   }
   back.hidden=step===1;back.disabled=busy;q('.pw-close').disabled=committing;q('#pw-cancel').disabled=committing
   next.textContent=committing?'Сохраняем…':busy?'Проверяем…':step===4?(status.creation?'Создать профиль':'Подтвердить профиль'):step===3&&manual?'Проверить связь':'Продолжить'
   for(const input of routes.querySelectorAll('input'))input.disabled=busy
   retry.disabled=busy
   q('#pw-recover-existing').hidden=!(status.creation&&typeof requestRecovery==='function'&&recoveryNeeded&&step>=3)
   q('#pw-recover-existing').disabled=busy||committing
   next.disabled=busy||(step===1&&(!validName()||!providers.value()))||(step===3&&!(manual&&!recovering?choice:selected))||(step===4&&(!proofReady()||!confirm.checked))
   next.title=step===1&&!validName()?'Введите название профиля':step===1&&!providers.value()?'Выберите агента':''
   q('.po-provider-title').textContent=providers.value()?'Агент':'Выберите агента'
   verify.disabled=busy||!selected
   verify.textContent=observation.status==='unknown'?'Проверить связь':'Повторить проверку'
   q('#pw-support').hidden=!['unavailable','region-mismatch','expired','connected-region-unconfirmed'].includes(observation.status)
   if(status.creation){q('.pw-confirm span').textContent=selectedRoute()?.regionPolicy==='flexible'?'Подтверждаю создание отдельного профиля. Наблюдаемый регион может отличаться от заявленного или быть неизвестен; географические настройки не подменяются.':'Подтверждаю создание отдельного рабочего профиля с этим именем, образом и проверенным маршрутом.'}
   confirm.disabled=busy||!proofReady()
   if(!proofReady()&&proof){proof=null;confirm.checked=false;paintCheck({status:'expired'})}
   paintFacts()
   const chosen=candidates.find(x=>x.id===choice)
   q('#pw-summary').textContent=name.value.trim()+' / '+({codex:'Codex',claude:'Claude Code',antigravity:'Antigravity (\u0436\u0435\u043b\u0430\u0435\u043c\u044b\u0439, \u0432 \u043f\u043b\u0430\u043d\u0430\u0445)'}[providers.value()]||'')+' · '+(chosen?chosen.name+' · ':'')+(assigned.find(x=>x.id===selected)?countryPresentation(assigned.find(x=>x.id===selected).country,assigned.find(x=>x.id===selected).region).name:'Регион недоступен')
  }
  const retry=q('#pw-retry')
  function paintRoutes(problem){
   routes.replaceChildren()
   retry.hidden=!status.creation;retry.textContent='Повторить проверку назначения'
   if(manual){
    retry.textContent=recovering?'Повторить восстановление':'Обновить список'
    q('#pw-route-options').textContent=recovering?'Восстанавливаем незавершённое назначение. Ещё раз проверьте соединение и подтвердите создание.':'Можно вернуться и изменить выбор до подтверждения. Прямой выход заблокирован.'
    if(!recovering){
     for(const item of candidates){
      const label=document.createElement('label'),input=document.createElement('input')
      label.className='pw-route pw-choice'
      input.type='radio';input.name='pw-choice';input.value=item.id;input.checked=item.id===choice
      const detail=document.createElement('div'),strong=document.createElement('strong'),small=document.createElement('small')
      strong.textContent=item.name
      small.textContent=countryPresentation(item.country).name+' · '+item.protocol.toUpperCase()
      detail.append(strong,small)
      label.append(input,regionFlag(item.country),detail)
      routes.append(label)
      input.onchange=()=>{
       choice=item.id;proof=null;selected='';assigned=[];confirm.checked=false;tell();paintCheck({status:'unknown'});update()
      }
     }
     if(!candidates.length){
      const empty=document.createElement('div')
      empty.className='pw-route pw-reserve';empty.textContent=problem||'Свободных прокси пока нет.'
      routes.append(empty)
     }
     return
    }
   }
   for(const entry of assigned){
   const label=document.createElement('label');label.className='pw-route'
   const input=document.createElement('input');input.type='radio';input.name='pw-route';input.value=entry.id;input.checked=entry.id===selected
   const detail=document.createElement('div'),strong=document.createElement('strong'),small=document.createElement('small'),badge=document.createElement('span')
   const country=countryPresentation(entry.country,entry.region),flag=regionFlag(entry.regionPolicy==='flexible'&&entry.geoStatus!=='verified'?null:country.code)
   strong.textContent=entry.regionPolicy==='flexible'&&entry.geoStatus!=='verified'?'Заявлено: '+country.name+' · Регион не подтверждён':country.name;small.textContent='Маршрут '+(entry.number===2?'2':'1')+' · '+(['http','https'].includes(entry.protocol)?entry.protocol.toUpperCase()+' · ':'')+'прямой выход заблокирован';badge.className='pw-tag';badge.textContent=entry.regionPolicy==='flexible'?'Регион информационный':status.creation?'Предложен сервером':'Назначен сервером'
   const health=document.createElement('small');health.className='pw-provider-health';health.textContent='Статус провайдера: '+providerHealthPresentation(entry.providerHealth).name;detail.append(strong,small,health);label.append(input);if(flag)label.append(flag);label.append(detail,badge);routes.append(label)
   input.onchange=()=>{selected=input.value;proof=null;confirm.checked=false;paintCheck({status:'unknown'});update()}
  }
  if(!assigned.length){const unavailable=document.createElement('div');unavailable.className='pw-route pw-reserve';unavailable.textContent=problem||'Сервер не подтвердил доступный прокси. Повторите проверку или обратитесь к администратору.';routes.append(unavailable);const health=document.createElement('small');health.className='pw-provider-health';health.textContent='Статус провайдера: '+providerHealthPresentation(routeHealth).name;routes.append(health)}
  }
  async function loadRoutes(offer=false){
   if(closed||busy)return
   busy=true;proof=null;selected='';assigned=[];routeHealth=null;recoveryNeeded=false;confirm.checked=false
   if(!offer){choice='';candidates=[]}
   retry.hidden=true;routes.textContent=offer?'Запрашиваем выбранный маршрут…':manual?'Проверяем доступные прокси…':'Запрашиваем второй маршрут у сервера подписок…'
   paintCheck({status:'unknown'});tell();update()
   try{
    const result=await (offer?api('select',{candidateId:choice}):api('routes',{}))
    if(closed)return
    candidates=Array.isArray(result?.candidates)?result.candidates:[]
    recovering=result?.recovering===true;recoveryNeeded=result?.recoveryRequired==='occupied-secondary'
    if(offer&&result?.selectedCandidate!==choice){
     choice='';tell(result?.routeError||'Маршрут не подтверждён. Обновите список.')
     paintRoutes(result?.routeError);return
    }
    assigned=available(result);routeHealth=result?.routeHealth;selected=assigned[0]?.id||'';paintRoutes(result?.routeError)
   }catch{if(!closed)paintRoutes('Не получилось проверить назначение. Повторите попытку или откройте мастер заново.')}
   finally{if(!closed){busy=false;update()}}
  }
  retry.onclick=()=>loadRoutes()
  q('#pw-recover-existing').onclick=()=>{if(status.creation&&recoveryNeeded&&typeof requestRecovery==='function'&&!busy&&!committing){requestRecovery();finish(false)}}
  paintRoutes(status.routeError)
  function finish(ok){
   if(closed)return;closed=true;appearance.dispose();providers.dispose();clearInterval(timer);if(dialog.open)dialog.close();dialog.remove();dialog=null;resolveDone(ok)
  }
  q('.pw-close').onclick=q('#pw-cancel').onclick=()=>{if(!committing)finish(false)};dialog.addEventListener('cancel',e=>{e.preventDefault();if(!committing)finish(false)})
  name.oninput=()=>{confirm.checked=false;tell();update()};confirm.onchange=update
  back.onclick=async()=>{
   if(busy)return
   step=Math.max(1,step-1);confirm.checked=false;tell();update()
   if(step===3&&manual&&(!selected||recovering))await loadRoutes()
   dialog?.scrollTo(0,0)
  }
  verify.onclick=async()=>{
   if(busy||!selected)return
   busy=true;proof=null;confirm.checked=false;tell();paintCheck({status:'checking'});update()
   try{
    const result=await api('verify',{slotId:selected})
    if(closed)return
    if(result?.status==='expired'&&manual){
     selected='';paintCheck(result);tell('Срок предложения истёк. Вернитесь к списку и выберите прокси заново.')
    }else if(canCompleteConnection(result,selectedRoute()?.country)){proof=result;if(proofReady())paintCheck(result);else{proof=null;paintCheck({ok:false,status:'unavailable',message:'Статус провайдера не подтверждён. Повторите проверку назначения.'})}}
    else paintCheck({...result,ok:false,status:result?.status==='region-mismatch'?'region-mismatch':'unavailable'})
   }catch{if(!closed)paintCheck({ok:false,status:'unavailable',message:'Проверка недоступна. Повторите её или обратитесь к администратору.'})}
   finally{if(!closed){busy=false;update()}}
  }
  next.onclick=async()=>{
   if(busy)return
   if(step<4){
    if(step===1&&(!validName()||!providers.value()))return
    if(step===3&&manual&&!recovering){
     if(!choice)return
     await loadRoutes(true)
     if(closed)return
    }
    if(step===3&&!selected)return
    step++;tell();update();dialog.scrollTo(0,0)
    if(step===3&&status.creation)await loadRoutes()
    if(step===4&&(status.regionAdvisory||manual)&&!proofReady())await verify.onclick()
    return
   }
   if(!confirm.checked||!proofReady())return update()
   committing=true;busy=true;update();tell()
   try{const r=await api('complete',{slotId:selected,proofId:proof.proofId,name:name.value.trim(),identity:appearance.value(),provider:providers.value(),confirmed:true,acceptRegionWarning:(selectedRoute()?.regionPolicy==='flexible'||proof?.regionWarning===true)&&confirm.checked});if(closed)return;if(r?.ok!==true||r.required!==false)throw Error('Настройка не завершена. Повторите попытку.');finish(true)}
   catch(e){committing=false;if(!closed){
    proof=null;confirm.checked=false;paintCheck({ok:false,status:'unavailable',message:'Не удалось подтвердить сохранение. Проверьте список профилей перед повторной попыткой.'})
    tell('Сохранение не подтверждено. Для продолжения проверьте маршрут ещё раз.')
    try{const fresh=await api('status',{});if(!closed&&fresh?.required===true){routeHealth=fresh.routeHealth;recoveryNeeded=fresh.recoveryRequired==='occupied-secondary'
     if(manual){
      selected='';choice='';assigned=[];candidates=[];recovering=fresh.recovering===true
      step=3;paintRoutes(fresh.routeError);tell(fresh.routeError||'Обновите список и повторите выбор.')
      return
     }
     paintCheck(fresh.connection?.ok===false?fresh.connection:{ok:false,status:'unavailable',message:'Проверка маршрута не подтверждена.'})}}catch{}
   }}
   finally{if(!closed){busy=false;update()}}
  }
  const timer=setInterval(()=>{if(!closed&&step===4)update()},1000)
  paintCheck(proof||status.connection||{status:'unknown'});update();dialog.showModal();(providers.value()?name:q('.po-provider-choice')).focus({preventScroll:true});return done
 }
 return {run}
}

// Both profile management entry points use the same four-step wizard.
export async function runNewProfileOnboarding(api,{onRecovery}={}){
 const status=await api('create:start',{})
 if(status?.required!==true||typeof status.draftId!=='string')throw Error('Настройка нового профиля недоступна.')
 const map=(op,args)=>api('create:'+op,{...args,draftId:status.draftId})
 let recovery=false,result=false
 try{result=await createProOnboarding(map,{requestRecovery:typeof onRecovery==='function'?()=>{recovery=true}:undefined}).run(status)}
 finally{await map('cancel',{}).catch(()=>{})}
 // Only after closing the new-profile wizard and cancelling its own offer.
 if(recovery)await onRecovery()
 return result
}
