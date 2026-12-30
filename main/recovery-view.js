'use strict'
// Explicitly persist a UI selection, not an instruction to reopen remote
// websites or launch another profile/task. Use encrypted profile workspace.
const {pathRef}=require('./task-recovery')
const PAGES=new Set(['code','editor','browser','preview'])
const MODES=new Set(require('./mode-catalog').publicCatalog().modes.map(m=>m.id))
function saveView(v,ctx,validateFile=()=>false){
 if(!v||!ctx||v.profile!==ctx.profile||v.projectId!==ctx.projectId||v.root!==ctx.root||v.chatId!==ctx.chatId)throw Error('Контекст окна изменился.')
 const workMode=MODES.has(ctx.workMode)?ctx.workMode:'code'
 if(v.workMode&&v.workMode!==workMode)throw Error('Режим чата изменился.')
 const tabs=[...new Set(Array.isArray(v.tabs)?v.tabs.filter(f=>pathRef(f)&&validateFile(ctx.root,f)).slice(0,20):[])]
 const selectedFile=pathRef(v.selectedFile)&&tabs.includes(v.selectedFile)?v.selectedFile:null
 const draft=typeof v.draft==='string'?v.draft.slice(0,100000):''
 const attachments=[...new Set(Array.isArray(v.attachments)?v.attachments.filter(f=>pathRef(f)&&validateFile(ctx.root,f)).slice(0,8):[])]
 return {version:1,profile:ctx.profile,projectId:ctx.projectId,root:ctx.root,chatId:ctx.chatId||null,workMode,
  page:PAGES.has(v.page)?v.page:'code',tabs,selectedFile,
  layout:{together:v.layout?.together===true,sidebarCollapsed:v.layout?.sidebarCollapsed===true,previewOpen:v.layout?.previewOpen===true,split:Math.max(32,Math.min(62,Number(v.layout?.split)||43))},
  draft,attachments,updatedAt:Date.now()}
}
function restoreView(saved,{profile,projects,chats,availableRoot,validateFile}){
 if(saved?.version!==1||saved.profile!==profile)return {ok:false,reason:'Другой профиль или версия состояния.'}
 const p=Array.isArray(projects)?projects.find(x=>x.id===saved.projectId&&x.root===saved.root&&x.status==='active'):null
 if(!p||!availableRoot?.(p.root))return {ok:false,reason:'Исходный проект недоступен. Выберите папку вручную.'}
 const c=saved.chatId?chats?.find(x=>x.id===saved.chatId&&x.root===p.root&&x.projectId===p.id):null
 if(saved.chatId&&!c)return {ok:false,reason:'Исходный чат не найден. История не изменена.'}
 const ctx={profile,projectId:p.id,root:p.root,chatId:c?.id||null,workMode:c?.workMode||'code'}
 // Browser page always restores text mode, not external URL/navigation.
 const raw={...saved,chatId:ctx.chatId,workMode:ctx.workMode,page:saved.page==='browser'?'code':saved.page}
 return {ok:true,view:saveView(raw,ctx,validateFile),autoSend:false,autoOpenExternal:false,autoLaunchProfile:false}
}
module.exports={saveView,restoreView}
