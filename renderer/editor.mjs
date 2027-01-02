import {preservePreviewLinks,navigationGuard} from './preview-links.mjs'
import {mountVisualFeedback} from './visual-feedback.mjs'
import './visual-feedback.css'
import MarkdownIt from 'markdown-it'
import {decide} from './controls.mjs'
import {localPreviewAddress,localPreviewHistory} from './preview-navigation.mjs'
import {EditorState,Compartment} from '@codemirror/state'
import {EditorView,lineNumbers,highlightActiveLine,highlightActiveLineGutter,keymap,drawSelection,highlightSpecialChars,placeholder} from '@codemirror/view'
import {history,defaultKeymap,historyKeymap,indentWithTab} from '@codemirror/commands'
import {bracketMatching,syntaxHighlighting,defaultHighlightStyle,foldGutter,foldKeymap,indentOnInput} from '@codemirror/language'
import {highlightSelectionMatches,gotoLine} from '@codemirror/search'
import {autocompletion,completionKeymap,closeBrackets,closeBracketsKeymap} from '@codemirror/autocomplete'
import {oneDark} from '@codemirror/theme-one-dark'
import {javascript} from '@codemirror/lang-javascript'
import {html} from '@codemirror/lang-html'
import {css} from '@codemirror/lang-css'
import {json} from '@codemirror/lang-json'
import {python} from '@codemirror/lang-python'
import {markdown} from '@codemirror/lang-markdown'
import {diffLines} from 'diff'
import createDOMPurify from 'dompurify'

