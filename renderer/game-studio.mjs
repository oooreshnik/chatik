// Reference-first Game Studio UI. It builds a text brief only; no tool/engine launch.
const names={godot:'Godot',unreal:'Unreal Engine',unity:'Unity',unknown:'Не определён',mixed:'Несколько движков'}
const scopeOf=c=>JSON.stringify([c?.profileId||c?.profile||'',c?.projectId||'',c?.root||'',c?.chatId||c?.chat||''])
const engIds=['godot','unreal','unity']
const make=(tag,cls='',text='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n}
const button=(text,action,cls='')=>{const b=make('button',cls,text);b.type='button';b.onclick=action;return b}
const limited=(v,max=100)=>typeof v==='string'?v.slice(0,max):''
function safeList(v,max=40){return Array.isArray(v)?v.filter(x=>x&&typeof x==='object').slice(0,max):[]}
export function gameStudioBrief(data,{engine,roles=[],goal=''}){
 if(!engIds.includes(engine)||!goal.trim())return ''
 const phase=safeList(data?.phases),selected=safeList(data?.roles).filter(r=>roles.includes(r.id))
 return ['Game Studio · план игрового проекта','Движок: '+names[engine]+(data?.project?.status==='detected'?' (существующий проект)':' (предварительный выбор; сначала проверить совместимость)'),'Цель: '+goal.trim().slice(0,2000),
  'Роли: '+selected.map(x=>limited(x.title)).join(', '),
  'Порядок и критерии: '+phase.map(x=>limited(x.title)+': '+limited(x.gate,280)).join(' → '),
  'Сначала согласуй один играемый вертикальный прототип. Используй только действительно подключённые навыки текущего профиля. Каталог внешних инструментов — справка, а не установка или разрешение запускать. Blender, rig, motion и импорт ассетов — отдельно проверить права, масштаб, экспорт и совместимость. Не мигрируй движок и не устанавливай/запускай сторонние инструменты без отдельного согласия.'].join('\n')
}
function mascot(){
 const n=make('div','gs-knight');n.setAttribute('aria-hidden','true')
 const shield=make('div','gs-shield'),visor=make('div','gs-visor'),eyeA=make('span'),eyeB=make('span'),crest=make('div','gs-crest'),spark=make('div','gs-spark','✦')
 visor.append(eyeA,eyeB);shield.append(crest,visor);n.append(spark,shield);return n
}
export function mountGameStudio({host,call,notify=()=>{},allowed=()=>true,context=()=>({}),onUsePlan=null}){
 if(!host)return null
 const section=make('section','gs-studio'),hero=make('header','gs-hero'),copy=make('div','gs-copy'),kicker=make('small','gs-kicker','ТВОРЧЕСКАЯ СРЕДА · GAME STUDIO'),title=make('h2','','Мастерская игр'),sub=make('p','','От концепции к играемому прототипу.'),badge=make('span','gs-status','Не проверено')
 copy.append(kicker,title,sub,badge);hero.append(mascot(),copy)
 const disclosure=make('details','gs-disclosure'),body=make('div','gs-body'),summary=make('div','gs-heading'),hint=make('p','gs-hint'),refreshBtn=button('Проверить проект',()=>refresh(),'gs-secondary')
 summary.append(make('strong','','Движок и проект'),refreshBtn);const engines=make('div','gs-engines');engines.setAttribute('role','group');engines.setAttribute('aria-label','Выбор движка')
 const roleHead=make('strong','','Команда проекта'),roleList=make('div','gs-roles'),phases=make('div','gs-phases')
 const toolbox=make('details','gs-tools'),catalog=make('div','gs-catalog');toolbox.append(make('summary','','Библиотека инструментов · только справка'),catalog)
 const skillBox=make('details','gs-skills'),skillItems=make('div');skillBox.append(make('summary','','Навыки текущего профиля'),skillItems)
 const goalLabel=make('label','gs-goal','Что создаём?'),goal=make('textarea');goal.rows=2;goal.maxLength=2000;goal.placeholder='Например: атмосферная 3D-игра с одной механикой…';goal.setAttribute('aria-label','Цель игрового проекта');goalLabel.append(goal)
 const plan=make('textarea','gs-plan');plan.readOnly=true;plan.rows=6;plan.hidden=true;plan.setAttribute('aria-label','Текст плана игры')
 const footer=make('footer','gs-footer'),copyPlan=button('Сформировать план',()=>draft(),'gs-primary'),use=button('Вставить в поле запроса',()=>insert(),'gs-secondary')
 use.hidden=true;footer.append(copyPlan,use);body.append(summary,hint,engines,goalLabel,roleHead,roleList,make('strong','','Этапы и контрольные точки'),phases,skillBox,toolbox,footer,plan)
 disclosure.open=true;disclosure.append(make('summary','','Настроить мастерскую'),body);section.append(hero,disclosure);host.replaceChildren(section);host.hidden=true
 let active=false,epoch=0,key='',data=null,chosen='',picked=new Set(),pending=false
 function reset(){data=null;chosen='';picked=new Set();goal.value='';plan.value='';plan.hidden=true;use.hidden=true}
 function invalidatePlan(){plan.value='';plan.hidden=true;use.hidden=true}
 function draw(){
  host.hidden=!active||!allowed()
  if(host.hidden)return
  const p=data?.project,detected=p?.status==='detected'&&engIds.includes(p.engine)
  badge.dataset.state=pending?'busy':detected?'ready':'unknown'
  badge.textContent=pending?'Проверяем…':detected?'Определён: '+names[p.engine]:data?'Выберите движок':'Состояние не подтверждено'
  hint.textContent=detected?'Распознан: '+(Array.isArray(p.markers)?p.markers.slice(0,8).map(x=>limited(x,120)).join(', '):names[p.engine])+'. Никакой миграции.':p?.engine==='mixed'?'Обнаружены признаки нескольких движков. Выберите для плана; перед работой необходимо подтвердить нужный проект.':data?'Для нового проекта выберите Godot или Unreal. Unity только для существующего Unity-проекта.':'Сначала проверьте текущий проект. Движок не устанавливается и не запускается.'
  refreshBtn.disabled=pending;engines.replaceChildren()
  for(const [id,caption,description] of [['godot','Godot','Лёгкий 2D / 3D'],['unreal','Unreal Engine','Масштабные 3D-сцены'],['unity','Unity','Существующий Unity-проект']]){
   const b=button('',()=>{chosen=id;invalidatePlan();draw()},'gs-engine');b.dataset.engine=id;b.setAttribute('aria-pressed',String(chosen===id));b.append(make('strong','',caption),make('small','',description));b.disabled=!data||(detected&&id!==p.engine)||(id==='unity'&&p?.engine!=='unity');engines.append(b)
  }
  roleList.replaceChildren();for(const r of safeList(data?.roles)){
   const l=make('label','gs-role'),check=make('input');check.type='checkbox';check.checked=picked.has(r.id);check.onchange=()=>{check.checked?picked.add(r.id):picked.delete(r.id);invalidatePlan();copyPlan.disabled=!goal.value.trim()||!chosen||!picked.size}
   const tx=make('span');tx.append(make('strong','',limited(r.title)),make('small','',safeList(data.phases).find(x=>x.id===r.phase)?.title||'Роль проекта'));l.append(check,tx);roleList.append(l)
  }
  phases.replaceChildren();safeList(data?.phases).forEach((p,i)=>{const x=make('div','gs-phase');x.append(make('b','',String(i+1)),make('div'));x.lastChild.append(make('strong','',limited(p.title)),make('small','',limited(p.gate,320)));phases.append(x)})
  skillItems.replaceChildren();for(const s of safeList(data?.installedSkills)){const x=make('div','gs-skill');x.append(make('span','',limited(s.title)),make('small','',s.active===true?'Активен в этом профиле':'Не активен'));skillItems.append(x)}
  if(!skillItems.children.length)skillItems.append(make('p','gs-hint','Активные игровые навыки не подтверждены.'))
  catalog.replaceChildren();for(const t of safeList(data?.catalog)){
   const compatible=chosen&&Array.isArray(t.engines)?t.engines.includes(chosen):null,card=make('article','gs-tool')
   card.append(make('strong','',limited(t.title)),make('small','gs-tool-state',compatible===false?'Каталог · не для выбранного движка':'Каталог · не установлено этой проверкой'),make('p','',limited(t.note,320)))
   if(/^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(t.url||'')){const url=make('code','gs-url',t.url);url.title='Справочный URL';card.append(url)}
   catalog.append(card)
  }
  copyPlan.disabled=!data||!chosen||!goal.value.trim()||!picked.size
 }
 async function refresh(){
  if(!active||!allowed()||pending)return
  const stamp=++epoch,scope=scopeOf(context())
  pending=true;draw()
  try{
   const next=await call('game-studio:state',{root:context().root})
   if(stamp!==epoch||!active||!allowed()||scope!==scopeOf(context()))return
   if(next?.studio!=='game-studio'||next.version!==1||!next.project)throw Error('Game Studio недоступна')
   data=next
   if(next.project.status==='detected'&&engIds.includes(next.project.engine))chosen=next.project.engine
   else if(!['godot','unreal'].includes(chosen))chosen=''
   if(!picked.size)picked=new Set(safeList(data.roles).filter(r=>['director','gameplay','qa'].includes(r.id)).map(r=>r.id))
   invalidatePlan()
  }catch{if(stamp===epoch){data=null;chosen='';notify('Не удалось получить состояние игровой мастерской.');invalidatePlan()}}
  finally{if(stamp===epoch){pending=false;draw()}}
 }
 function draft(){
  if(!active||!allowed()||scopeOf(context())!==key)return
  const text=gameStudioBrief(data,{engine:chosen,roles:[...picked],goal:goal.value});if(!text)return
  plan.value=text;plan.hidden=false;use.hidden=!onUsePlan;plan.focus();plan.select()
 }
 function insert(){
  if(!plan.value||!active||!allowed()||scopeOf(context())!==key)return
  Promise.resolve(onUsePlan?.(plan.value)).then(ok=>{if(ok!==false&&active&&allowed()&&scopeOf(context())===key){use.hidden=true;disclosure.open=false}}).catch(()=>notify('Не удалось вставить план.'))
 }
 goal.oninput=()=>{invalidatePlan();copyPlan.disabled=!data||!chosen||!goal.value.trim()||!picked.size}
 function select(value){
  const next=scopeOf(context()),changed=next!==key,nextActive=!!value
  if(!changed&&nextActive===active){host.hidden=!active||!allowed();return}
  if(changed||!nextActive){++epoch;pending=false;reset();disclosure.open=true}
  key=next;active=nextActive;draw()
  if(active&&allowed()&&(!data||changed))void refresh()
 }
 return {select,refresh,clear(){select(false)},section}
}
