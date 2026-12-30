'use strict'
// NestDesk Core v1. Only operations on copies of strings are representable.
// This function is self-contained and runs in a disposable, offline renderer.
function transform(input){
 const {files,action}=input
 if(typeof process!=='undefined'||typeof require!=='undefined'||typeof window.nest!=='undefined')return {error:'Неверная среда обработки'}
 const next=files.slice()
 let count=0
 const size=s=>new TextEncoder().encode(s).length
 const limit=128000
 function patch(index,find,replacement,all){
  if(!Number.isInteger(index)||index<0||index>=next.length||typeof find!=='string'||!find||typeof replacement!=='string'||replacement.includes('\0'))throw 0
  const body=next[index]
  const at=body.indexOf(find)
  if(at<0){if(all)return;throw 0}
  if(!all&&body.indexOf(find,at+1)>=0)throw 0
  let value
  if(all){
   const parts=body.split(find)
   if(parts.length>5001||replacement.length*(parts.length-1)+body.length-(parts.length-1)*find.length>limit)throw 0
   value=parts.join(replacement)
   count+=parts.length-1
  }else{
   value=body.slice(0,at)+replacement+body.slice(at+find.length)
   count++
  }
  if(!value.trim()||size(value)>limit||!value.isWellFormed())throw 0
  next[index]=value
 }
 try{
  if(action.kind==='literal'){
   for(let i=0;i<files.length;i++)patch(i,action.find,action.replace,true)
  }else if(action.kind==='proposal'){
   const data=JSON.parse(action.json.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))
   if(!Array.isArray(data.edits)||data.edits.length>64)throw 0
   for(const e of data.edits)patch(e.file,e.find,e.replace,false)
  }else throw 0
  if(!count||!next.some((s,i)=>s!==files[i]))return {error:'Нет изменений. Проверьте текст или уточните задачу.'}
  return {next,count}
 }catch{return {error:'Не удалось точно сопоставить замены с текстом. Уточните задачу или выберите меньше файлов.'}}
}
async function runCore(files,action,signal){
 const {WebContentsView,session}=require('electron')
 const ses=session.fromPartition('nestdesk-transform',{cache:false})
 ses.setPermissionRequestHandler((_w,_p,cb)=>cb(false))
 ses.setPermissionCheckHandler(()=>false)
 ses.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('data:text/html,')}))
 const view=new WebContentsView({webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,devTools:false,backgroundThrottling:false}})
 const wc=view.webContents
 const close=()=>{if(!wc.isDestroyed())wc.close({waitForBeforeUnload:false})}
 wc.setWindowOpenHandler(()=>({action:'deny'}))
 wc.on('will-navigate',e=>e.preventDefault())
 const timer=setTimeout(close,12000)
 signal?.addEventListener('abort',close,{once:true})
 try{
  signal?.throwIfAborted()
  await wc.loadURL('data:text/html,'+encodeURIComponent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'">'))
  // No model-supplied JavaScript. Only the fixed interpreter and serialized JSON data.
  const text=JSON.stringify(JSON.stringify({files,action}))
  const result=await wc.executeJavaScript('('+transform.toString()+')(JSON.parse('+text+'))')
  if(result?.error)throw Error(result.error)
  if(!Array.isArray(result?.next)||result.next.length!==files.length||result.next.some(t=>typeof t!=='string'||!t.trim()||t.includes('\0')||Buffer.byteLength(t)>128000))throw Error('Результат не прошёл проверку')
  return result
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',close);close()}
}
module.exports={runCore}

