'use strict'
// Explicit internal experimental mode only. No provider/remote actions besides fixed browser links.
const URLS=Object.freeze({github:'https://github.com/oooreshnik/NeuroOffice',youtube:'https://www.youtube.com/'})
const flag=env=>env?.CHATIK_INTERNAL_NEUROOFFICE==='1'
function controller({enabled=false,authorized=()=>false,open,alive=()=>true}={}){
 let active=false,epoch=0,pending=null,page='',error=''
 const tabs=new Map()
 const available=()=>enabled===true&&authorized()
 const status=()=>({enabled:available(),active:available()&&active,page,githubOpened:tabs.has('github'),youtubeOpened:tabs.has('youtube'),loading:!!pending,error})
 function leave(){epoch++;pending?.abort();pending=null;active=false;page='';error='';return status()}
 function canOpen(url){return available()&&active&&Object.values(URLS).includes(url)}
 async function show(key){
  if(!available()||!active||!Object.hasOwn(URLS,key))throw Error('Внутренний режим недоступен')
  pending?.abort();const ctrl=new AbortController(),stamp=++epoch;pending=ctrl;page=key;error=''
  if(!alive())tabs.clear()
  try{
   const result=await open(URLS[key],ctrl.signal,tabs.get(key))
   if(stamp!==epoch||ctrl.signal.aborted||!active||!available())return status()
   if(typeof result?.targetId==='string'&&result.targetId)tabs.set(key,result.targetId)
   else throw Error('Браузер не открыл вкладку')
  }catch{if(stamp===epoch&&!ctrl.signal.aborted)error='Не удалось открыть защищённый браузер. Проверьте подключение и повторите.'}
  finally{if(stamp===epoch)pending=null}
  return status()
 }
 async function handle(op){
  if(op==='status')return status()
  if(!available())throw Error('Внутренний режим отключён')
  if(op==='leave')return leave()
  // Restoring a saved chat enables the local panel, never opens a remote site.
  if(op==='activate'){if(!active){active=true;page='github';if(!alive())tabs.clear()}return status()}
  if(op==='enter'){if(active)return status();active=true;return show('github')}
  if(op==='github'||op==='youtube')return show(op)
  throw Error('Неизвестная команда')
 }
 return {handle,leave,canOpen,status}
}
module.exports={URLS,flag,controller}
