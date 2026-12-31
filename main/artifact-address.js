'use strict'
// A pure, lexical parser usable from both Electron's main process and esbuild's
// renderer bundle. It performs *no* authorization, I/O, or URL navigation.
// Main must reparse untrusted input against its own active canonical root.
const MAX_ADDRESS=4096
const supported=Object.freeze({
  html:'html',htm:'html',md:'markdown',markdown:'markdown',
  mp4:'video',webm:'video',png:'image',jpg:'image',jpeg:'image',gif:'image',webp:'image',
  py:'text',js:'text',mjs:'text',cjs:'text',jsx:'text',mjsx:'text',cjsx:'text',
  ts:'text',mts:'text',cts:'text',tsx:'text',mtsx:'text',ctsx:'text',
  css:'text',json:'text',rs:'text',go:'text',sh:'text',ps1:'text',yaml:'text',
  yml:'text',txt:'text',sql:'text',vue:'text',java:'text',cpp:'text',cs:'text',
  xml:'text',toml:'text'
})
const ERRORS=Object.freeze({
  NOT_LOCAL:'Это не локальный файл.',
  INVALID_PATH:'Некорректный или неоднозначный локальный путь.',
  INVALID_SCOPE:'Сначала выберите доступный рабочий проект.',
  UNSUPPORTED_TYPE:'Предпросмотр этого формата не поддерживается.'
})
const fail=code=>({ok:false,code,message:ERRORS[code]})
const control=/[\u0000-\u001f\u007f]/
const unsafe=/[<>:"|?*#]/
const sourceLine=/^[^:?#]+\.[a-z0-9]+:[0-9]+(?::[0-9]+)?$/i
const windowsDevice=/^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\..*)?$/i
function splitAbsolute(input){
 const value=input.replace(/\\/g,'/')
 if(value.startsWith('//'))return null // network, extended, and device paths
 if(/^[A-Za-z]:\//.test(value))return {style:'win',anchor:value.slice(0,3),rest:value.slice(3)}
 if(value.startsWith('/'))return {style:'posix',anchor:'/',rest:value.slice(1)}
 return null
}
function partsValid(parts,style){
 return parts.every(part=>part&&part!=='.'&&part!=='..'&&part.toLowerCase()!=='.git'&&
  !control.test(part)&&!unsafe.test(part)&&
  (style!=='win'||!/[. ]$/.test(part)&&!windowsDevice.test(part)))
}
function rootInfo(root){
 if(typeof root!=='string'||!root||root.length>MAX_ADDRESS||control.test(root))return null
 const a=splitAbsolute(root)
 if(!a)return null
 const rest=a.rest.replace(/\/+$/,'')
 const parts=rest?rest.split('/'):[]
 if(!partsValid(parts,a.style))return null
 return {style:a.style,path:a.anchor+parts.join('/')}
}
function sameLexicalPrefix(root,candidate){
 const folded=s=>root.style==='win'?s.toLowerCase():s
 const prefix=folded(root.path.endsWith('/')?root.path:root.path+'/')
 return folded(candidate).startsWith(prefix)?candidate.slice(prefix.length):null
}
function parseArtifactAddress(raw,root){
 if(typeof raw!=='string'||raw.length>MAX_ADDRESS||control.test(raw))return fail('INVALID_PATH')
 const scope=rootInfo(root)
 if(!scope)return fail('INVALID_SCOPE')
 let value=raw.trim()
 if(!value)return fail('INVALID_PATH')
 let uri=false
 if(/^file:/i.test(value)){
  // Do not use new URL() here: WHATWG URL collapses dot-segments before we can
  // detect and reject them. No localhost aliases, hosts, userinfo, or custom schemes.
  if(!/^file:\/\/\/[^/\\]/i.test(value))return fail('INVALID_PATH')
  uri=true;value=value.slice(7)
 }else if(/^[a-z][a-z0-9+.-]*:/i.test(value)&&!(/^[a-z]:[\\/]/i.test(value))&&!sourceLine.test(value)){
  return /^[a-z]:/i.test(value)?fail('INVALID_PATH'):fail('NOT_LOCAL')
 }
 // Percent-encoded separators, colon, ?/# and any double encoding are ambiguous.
 // A native picker is the alternative for truly unusual percent-named files.
 if(/%(?:2f|5c|3a|3f|23)/i.test(value))return fail('INVALID_PATH')
 if(value.includes('%')){
  try{value=decodeURIComponent(value)}catch{return fail('INVALID_PATH')}
  if(/%[a-f0-9]{2}/i.test(value))return fail('INVALID_PATH')
  // A non-file relative URL must not gain a scheme or absolute path solely by decoding.
  if(!uri&&(/^[a-z][a-z0-9+.-]*:/i.test(value)&&!(/^[a-z]:[\\/]/i.test(value))&&!sourceLine.test(value)))return fail('INVALID_PATH')
 }
 if(control.test(value)||value.length>MAX_ADDRESS)return fail('INVALID_PATH')
 if(uri&&/^\/[a-z]:\//i.test(value))value=value.slice(1)
 if(uri&&value.includes('\\'))return fail('INVALID_PATH')
 value=value.replace(/\\/g,'/')
 let line=0
 const loc=value.match(/(.*\.[a-z0-9]+)(?::([0-9]+)(?::([0-9]+))?|#L([0-9]+))$/i)
 if(loc){
  const n=Number(loc[2]||loc[4]),column=loc[3]===undefined?1:Number(loc[3])
  if(!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(column)||column<1)return fail('INVALID_PATH')
  line=n;value=loc[1]
 }
 // Relative "./file" is ordinary Markdown. Inner dot segments are not allowed.
 if(!uri&&value.startsWith('./'))value=value.slice(2)
 if(!value||value.startsWith('//'))return fail('INVALID_PATH')
 const abs=splitAbsolute(value)
 if(uri&&!abs)return fail('INVALID_PATH')
 if(!abs&&(/^[a-z]:/i.test(value)||value.startsWith('/')))return fail('INVALID_PATH')
 if(abs&&abs.style!==scope.style)return fail('INVALID_PATH')
 const parts=(abs?abs.rest:value).split('/')
 if(!partsValid(parts,scope.style))return fail('INVALID_PATH')
 const name=parts.at(-1),ext=name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase()
 const type=ext&&Object.hasOwn(supported,ext)?supported[ext]:null
 if(!type)return fail('UNSUPPORTED_TYPE')
 if(line&&(type==='video'||type==='image'))return fail('INVALID_PATH')
 if(abs){
  const candidate=abs.anchor+parts.join('/')
  const rel=sameLexicalPrefix(scope,candidate)
  if(rel===null)return {ok:true,kind:'external',candidate,type,line}
  return {ok:true,kind:'project',rel,type,line}
 }
 return {ok:true,kind:'project',rel:parts.join('/'),type,line}
}
module.exports={parseArtifactAddress,ERRORS,MAX_ADDRESS,supported}
