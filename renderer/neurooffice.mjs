// Explicit test-only mode. The protected browser is a separate real Chromium window.
// The right panel deliberately remains offline: no external iframe or fake site.
import './neurooffice.css'
export function mountNeuroOffice({$,api,call,root,openArtifact,showRight,hideRight,notify,enabled}){
 const panel=$('neuroOfficePanel')
 if(!enabled||!panel)return null
 let active=false,visible=true,epoch=0,lastRoot='',busy=false,polling=false
 const status=$('neuroOfficeStatus'),tabs=$('neuroOfficeTabs'),artifacts=$('neuroOfficeArtifacts')
 let modeState={},browserState=null
 const badge=document.createElement('span');badge.className='neuro-browser-indicator';badge.setAttribute('aria-live','polite')
 const external=document.createElement('small');external.className='neuro-external-hint';external.textContent='Отдельное защищённое окно · локальное превью остаётся изолированным'
 const head=panel.querySelector('.neuro-head');head?.insertBefore(badge,head.querySelector('.grow'))
 tabs.before(external)
 const buttons=[...tabs.querySelectorAll('button[data-neuro-tab]')]
 for(const b of buttons){
  const name=b.dataset.neuroTab==='youtube'?'YouTube':'GitHub'
  const title=document.createElement('span');title.className='neuro-tab-name';title.textContent=name+' ↗'
  const action=document.createElement('small');action.className='neuro-tab-action'
  b.replaceChildren(title,action)
 }
 function render(){
  const key=modeState.page==='youtube'?'youtube':'github'
  const running=browserState?.running===true,paused=running&&browserState?.paused===true
  const browserKnown=browserState&&typeof browserState.running==='boolean'
  badge.dataset.state=paused?'paused':running?'running':browserKnown?'closed':'unknown'
  badge.textContent=paused?'На паузе':running?'Окно открыто':browserKnown?'Окно закрыто':'Не проверено'
  for(const b of buttons){
   const on=b.dataset.neuroTab===key
   const opened=running&&(b.dataset.neuroTab==='youtube'?modeState.youtubeOpened:modeState.githubOpened)
   const action=paused?'На паузе':opened?'Вернуться в окно':'Открыть окно'
   b.setAttribute('aria-selected',String(on));b.classList.toggle('active',on);b.disabled=busy||paused
   b.querySelector('.neuro-tab-action').textContent=action
   b.setAttribute('aria-label',(b.dataset.neuroTab==='youtube'?'YouTube':'GitHub')+' · '+action)
  }
  $('neuroOfficeYoutubeHint').hidden=!!(running&&modeState.youtubeOpened)
  if(busy||modeState.loading)status.textContent='Открываем защищённый браузер…'
  else if(modeState.error)status.textContent=modeState.error
  else if(paused)status.textContent='Сеть браузера приостановлена. Возобновите её в разделе «Браузер».'
  else if(running&&(key==='youtube'?modeState.youtubeOpened:modeState.githubOpened))status.textContent='Вкладка открыта в отдельном защищённом Chromium. Авторизуйтесь там при необходимости.'
  else if(browserKnown&&!running)status.textContent='Окно защищённого браузера закрыто. Нажмите вкладку, чтобы открыть заново.'
  else status.textContent='Нажмите вкладку, чтобы открыть страницу в защищённом браузере.'
 }
 const sync=()=>{panel.hidden=!active||!visible;if(active)render()}
 const setStatus=(s={})=>{if(active){modeState=s;render()}}
 async function refreshBrowser(stamp=epoch){
  if(!active||!visible||polling)return
  polling=true
  try{
   const s=await api.browser('status')
   if(active&&stamp===epoch&&typeof s?.running==='boolean'){browserState={running:s.running,paused:s.paused===true};render()}
  }catch{if(active&&stamp===epoch){browserState=null;render()}}
  finally{polling=false}
 }
 const timer=setInterval(()=>{if(active&&visible&&!busy)refreshBrowser()},4500)
 function localName(p){return String(p||'').replaceAll('\\','/').replace(/\/$/,'').split('/').pop()||'Не выбран'}
 async function refresh(){
  if(!active)return
  const p=root();lastRoot=p;$('neuroOfficeProject').textContent=localName(p);artifacts.replaceChildren()
  const matches=/neurooffice|нейроофис/i.test(localName(p))
  if(!matches){$('neuroOfficeLocal').textContent='Выберите локальный проект NeuroOffice через обычное управление проектами. Синхронизация не запускается автоматически.';return}
  $('neuroOfficeLocal').textContent='Проверяем файлы выбранного проекта…'
  try{
   const data=await call('index')
   if(!active||root()!==p)return
   const files=(Array.isArray(data?.files)?data.files:[]).filter(x=>typeof x==='string'&&(/\.mp4$/i.test(x)||(/\.md$/i.test(x)&&/(episode|series|script|cast|эпизод|сери[яи]|сценар)/i.test(x)))).slice(0,12)
   $('neuroOfficeLocal').textContent=files.length?'Локальные материалы выбранного проекта'+(data.partial?' · список частичный':''):'Подходящих локальных файлов не найдено.'
   for(const rel of files){const b=document.createElement('button');b.type='button';b.textContent=rel;b.title=rel;b.onclick=()=>{if(active&&root()===p)openArtifact(rel)};artifacts.append(b)}
  }catch{if(active&&root()===p)$('neuroOfficeLocal').textContent='Локальный список файлов недоступен.'}
 }
 async function command(op){
  const stamp=++epoch;busy=true;modeState={...modeState,page:op==='youtube'?'youtube':'github',error:''};sync()
  try{const s=await api.browser('neurooffice:'+op);if(active&&stamp===epoch)setStatus(s)}
  catch{if(active&&stamp===epoch)setStatus({page:op,error:'Не удалось открыть защищённый браузер.'})}
  finally{if(stamp===epoch){busy=false;sync();refreshBrowser(stamp)}}
 }
 function leave(send=true){if(!active)return;epoch++;active=false;busy=false;modeState={};browserState=null;sync();if(send)api.browser('neurooffice:leave').catch(()=>{})}
 // Only a new mode chosen deliberately opens GitHub; chat focus/recovery is local-only.
 async function select(selected,{openBrowser=false}={}){
  if(!selected){leave();return}
  if(active){if(root()!==lastRoot)refresh();return}
  active=true;visible=true;sync();showRight();sync();refresh()
  if(openBrowser)await command('enter')
  else{
   const stamp=++epoch;busy=true;sync()
   try{const s=await api.browser('neurooffice:activate');if(active&&stamp===epoch)setStatus(s)}
   catch{if(active&&stamp===epoch)setStatus({page:'github',error:'Внутренний режим недоступен.'})}
   finally{if(stamp===epoch){busy=false;sync();refreshBrowser(stamp)}}
  }
 }
 $('neuroOfficeLeave').onclick=()=>hideRight?.()
 for(const b of tabs.querySelectorAll('button[data-neuro-tab]'))b.onclick=()=>{if(active&&!busy)command(b.dataset.neuroTab)}
 $('neuroOfficeRefresh').onclick=refresh
 let observed=$('activeProject')
 if(observed)new MutationObserver(()=>{if(active&&root()!==lastRoot)refresh()}).observe(observed,{childList:true,subtree:true,characterData:true})
 api.event(e=>{if(e?.kind==='locked')leave(false)})
 window.addEventListener('pagehide',()=>{clearInterval(timer);leave(false)},{once:true})
 sync()
 return {onView:(id,paired)=>{visible=!!paired&&id!=='browser';sync();if(active&&visible&&!busy)refreshBrowser()},select,leave,refresh}
}