// DOMPurify drops IDs like 'close', 'body' or 'title' that shadow browser
// properties. Give only these IDs inert aliases while handling a project in
// the host. Restore them inside the sandbox after explicit script consent.
const previewPurifier=createDOMPurify(window)
const idPrefix='chatik-'+crypto.randomUUID()+'-'
const formProperties=document.createElement('form')
previewPurifier.addHook('uponSanitizeAttribute',(_,attr)=>{
 if(attr.attrName!=='id')return
 const id=attr.attrValue
 if(/^[a-zA-Z_][\w-]{0,127}$/.test(id)&&(id in document||id in formProperties)){
  attr.attrValue=idPrefix+id
 }
})
const langs={
 js:['JavaScript',javascript],jsx:['JSX',()=>javascript({jsx:true})],ts:['TypeScript',()=>javascript({typescript:true})],
 tsx:['TSX',()=>javascript({jsx:true,typescript:true})],json:['JSON',json],html:['HTML',html],css:['CSS',css],py:['Python',python],md:['Markdown',markdown]
}
langs.mjs=langs.cjs=langs.js;langs.htm=langs.html
const base=s=>s.split('/').pop()
const local=s=>s.replaceAll('\\','/')
const attr=s=>s?.toLowerCase().split('.').pop()
export function createEditor({$,el,btn,icon,call,notify,view,treeOpen,root,attach,refresh,visualFeedback,quote}){
 const projects=new Map(),theme=new Compartment()
 const binary=f=>['video','image'].includes(f?.kind)
 let tabs=[],file=null,editor,request=0,panel='edit',timer,revision=0,searchId=0
 const defaultPreviewGuard=()=>true;let previewGuard=defaultPreviewGuard
 const colors=()=>document.body.dataset.theme==='dark'?oneDark:[syntaxHighlighting(defaultHighlightStyle)]
 const dirty=f=>!!f&&!binary(f)&&f.state.doc.toString()!==f.text
 const allDirty=()=>[...projects.values()].some(p=>p.tabs.some(dirty))
 function make(rel,data){
  const [label,syntax]=langs[attr(rel)]||['Текст',()=>[]]
  const f={...data,rel,label,scroll:0}
  f.state=EditorState.create({doc:data.text,extensions:[
   lineNumbers(),highlightActiveLineGutter(),highlightSpecialChars(),history(),foldGutter(),drawSelection(),
   EditorState.tabSize.of(2),indentOnInput(),bracketMatching(),closeBrackets(),autocompletion(),highlightActiveLine(),
   highlightSelectionMatches(),syntax(),theme.of(colors()),placeholder('Введите код…'),
   EditorView.contentAttributes.of({'aria-label':'Код файла',spellcheck:'false'}),
   keymap.of([...closeBracketsKeymap,...completionKeymap,...defaultKeymap,...historyKeymap,...foldKeymap,indentWithTab,{key:'Mod-g',run:gotoLine}]),
   EditorView.updateListener.of(u=>{
    if(u.view!==editor||file!==f)return
    f.state=u.state
    if(u.docChanged){drawDirty();if(panel==='split')preview();if(!$('findLine').hidden)find()}
    if(u.selectionSet||u.docChanged)status()
   })
  ]})
  return f
 }
 function status(){
  if(!file)return
  if(binary(file)){$('cursorPos').textContent='';$('fileMeta').textContent=file.kind==='image'?'Локальное изображение':'Локальное видео';$('toChat').textContent='В чат';return}
  const head=file.state.selection.main.head,line=file.state.doc.lineAt(head)
  $('cursorPos').textContent='Стр '+line.number+'  ·  Стл '+(head-line.from+1)
  $('fileMeta').textContent=file.label+'   ·   UTF-8   ·   '+file.eol.toUpperCase()
  $('toChat').textContent=file.state.selection.main.empty?'В чат':'Выделение в чат'
 }
 function drawDirty(){
  const changed=dirty(file)
  $('save').disabled=!changed||!!file?.saving
  $('save').textContent=changed?'Сохранить •':'Сохранить'
  for(const [i,t] of tabs.entries()){
   const item=$('fileTabs').children[i]
   if(item)item.classList.toggle('unsaved',dirty(t))
  }
  $('tabDot').hidden=!allDirty()
 }
 function redraw(){
  $('fileTabs').replaceChildren()
  for(const f of tabs){
   const wrap=el('div','fileTab'+(f===file?' active':''))
   const main=el('button','tabName')
   main.append(icon('FileCode2'),el('span','',tabs.some(t=>t!==f&&base(t.rel)===base(f.rel))?f.rel:base(f.rel)))
   main.title=f.rel;main.onclick=()=>activate(f)
   main.setAttribute('aria-pressed',String(f===file))
   const pin=btn('Pin',f.pinned?'Открепить вкладку':'Закрепить вкладку',()=>{
    f.pinned=!f.pinned
    tabs.sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned));redraw()
   })
   wrap.classList.toggle('pinned',!!f.pinned)
   pin.className='pinTab';pin.setAttribute('aria-pressed',String(!!f.pinned))
   wrap.draggable=true
   wrap.ondragstart=e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-nd-tab',String(tabs.indexOf(f)))}
   wrap.ondragover=e=>{if(e.dataTransfer.types.includes('application/x-nd-tab')){e.preventDefault();e.stopPropagation();wrap.classList.add('tabOver')}}
   wrap.ondragleave=()=>wrap.classList.remove('tabOver')
   wrap.ondrop=e=>{
    wrap.classList.remove('tabOver')
    if(!e.dataTransfer.types.includes('application/x-nd-tab'))return
    e.preventDefault();e.stopPropagation()
    const old=Number(e.dataTransfer.getData('application/x-nd-tab')),to=tabs.indexOf(f)
    if(!tabs[old]||old===to||!!tabs[old].pinned!==!!f.pinned)return
    tabs.splice(to,0,tabs.splice(old,1)[0]);redraw()
   }
   wrap.append(main,pin,btn('X','Закрыть '+f.rel,()=>close(f)))
   wrap.onauxclick=e=>{if(e.button===1)close(f)}
   $('fileTabs').append(wrap)
  }
  $('fileTabs').querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'})
  $('fileStrip').hidden=!tabs.length
  $('emptyEditor').hidden=!!file
  $('editArea').hidden=!file
  $('editorFoot').hidden=!file
  $('filename').textContent=file?base(file.rel):'Редактор'
  $('filename').title=file?.rel||''
  $('crumb').textContent=file?.rel||''
  for(const b of document.querySelectorAll('.entry'))b.classList.toggle('selected',b.title===file?.rel)
  for(const id of ['editMode','diffMode','previewMode','toChat','findFile','splitPreview','reloadFile'])$(id).disabled=!file||binary(file)&&!['previewMode','reloadFile'].includes(id)
  status();drawDirty()
 }
 function setTheme(){if(file&&editor)editor.dispatch({effects:theme.reconfigure(colors())})}
 function remember(){
  if(file&&editor){file.state=editor.state;file.scroll=editor.scrollDOM.scrollTop}
  const p=projects.get(root());if(p)p.current=file
 }
 function project(){
  ++request;++revision;siteTrust.clear();resetFrame()
  if(!projects.has(root()))projects.set(root(),{tabs:[],current:null})
  const p=projects.get(root())
  file=null;tabs=p.tabs;previewPath='';pendingHistory=null;panel='edit';previewGuard=defaultPreviewGuard;syncPreviewNavigation('')
  activate(p.current||tabs[0]||null,false)
 }
 function activate(next,focus=true,line=0,display,still=focus?defaultPreviewGuard:previewGuard){
  const html=next&&/\.html?$/i.test(next.rel),video=binary(next)
  ++request
  if(next!==file&&(siteToken||mediaToken))resetFrame()
  remember()
  file=next
  projects.get(root()).current=next
  if(!file||video){editor?.destroy();editor=null;panel=video?'preview':'edit'}
  else{
   if(editor)editor.setState(file.state)
   else editor=new EditorView({state:file.state,parent:$('source')})
   setTheme()
  }
  if(focus)view('design')
  redraw()
  show(video?'preview':!file||line>0?'edit':display||(html?'preview':panel==='split'?'split':'edit'),still)
  if(!file||video)return
  editor.scrollDOM.scrollTop=file.scroll
  if(line>0){
   const anchor=file.state.doc.line(Math.min(line,file.state.doc.lines)).from
   editor.dispatch({selection:{anchor},scrollIntoView:true})
  }
  if(focus&&panel!=='preview')editor.focus()
 }
 async function close(f){
  if(f.saving||dirty(f)&&!await decide('Закрыть вкладку?',f.rel+' содержит несохранённые правки.','Закрыть без сохранения','danger'))return
  const i=tabs.indexOf(f)
  if(i<0)return
  tabs.splice(i,1)
  if(file===f)activate(tabs[i]||tabs[i-1]||null)
  else redraw()
 }
 function relative(input){
  let rel=local(input),prefix=local(root()).replace(/\/$/,'')+'/'
  if(/^\/[a-z]:\//i.test(rel))rel=rel.slice(1)
  if(rel.toLowerCase().startsWith(prefix.toLowerCase()))rel=rel.slice(prefix.length)
  return rel.replace(/^\.\//,'')
 }
 async function open(path,line=0,display,still=defaultPreviewGuard,verifiedHash=null){
  const rel=relative(path),seq=++request,project=root()
  const existing=tabs.find(t=>t.rel.toLowerCase()===rel.toLowerCase())
  if(!still())return false
  if(existing&&!verifiedHash){activate(existing,true,line,display,still);return true}
  if(verifiedHash&&existing&&dirty(existing))return false
  if(!existing&&tabs.length>=20){notify('Закройте одну из 20 вкладок');return false}
  if(/\.(?:mp4|webm|png|jpe?g|gif|webp)$/i.test(rel)){
   const video=/\.(?:mp4|webm)$/i.test(rel),valid=video?localPreviewAddress(rel,project):rel
   if(!valid||!still())return false
   const f={rel:valid,kind:video?'video':'image',label:video?valid.split('.').pop().toUpperCase():'Изображение',scroll:0};tabs.push(f);activate(f,true,0,display,still);return true
  }
  try{
   const data=await call('read',{rel})
   if(seq!==request||project!==root()||!still()||verifiedHash&&data.hash!==verifiedHash)return false
   const f=make(rel,data)
   if(existing){const i=tabs.indexOf(existing);if(i<0||dirty(existing))return false;f.scroll=existing.scroll;f.pinned=existing.pinned;tabs[i]=f}
   else tabs.push(f)
   activate(f,true,line,display,still);return true
  }catch(e){if(still()&&seq===request&&project===root()){
   const msg=String(e?.message||'')
   notify(/ENOENT|ENOTDIR/.test(msg)?'Файл не найден или уже удалён.':/За пределами проекта|EACCES|EPERM/.test(msg)?'Файл недоступен в текущем проекте.':/1,5 МБ/.test(msg)?'Файл не является обычным текстом до 1,5 МБ.':/Двоичный|UTF-8/.test(msg)?'Файл не является текстом в UTF-8.':'Не удалось прочитать файл.')
  }}
 }
 async function reload(manual=false,changedVideo=''){
  const here=root()
  for(const f of manual?[file]:[...tabs]){
   if(!f||binary(f)||f.saving||here!==root())continue
   if(manual&&dirty(f)&&!await decide('Перечитать файл?','Заменить черновик версией с диска?','Заменить','replace'))return
   const original=f.state
   try{
    const data=await call('read',{rel:f.rel})
    const i=tabs.indexOf(f)
    if(i<0||here!==root()||f.state!==original||f.saving||(!manual&&data.hash===f.hash))continue
    if(!manual&&dirty(f)){notify('Файл изменился на диске. Черновик сохранён во вкладке.');continue}
    const next=make(f.rel,data)
    next.scroll=f.scroll
    tabs[i]=next
    if(file===f)activate(next,false,0,panel,manual?defaultPreviewGuard:previewGuard)
    else redraw()
   }catch{if(here===root()&&tabs.includes(f))notify('Файл недоступен на диске · '+base(f.rel))}
  }
  if(here===root()&&(panel==='split'||panel==='preview')&&(!binary(file)||manual||changedVideo===file.rel))preview(0)
 }
 async function save(){
  const f=file
  if(!dirty(f)||f.saving)return
  const text=f.state.doc.toString()
  f.saving=true;drawDirty()
  try{
   f.hash=await call('write',{root:root(),rel:f.rel,text,version:f.hash});f.text=text
   notify('Сохранено · '+base(f.rel))
   if(f===file&&panel==='diff')show('edit')
  }catch(e){notify(String(e.message).split('Error: ').pop())}
  finally{f.saving=false;drawDirty()}
 }
 const mdPreview=new MarkdownIt({html:false,linkify:false})
 const port=$('previewStage');let frame=$('preview')
 const feedback=visualFeedback?mountVisualFeedback({port,toolbar:$('previewMeta'),scope:visualFeedback.scope,canDraft:visualFeedback.canDraft,commit:visualFeedback.commit,notify,readRaster:(rel,scope)=>call('previewImage',{root:scope.root,rel})}):null
 const videoPlayer=$('previewVideo');let mediaToken=''
 function stopVideo(){
  if(mediaToken){const token=mediaToken;mediaToken='';call('media:close',{token}).catch(()=>{})}
  videoPlayer.pause();videoPlayer.removeAttribute('src');videoPlayer.load();videoPlayer.hidden=true;frame.hidden=false
 }
 videoPlayer.addEventListener('error',()=>{if(mediaToken)previewStatus('Видео не удалось воспроизвести','Проверьте путь и кодек MP4 (H.264/AAC) или WebM (VP8/Opus)')})
 const siteTrust=new Map()
 let siteToken='',externalURL='',siteTimer
 async function openExternalSite(url){
  if(!url)return
  try{await call('site:external',{root:root(),url})}catch{notify('Не удалось открыть HTTPS-адрес. Проверьте ссылку и системный браузер.')}
 }
 $('previewExternal').onclick=()=>openExternalSite(externalURL)
 $('previewSite').onclick=()=>{
  if(!source?.valid()||!lastPreviewKey)return
  const requestSite=!siteToken
  if(siteToken){
   siteTrust.set(lastPreviewKey,false);previewTrust.set(lastPreviewKey,false)
   resetFrame()
  }else siteTrust.delete(lastPreviewKey)
  preview(0,previewGuard,requestSite)
 }
 const previewTrust=new Map(),previewHistories=new Map();let pendingPreview=null,lastPreviewKey='',pendingHistory=null,previewLogs=[]
 const currentPreviewHistory=()=>{const r=root();if(!previewHistories.has(r))previewHistories.set(r,localPreviewHistory());return previewHistories.get(r)}
 function syncPreviewNavigation(entry=previewPath){
  const h=currentPreviewHistory(),address=$('previewAddress'),old=address.dataset.path
  address.dataset.path=entry||''
  if(document.activeElement!==address||old!==entry)address.value=entry||''
  address.title=entry?local(root()).replace(/\/$/,'')+'/'+entry:'HTML, MP4 или WebM в проекте. HTTPS откроется в браузере с подтверждением'
  $('previewBack').disabled=!!pendingHistory||!h.peek(-1);$('previewForward').disabled=!!pendingHistory||!h.peek(1)
 }
 function recordPreviewNavigation(entry){
  const h=currentPreviewHistory()
  if(/\.(?:html?|mp4|webm)$/i.test(entry)){
   if(pendingHistory?.root===root()&&pendingHistory.path===entry)h.commit(pendingHistory);else h.record(entry)
   pendingHistory=null
  }
  syncPreviewNavigation(entry)
 }
 async function navigatePreview(step=0){
  if(pendingHistory)return
  const here=root(),dest=step?currentPreviewHistory().peek(step):null
  if(!step&&/^https:\/\//i.test($('previewAddress').value.trim())){
   const url=$('previewAddress').value.trim();$('previewAddress').value=previewPath
   return openExternalSite(url)
  }
  const rel=step?dest?.path:localPreviewAddress($('previewAddress').value,here)
  if(!rel){notify('Укажите путь HTML, MP4, WebM в проекте или HTTPS для браузера');$('previewAddress').value=previewPath;return}
  if(dest){pendingHistory={...dest,root:here};syncPreviewNavigation()}
  try{if(!await open(rel)||here!==root()){pendingHistory=null;syncPreviewNavigation()}}
  catch{pendingHistory=null;syncPreviewNavigation()}
 }
 $('previewBack').onclick=()=>navigatePreview(-1);$('previewForward').onclick=()=>navigatePreview(1)
 $('previewAddress').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();navigatePreview()}else if(e.key==='Escape'){$('previewAddress').value=previewPath;e.preventDefault()}}
 function resetPreviewLog(interactive){previewLogs=[];$('previewLog').textContent='';$('previewConsoleTitle').textContent='Консоль · 0';$('previewConsole').hidden=!interactive}
 function addPreviewLog(level,message){
  if(!['log','info','warn','error'].includes(level)||typeof message!=='string'||previewLogs.length>=50)return
  previewLogs.push('['+level+'] '+message.slice(0,200));$('previewLog').textContent=previewLogs.join('\n');$('previewConsoleTitle').textContent='Консоль · '+previewLogs.length
 }
 const previewKey=(here,entry)=>here+'\n'+entry
 let source=null
 const ask=el('button','preview-ask','Спросить у Чатика')
 ask.type='button';ask.popover='auto';document.body.append(ask)
 quote?.listen?.(({name,text,x,y})=>{
  const origin=source
  if(!origin||frame.name!==name||!frame.getClientRects().length||!origin.valid())return
  if(!origin.scope||origin.scope!==quote.scope())return notify('Откройте превью заново в текущем чате')
  if(text.length>4000)return notify('Выделите до 4000 символов')
  ask.onclick=()=>{
   ask.hidePopover()
   if(source!==origin||!origin.valid()||origin.scope!==quote.scope()||!quote.available())return notify('Черновик недоступен. Выделите текст ещё раз.')
   const input=$('prompt')
   const link=origin.entry.split('/').map(encodeURIComponent).join('/')
   const value=input.value+(input.value?'\n\n':'')+'Источник: ['+origin.entry.replace(/[\[\]]/g,'')+'](./'+link+')\n> '+text.trim().replace(/\r?\n/g,'\n> ')+'\n\n'
   if(value.length>(input.maxLength>0?input.maxLength:100000))return notify('Не хватает места в черновике')
   input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));view('code');input.setSelectionRange(value.length,value.length)
  }
  ask.showPopover()
  ask.style.left=Math.max(8,Math.min(x,innerWidth-ask.offsetWidth-8))+'px'
  ask.style.top=(y+ask.offsetHeight+52<=innerHeight?y+42:Math.max(8,y-ask.offsetHeight-42))+'px'
  ask.focus()
 })
 function resetFrame(interactive=false){
  source=null;ask.hidePopover();ask.onclick=null
  clearTimeout(siteTimer)
  if(siteToken){const token=siteToken;siteToken='';call('site:close',{token}).catch(()=>{})}
  $('previewSite').hidden=true;$('previewExternal').hidden=true;externalURL=''
  feedback?.clear();stopVideo();pendingPreview=null;resetPreviewLog(interactive)
  const next=frame.cloneNode(false)
  next.name='preview-'+crypto.randomUUID()
  next.removeAttribute('src');next.removeAttribute('srcdoc');next.setAttribute('sandbox',interactive?'allow-scripts':'');next.setAttribute('referrerpolicy','no-referrer')
  frame.replaceWith(next);frame=next;fitPage()
 }
 function previewStatus(text,warning=''){$('previewStatus').title=$('previewStatus').textContent=text+(warning?' · '+warning:'')}
 window.addEventListener('message',e=>{
  if(e.source!==frame.contentWindow||!e.data||typeof e.data!=='object')return
  if(e.data.kind==='chatik-preview-ready'&&pendingPreview){const data=pendingPreview;pendingPreview=null;if(!data.allowed())return;frame.contentWindow.postMessage({kind:'chatik-preview-document',html:data.html},'*')}
  if(frame.getAttribute('sandbox')==='allow-scripts'){
   if(e.data.kind==='chatik-preview-media-blocked'&&!siteToken&&!$('previewSite').hidden){
    const msg='Выберите «JS и медиа» для локального плеера. Внешний HTTPS-адрес откройте в браузере.'
    previewStatus(msg);addPreviewLog('warn',msg)
   }
   if(e.data.kind==='chatik-preview-error'){const msg=String(e.data.message||'Ошибка скрипта').slice(0,200);previewStatus('Интерактивно · сеть отключена',msg);addPreviewLog('error',msg)}
   if(e.data.kind==='chatik-site-ready'&&siteToken){
    clearTimeout(siteTimer)
    previewStatus(externalURL?'Внешний плеер · откройте в браузере':'JS и медиа · без сети')
   }
   if(e.data.kind==='chatik-preview-console'){
    addPreviewLog(e.data.level,e.data.message)
    if(siteToken&&['warn','error'].includes(e.data.level)&&typeof e.data.message==='string')previewStatus(e.data.message.slice(0,200))
   }
  }
 })
 $('previewRun').onclick=()=>{
  if(!lastPreviewKey)return
  if(previewTrust.get(lastPreviewKey)===true){previewTrust.set(lastPreviewKey,false);resetFrame();preview(0);return}
  previewTrust.delete(lastPreviewKey);preview(0)
 }
 let fitRequest=0,lastFit=null
 function fitPage(){
  if(fitRequest)return
  // ResizeObserver must not synchronously write layout-affecting properties in its callback.
  fitRequest=requestAnimationFrame(()=>{
   fitRequest=0
   const outerWidth=port.clientWidth,outerHeight=port.clientHeight,real=outerWidth-24,h=outerHeight-24
   if(real<=0||h<=0)return
   const w=Number($('previewSize').value)||real,scale=Math.min(1,real/w)
   const height=Math.round(h/scale),left=(outerWidth-w*scale)/2,label=w+' px · '+Math.round(scale*100)+'%'
   const signature=[w,height,left,scale,label].join('|')
   if(lastFit?.frame===frame&&lastFit.signature===signature)return
   lastFit={frame,signature}
   for(const [name,value] of Object.entries({width:w+'px',height:height+'px',left:left+'px',transform:'scale('+scale+')'}))if(frame.style[name]!==value)frame.style[name]=value
   const node=$('previewScale');if(node.textContent!==label)node.textContent=label
  })
 }
 new ResizeObserver(()=>fitPage()).observe(port)
 $('previewSize').onchange=fitPage
 $('focusPreview').onclick=()=>show(panel==='split'?'preview':'split')
 function asset(href,entry){
  if(!href||/[:\\]|^\/\//.test(href))return null
  const url=new URL(href,'https://local.invalid/'+entry)
  if(url.origin!=='https://local.invalid')return null
  return decodeURIComponent(url.pathname.slice(1))
 }
 async function inlineImages(doc,entry,here,seq,allowed=defaultPreviewGuard){
  let bytes=0,count=0
  for(const image of doc.querySelectorAll('img')){
   image.removeAttribute('srcset')
   const src=image.getAttribute('src')
   if(/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(src))continue
   image.removeAttribute('src')
   if(count>=20||bytes>8000000||seq!==revision||!allowed())return
   try{
    const rel=asset(src,entry)
    if(!rel||!(/\.(png|webp|gif|jpe?g)$/i.test(rel)))continue
    count++
    const data=await call('previewImage',{root:here,rel})
    if(!allowed())return;bytes+=data.length;image.src=data
   }catch{}
  }
 }

 let previewPath=''
 function show(which,still=defaultPreviewGuard){
  previewGuard=still
  if(binary(file))which='preview'
  $('findLine').hidden=true
  ++revision;clearTimeout(timer)
  panel=which
  $('source').hidden=!['edit','split'].includes(which)
  $('changes').hidden=which!=='diff'
  $('previewBox').hidden=!['split','preview'].includes(which)
  for(const [id,p] of [['editMode','edit'],['diffMode','diff'],['previewMode','preview'],['splitPreview','split']])$(id).classList.toggle('active',p===which)
  if(which==='diff'&&file){
   const parts=diffLines(file.text,file.state.doc.toString(),{timeout:300})
   $('changes').replaceChildren()
   if(!parts||parts.every(x=>!x.added&&!x.removed))$('changes').textContent=parts?'Нет несохранённых изменений':'Слишком много изменений'
   else for(const x of parts)$('changes').append(el('span',x.added?'added':x.removed?'removed':'',x.value))
  }
  if(which==='split'||which==='preview'){
   $('focusPreview').title=which==='split'?'Развернуть превью':'Код и превью рядом'
   $('focusPreview').replaceChildren(icon(which==='split'?'Maximize2':'Columns2'))
   if(/\.(html?|md|markdown|mp4|webm|png|jpe?g|gif|webp)$/i.test(file.rel))previewPath=file.rel
   else if(!previewPath||!/\.html?$/i.test(previewPath))previewPath='index.html'
   preview(0)
  }else{pendingHistory=null;resetFrame();$('previewRun').hidden=true}
  editor?.requestMeasure()
 }
 function preview(delay=230,still=previewGuard,requestSite=false){
  clearTimeout(timer)
  const seq=++revision,here=root(),entry=previewPath
  const scope=quote?.scope()
  const alive=()=>{try{return seq===revision&&here===root()&&still()===true}catch{return false}}
  if(!alive())return
  feedback?.clear()
  const text=async rel=>{
   if(!alive())throw Error()
   const value=tabs.find(f=>f.rel===rel)?.state?.doc.toString()??(await call('read',{rel})).text;if(!alive())throw Error();return value
  }
  timer=setTimeout(async()=>{
   if(!alive())return
   try{
    if(/\.(?:mp4|webm)$/i.test(entry)){
     resetFrame();frame.hidden=true;$('previewRun').hidden=true
     $('previewLabel').textContent=entry;recordPreviewNavigation(entry);previewStatus('Открываю локальное видео…')
     const data=await call('media:open',{root:here,rel:entry})
     if(!alive()){if(data?.token)call('media:close',{token:data.token}).catch(()=>{});return}
     if(!data||typeof data.token!=='string'||data.url!=='chatik-media://preview/'+data.token||!(/^[a-f0-9]{64}$/.test(data.token)))throw Error('Некорректный адрес видео')
     mediaToken=data.token;videoPlayer.hidden=false;videoPlayer.src=data.url;videoPlayer.load()
     previewStatus('Локальное видео · сеть отключена');return
    }
    if(/\.(png|jpe?g|gif|webp)$/i.test(entry)){
     const image=await call('previewImage',{root:here,rel:entry})
     if(!alive())return
     if(typeof image!=='string'||!/^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(image))throw Error('Неверный формат изображения')
     resetFrame();$('previewRun').hidden=true;$('previewLabel').textContent=entry;syncPreviewNavigation(entry)
     frame.srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:"><style>body{display:grid;place-items:center;margin:0;height:100vh;background:#17191d}img{max-width:100%;max-height:100vh;object-fit:contain}</style><img alt="Локальный результат" src="'+image+'">'
     feedback?.setSource({rel:entry,data:image})
     previewStatus('Локальное изображение · сеть отключена');return
    }
    let html=await text(entry)
    if(/\.(md|markdown)$/i.test(entry)){
     const style='body{margin:0 auto;padding:24px;max-width:780px;font:16px/1.65 system-ui;color:#242636;overflow-wrap:anywhere}pre,code{background:#f1f3f8;border-radius:8px;padding:3px}pre{padding:14px;overflow:auto}img{max-width:100%}table{border-collapse:collapse}th,td{border:1px solid #ccc;padding:6px}blockquote{padding-left:12px;border-left:3px solid #7871da}'
     html='<html><head><style>'+style+'</style></head><body>'+mdPreview.render(html)+'</body></html>'
    }
    // Inert template: discover scripts without running or fetching them in the app renderer.
    const template=document.createElement('template');template.innerHTML=html
    const discovered=/\.html?$/i.test(entry)?[...template.content.querySelectorAll('script')].filter(s=>!s.type||['text/javascript','application/javascript','module'].includes(s.type.toLowerCase())):[]
    const isHTML=/\.html?$/i.test(entry)
    const key=previewKey(here,entry);lastPreviewKey=key
    const compatible=isHTML&&!!template.content.querySelector('video,audio,iframe,script[type="module"]')
    const buttons=active=>{
     $('previewSite').hidden=!isHTML
     $('previewSite').classList.toggle('active',active)
     $('previewSite').textContent=active?'Остановить сайт':'JS и медиа'
     const link=template.content.querySelector('iframe[src^="https://" i],video[src^="https://" i],audio[src^="https://" i],source[src^="https://" i]')?.getAttribute('src')
     if(isHTML&&link){externalURL=link;$('previewExternal').hidden=false;$('previewExternal').title=link}
    }
    if(isHTML&&(requestSite||compatible)&&!siteTrust.has(key)){
     siteTrust.set(key,false)
     const allow=await decide('Запустить сайт с JS и медиа?',entry+' · Расширенная совместимость. Скрипты смогут читать веб-файлы в папке страницы и её подпапках до смены проекта или остановки сайта. Зависимости читаются с диска. Используйте только доверенный проект. Сеть и доступ к приложению отключены. Внешние плееры можно открыть в браузере.','Запустить сайт','access')
     if(!alive())return
     siteTrust.set(key,allow===true)
     if(!allow)previewTrust.set(key,false)
    }
    if(isHTML&&siteTrust.get(key)){
     resetFrame(true)
     $('previewRun').hidden=true
     $('previewLabel').textContent=entry;recordPreviewNavigation(entry);buttons(true)
     const data=await call('site:open',{root:here,rel:entry,html})
     if(!alive()){if(data?.token)call('site:close',{token:data.token}).catch(()=>{});return}
     if(!/^[a-f0-9]{64}$/.test(data?.token)||!data.url.startsWith('chatik-site://'+data.token+'/'))throw Error()
     siteToken=data.token
     previewStatus('Открываю локальный сайт…')
     siteTimer=setTimeout(()=>{
      if(!alive()||data.token!==siteToken)return
      const msg='Сайт не запустился. Проверьте путь и политику загрузки скриптов, затем обновите превью.'
      previewStatus(msg);addPreviewLog('error',msg)
     },7000)
     frame.src=data.url;source={scope,entry,valid:alive}
     return
    }
    const clean=previewPurifier.sanitize(html,{WHOLE_DOCUMENT:true,ADD_TAGS:['link','use'],FORBID_TAGS:['base','iframe','object','form','meta','video','audio','embed']})
    const doc=new DOMParser().parseFromString(clean,'text/html')
    for(const l of [...doc.querySelectorAll('link[rel="stylesheet"]')].slice(0,12)){
     const href=l.getAttribute('href')
     if(!href||/[:\\]|^\/\//.test(href))continue
     try{
      const rel=decodeURIComponent(new URL(href,'https://local.invalid/'+entry).pathname.slice(1))
      l.replaceWith(el('style','',(await text(rel)).replace(/<\/style/gi,'')))
     }catch{}
    }
    doc.querySelectorAll('link,script,source').forEach(x=>x.remove())
    await inlineImages(doc,entry,here,seq,alive)
    preservePreviewLinks(doc)
    if(!alive())return
    $('previewLabel').textContent=entry;$('previewLabel').title=local(here).replace(/\/$/,'')+'/'+entry;recordPreviewNavigation(entry)
    let interactive=false,blocked=0,scriptBytes=0,userScriptCount=0
    if(discovered.length){
     $('previewRun').hidden=false
     if(!previewTrust.has(key)){
      previewTrust.set(key,false)
      const yes=await decide('Запустить интерактивное превью?','Разрешить JavaScript этого файла и его локальных JS-зависимостей до закрытия Чатика? Код запускается в изолированном окне просмотра: без доступа к приложению, Node.js и сети. Изменения этого файла будут обновлять превью.','Запустить','access')
      if(!alive())return
      previewTrust.set(key,yes===true)
     }
     interactive=previewTrust.get(key)===true
    }else $('previewRun').hidden=true
    $('previewRun').textContent=interactive?'Остановить JS':'Запустить JS'
    if(interactive){
     // Preserve selectors and handlers, suppress link navigation before project scripts.
     const guard=doc.createElement('script');guard.textContent=navigationGuard(idPrefix);doc.body.append(guard)
     // Script-created players are absent from the HTML scan. Offer the trusted
     // mode on a blocked load, without granting additional access automatically.
     const mediaHint=doc.createElement('script')
     mediaHint.textContent=`(()=>{
      function hint(e){
       if(e.type==='error'?!(e.target instanceof HTMLMediaElement||e.target instanceof HTMLSourceElement):e.effectiveDirective!=='media-src')return
       removeEventListener('securitypolicyviolation',hint)
       removeEventListener('error',hint,true)
       parent.postMessage({kind:'chatik-preview-media-blocked'},'*')
      }
      addEventListener('securitypolicyviolation',hint)
      addEventListener('error',hint,true)
     })()`
     doc.body.append(mediaHint)
     // Diagnostics are display-only; project code has no access to the app renderer.
     const monitor=doc.createElement('script');monitor.textContent="(()=>{let count=0;const report=(kind,level,message)=>{if(count++<50)parent.postMessage({kind,level,message:String(message).slice(0,200)},'*')};for(const level of ['log','info','warn','error']){const old=console[level].bind(console);console[level]=(...args)=>{old(...args);report('chatik-preview-console',level,args.map(x=>['string','number','boolean','undefined','bigint'].includes(typeof x)||x===null?String(x):'[object]').join(' '))}}addEventListener('error',e=>report('chatik-preview-error','error',e.message||'Ошибка скрипта'));addEventListener('unhandledrejection',e=>report('chatik-preview-error','error',e.reason?.message||'Ошибка Promise'))})()";doc.body.append(monitor)
     for(const source of discovered){
      if(!alive())return
      if(scriptBytes>1500000||userScriptCount>=16){blocked++;continue}
      let code=source.textContent
      const src=source.getAttribute('src')
      if(src){
       try{const rel=asset(src,entry);if(!rel||!(/\.(?:m?js)$/i.test(rel)))throw Error();code=await text(rel)}catch{blocked++;continue}
      }
      if(typeof code!=='string'||(scriptBytes+=new TextEncoder().encode(code).byteLength)>1500000){blocked++;continue}
      const script=doc.createElement('script');if(source.type.toLowerCase()==='module')script.type='module'
      script.textContent=code.replace(/<\/script/gi,'<\\/script');doc.body.append(script);userScriptCount++
     }
     if(!alive())return
     resetFrame(true);pendingPreview={html:doc.documentElement.outerHTML,allowed:alive}
     previewStatus('Интерактивно · сеть отключена',blocked?blocked+' внешних или недоступных JS-файлов заблокировано; используйте локальные файлы':'')
     frame.src='preview-shell.html'
    }else{
     if(!alive())return
     resetFrame();previewStatus(discovered.length?'JavaScript не запущен — нажмите «Запустить JS»':'Локальное превью · сеть отключена')
     frame.srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">'+doc.documentElement.outerHTML
    }
    buttons(false);source={scope,entry,valid:alive}
   }catch{if(alive()){$('previewLabel').textContent='Выберите HTML, Markdown, MP4 или WebM';resetFrame();pendingHistory=null;syncPreviewNavigation();$('previewRun').hidden=true;previewStatus('Файл недоступен. Проверьте путь, формат и права доступа.')}}
  },delay)
 }
 let matches=[],at=-1
 function find(){
  const q=$('findTerm').value
  matches=[];at=-1
  if(q&&file&&!binary(file)){
   const pattern=new RegExp(q.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&'),'giu')
   for(const m of file.state.doc.toString().matchAll(pattern)){matches.push(m.index);if(matches.length===10000)break}
  }
  $('hits').textContent=q?(matches.length?matches.length+' совп.':'Совпадений нет'):''
  $('prevHit').disabled=$('nextHit').disabled=!matches.length
 }
 function jump(step){
  if(!matches.length)return
  at=at<0?(step>0?0:matches.length-1):(at+matches.length+step)%matches.length
  const anchor=matches[at]
  editor.dispatch({selection:{anchor,head:anchor+$('findTerm').value.length},scrollIntoView:true})
  editor.focus();$('hits').textContent=(at+1)+' / '+matches.length
 }
 $('findFile').onclick=()=>{
  if(!file||binary(file))return
  if(panel!=='split')show('edit')
  $('findLine').hidden=false
  const selected=file.state.sliceDoc(file.state.selection.main.from,file.state.selection.main.to)
  if(selected&&selected.length<100&&!selected.includes('\n'))$('findTerm').value=selected
  $('findTerm').focus();$('findTerm').select();find()
 }
 $('findTerm').oninput=find
 $('prevHit').onclick=()=>jump(-1)
 $('nextHit').onclick=()=>jump(1)
 $('endFind').onclick=()=>{$('findLine').hidden=true;editor?.focus()}
 $('design').addEventListener('keydown',e=>{
  if($('findLine').hidden)return
  if(e.key==='Escape')$('endFind').click()
  if(e.key==='F3'||(e.key==='Enter'&&e.target===$('findTerm'))){e.preventDefault();jump(e.shiftKey?-1:1)}
 })
 $('toChat').onclick=()=>{
  if(!file||binary(file))return
  const s=file.state.selection.main
  if(!s.empty){
   const text=file.state.sliceDoc(s.from,s.to)
   const part='\n\n'+file.rel+' · строки '+file.state.doc.lineAt(s.from).number+'–'+file.state.doc.lineAt(s.to).number+'\n'+text+'\n'
   if($('prompt').value.length+part.length>100000)return notify('Выберите меньший фрагмент')
   $('prompt').value+=part
  }else{
   if(dirty(file))return notify('Сначала сохраните файл или выделите фрагмент для чата')
   attach([file.rel])
  }
  view('code')
 }
 $('save').onclick=save
 $('reloadFile').onclick=()=>reload(true)
 $('splitPreview').onclick=()=>show(panel==='split'?'edit':'split')
 $('previewClose').onclick=()=>binary(file)?close(file):show('edit')
 $('refreshPreview').onclick=()=>{previewGuard=defaultPreviewGuard;preview(0)}
 $('site').onclick=()=>open('index.html')
 for(const id of ['edit','diff','preview'])$(id+'Mode').onclick=()=>show(id)
 $('browseTree').onclick=()=>treeOpen(true,true)
 async function picker(){
  const seq=++searchId,here=root()
  const d=$('pickFile'),q=$('pickQuery'),list=$('pickList')
  if(!d.open)d.showModal()
  q.oninput=q.onkeydown=null;q.value='';q.focus();list.textContent='Ищу файлы…'
  const {files,partial}=await call('index')
  if(seq!==searchId||here!==root()||!d.open)return
  let selected=0,rows=[]
  const select=i=>{if(!rows.length)return;rows[selected]?.classList.remove('selected');selected=(i+rows.length)%rows.length;rows[selected].classList.add('selected');rows[selected].scrollIntoView({block:'nearest'})}
  q.oninput=()=>{
   const value=q.value.trim().toLowerCase(),terms=value.split(/\s+/)
   const hits=files.filter(p=>terms.every(t=>p.toLowerCase().includes(t))).sort((a,b)=>Number(base(b).toLowerCase().startsWith(value))-Number(base(a).toLowerCase().startsWith(value))||a.length-b.length)
   rows=hits.slice(0,70).map(p=>{
    const b=el('button');b.append(icon('FileCode2'),el('span','',base(p)),el('small','',p))
    b.onclick=()=>{d.close();open(p)};return b
   })
   list.replaceChildren(...rows);select(0)
   $('pickInfo').textContent='Найдено '+hits.length+(partial?' · часть проекта':'')+'    ↑ ↓   Выбрать     Enter   Открыть'
  }
  q.onkeydown=e=>{
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();select(selected+(e.key==='ArrowDown'?1:-1))}
   if(e.key==='Enter'){e.preventDefault();rows[selected]?.click()}
  }
  q.oninput()
 }
 $('pickClose').onclick=()=>$('pickFile').close()
 $('openFile').onclick=$('pickMore').onclick=$('treeSearch').onclick=picker
 return {open,remember,project,setTheme,picker,reload,allDirty,cancelScopedPreview(){
  if(previewGuard===defaultPreviewGuard)return false
  let valid=false;try{valid=previewGuard()===true}catch{}
  if(valid)return false
  previewGuard=()=>false;++revision;clearTimeout(timer);pendingPreview=null;resetFrame();$('previewRun').hidden=true;return true
 },syncVisualFeedback:()=>feedback?.sync(),dirty:()=>tabs.some(dirty),active:()=>file?.rel,previewing:()=>['preview','split'].includes(panel)?previewPath:'' ,
  close:()=>file&&close(file),next:step=>{if(tabs.length)activate(tabs[(tabs.indexOf(file)+step+tabs.length)%tabs.length])}}
}
