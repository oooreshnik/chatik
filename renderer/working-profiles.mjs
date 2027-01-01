// Explicit profile actions. No account credentials or secrets are shown.
import {mountProfileIdentity,mascotMark} from './profile-identity.mjs'
import {runNewProfileOnboarding} from './pro-onboarding.mjs'
export function workingProfilesUI({call,notify,error,decide,getState,onName=()=>{},onProfile=()=>{},onboarding,beforeCreate=async()=>true}){
 const el=(tag,cls='',text='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;return e}
 const button=(text,action,cls='')=>{const b=el('button',cls,text);b.type='button';b.onclick=async()=>{b.disabled=true;try{await action()}catch(e){notify(error(e))}finally{if(b.isConnected)b.disabled=false}};return b}
 let modal
 const editor=mountProfileIdentity({call,notify,getState:async()=>({...await call('list',{}),plan:'pro'}),onSaved:profile=>onProfile(profile),onClosed:()=>open().catch(e=>notify(error(e)))})
 async function create(){if(!onboarding)throw Error('Настройка профиля недоступна.');modal?.close();if(!await beforeCreate())return false;const ok=await runNewProfileOnboarding(onboarding,{onRecovery:()=>open({recovery:true})});if(ok)notify('Рабочий профиль создан. Вход в его аккаунт выполняется отдельно.');return ok}
 async function edit(profile=null){modal?.close();try{if(!profile){await create();if(!modal?.open)await open();return}await editor.openEditor({profile})}catch(e){notify(error(e));await open()}}
 async function open({recovery=false}={}){
  if(modal?.isConnected)modal.remove()
  const data=await call('list',{})
  const currentProfile=data.profiles.find(p=>p.current);if(currentProfile){onName(currentProfile.name);onProfile(currentProfile)}
  modal=el('dialog','working-profiles-dialog');const head=el('div','wp-head')
  head.append(el('h2','','Рабочие профили'),button('×',()=>modal.close()))
  modal.setAttribute('aria-label','Рабочие профили')
  head.lastChild.setAttribute('aria-label','Закрыть')
  modal.append(head,el('p','','Каждый профиль — отдельное окно и отдельная авторизация. Открытие окна не останавливает задачи в других профилях. Для работы требуется действующая подписка Чатик Pro.'))
  if(recovery)modal.append(el('p','wp-identity-note','Маршрут занят прежним профилем. Откройте его из списка; архивный профиль можно восстановить и открыть; его существующее назначение сохраняется. Если нужного профиля здесь нет, обратитесь к администратору для проверенного освобождения точного серверного маршрута. Новый профиль не создаётся автоматически.'))
  const list=el('div','wp-list')
  for(const p of data.profiles){
   const row=el('section','wp-item'),name=el('strong','',p.name+(p.current?' · текущий':''))
   if(p.identity)row.append(mascotMark(p.identity,{size:36}))
   row.append(name,el('small','',p.status==='archived'?'В архиве · данные сохранены':p.running?'Окно открыто':'Окно закрыто'))
   const actions=el('div','wp-actions')
   if(!p.current&&p.status==='active')actions.append(button(p.running?'Перейти к окну':'Открыть окно',async()=>{await call('open',{id:p.id});modal.close();notify('Окно существующего профиля открывается. Его данные и назначение не меняются.')}))
   if(data.manage){
    const rename=el('input');rename.value=p.name;rename.maxLength=60;rename.setAttribute('aria-label','Название профиля')
    actions.append(rename,button('Переименовать',async()=>{await call('rename',{id:p.id,name:rename.value});await open()}),button('Настроить образ',()=>edit(p)))
    if(p.id!=='primary'){
     if(p.status==='archived'){
      if(recovery)actions.append(button('Восстановить и открыть',async()=>{await call('restore',{id:p.id});await call('open',{id:p.id});modal.close();notify('Открывается восстановленный профиль. Новое назначение автоматически не создаётся.')}))
      else actions.append(button('Восстановить',async()=>{await call('restore',{id:p.id});await open()}))
     }
     else{const b=button('В архив',async()=>{if(!await decide('Архивировать профиль?',p.name+'\nДанные и аккаунты сохранятся. Архивирование не освобождает серверный маршрут. Чтобы освободить его, нужно проверенное действие администратора. Открытое окно необходимо закрыть самостоятельно.','Архивировать','replace'))return;await call('archive',{id:p.id});await open()});b.disabled=p.running;b.title=p.running?'Сначала закройте окно профиля':'';actions.append(b)}
    }
   }
   row.append(actions);list.append(row)
  }
  modal.append(list)
  if(data.manage&&data.profiles.length<data.limit){
   modal.append(button('＋ Создать профиль',()=>edit(),'wp-create'))
  }
  if(!data.manage)modal.append(el('p','','Создание, переименование, настройка образа и архивирование — в основном окне.'))
  else modal.append(el('small','wp-identity-note','Изменения образа применяются в окне профиля при возвращении к нему. Тема — сохранённый стартовый выбор; быстрая смена темы остаётся локальной.'))
  modal.append(el('small','','Архивирование скрывает профиль из активных; его серверное назначение, если оно есть, сохраняется до подтверждённого освобождения администратором.'))
  modal.append(el('small','','Рабочие папки, выбранные вручную в нескольких профилях, остаются общими файлами на диске. Для независимых изменений выберите отдельные копии.'))
  document.body.append(modal)
  const current=modal;modal.addEventListener('close',()=>current.remove(),{once:true});modal.showModal()
 }
 return {open,create}
}
