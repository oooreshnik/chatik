// Deliberately only local project HTML, MP4 or WebM; no browser URL navigation or filesystem escape.
const slash=s=>s.replaceAll('\\','/')
export function localPreviewAddress(input,root){
 if(typeof input!=='string'||typeof root!=='string')return null
 let value=input.trim()
 if(!value||value.length>2048||/[\0-\x1f\x7f]/.test(value))return null
 if(/^file:/i.test(value)){
  try{const u=new URL(value);if(u.protocol!=='file:'||u.hostname||u.search||u.hash)return null;value=decodeURIComponent(u.pathname);if(/^\/[a-z]:\//i.test(value))value=value.slice(1)}catch{return null}
 }else if(/^[a-z][a-z0-9+.-]*:/i.test(value)&&!(/^[a-z]:[\\/]/i.test(value)))return null
 value=slash(value)
 if(value.startsWith('//'))return null
 const prefix=slash(root).replace(/\/+$/,'')+'/'
 if(/^[a-z]:\//i.test(value)||value.startsWith('/')){
  const win=/^[a-z]:\//i.test(prefix)
  if(win?!value.toLowerCase().startsWith(prefix.toLowerCase()):!value.startsWith(prefix))return null
  value=value.slice(prefix.length)
 }
 if(!value||/[:?#\0-\x1f\x7f]/.test(value)||!(/\.(?:html?|mp4|webm)$/i.test(value)))return null
 const parts=value.split('/');if(parts.some(x=>!x||x==='..'||x==='.'))return null
 return parts.join('/')
}
export function localPreviewHistory(){
 let entries=[],index=-1
 return {
  record(path){if(entries[index]===path)return;entries=entries.slice(0,index+1);entries.push(path);if(entries.length>80)entries.shift();index=entries.length-1},
  peek(delta){const next=index+delta;return next>=0&&next<entries.length?{path:entries[next],index:next}:null},
  commit(target){if(target&&entries[target.index]===target.path){index=target.index;return true}return false},
  current:()=>entries[index]||null
 }
}
