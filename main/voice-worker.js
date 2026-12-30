'use strict'
// Adapter for the pinned upstream TinyASR single-thread WebAssembly C ABI.
// Attribution / source: https://github.com/dkaraush/tinyasr/tree/c2e03f26442ab2e4b9e14c3919a85eede2f86d84
const fs=require('node:fs'),zlib=require('node:zlib'),crypto=require('node:crypto'),{performance}=require('node:perf_hooks')
const {parentPort,workerData}=require('node:worker_threads')
const MAX_PCM=90*16000,MAX_WORDS=20000
function extract(wasm,model,vad,pcm,lang='ru'){
 if(!(pcm instanceof Float32Array)||pcm.length>MAX_PCM||pcm.length<1600)throw Error('Недопустимая длительность записи')
 if(!['ru','en','uk'].includes(lang))throw Error('Неизвестный язык')
 const mod=new WebAssembly.Module(wasm)
 const ex=new WebAssembly.Instance(mod,{env:{now:()=>performance.now()/1000}}).exports
 const memory=ex.memory
 const read=()=>new Uint8Array(memory.buffer)
 function put(bytes){
  const n=bytes.length,p=ex.tinyasr_alloc(n)
  if(!p||p+n>memory.buffer.byteLength)throw Error('Недостаточно памяти TinyASR')
  read().set(bytes,p);return [p,n]
 }
 function free(a){if(a?.[0])ex.tinyasr_dealloc(a[0],a[1])}
 function text(ptr,limit=1_000_000){
  if(!ptr)return ''
  const b=read()
  if(ptr<0||ptr>=b.length)throw Error('Неверный ответ TinyASR')
  let end=ptr;while(end<Math.min(b.length,ptr+limit)&&b[end])end++
  if(end===Math.min(b.length,ptr+limit))throw Error('Ответ TinyASR слишком большой')
  return new TextDecoder().decode(b.subarray(ptr,end))
 }
 function zero(n){return put(new Uint8Array(n))}
 let m,f
 try{
  const a=put(model),v=put(vad),err=zero(256)
  try{m=ex.tinyasr_load(a[0],a[1],v[0],v[1],err[0],err[1]);if(!m)throw Error(text(err[0],256)||'Не удалось загрузить модель')}finally{free(a);free(v);free(err)}
  const langBytes=put(new TextEncoder().encode(lang+'\0')),e=zero(512)
  try{f=ex.tinyasr_file_new(m,langBytes[0],1,e[0],e[1]);if(!f)throw Error(text(e[0],512)||'Не удалось начать распознавание')}finally{free(langBytes);free(e)}
  let out=[],length=0,count=0
  function drain(){
   for(let p;(p=ex.tinyasr_file_next(f));){
    const words=JSON.parse(text(p))
    if(!Array.isArray(words))throw Error('Некорректный результат распознавания')
    for(const word of words){
     if(++count>MAX_WORDS)throw Error('Результат слишком длинный')
     if(typeof word?.text!=='string')continue
     const value=word.text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').slice(0,1000)
     const prefix=out.length&&!word.join&&value!=='\n'&&value!=='\n\n'?' ':''
     length+=prefix.length+value.length;if(length>50000)throw Error('Результат слишком длинный')
     out.push(prefix+value)
    }
   }
  }
  for(let off=0;off<pcm.length;off+=80000){
   const ch=pcm.subarray(off,Math.min(off+80000,pcm.length))
   const b=new Uint8Array(ch.buffer,ch.byteOffset,ch.byteLength),p=put(b)
   try{ex.tinyasr_file_push(f,p[0],ch.length)}finally{free(p)}
   drain()
  }
  ex.tinyasr_file_finish(f);drain()
  return out.join('').trim()
 }finally{if(f)ex.tinyasr_file_free(f);if(m&&typeof ex.tinyasr_free==='function')ex.tinyasr_free(m)}
}
function decodeFiles(paths,pcm,lang){
 const checked=(file,size,digest)=>{
  const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size!==size)throw Error('Компонент TinyASR изменился')
  const b=fs.readFileSync(file);if(b.length!==size||crypto.createHash('sha256').update(b).digest('hex')!==digest)throw Error('Компонент TinyASR изменился')
  return b
 }
 const wasm=checked(paths.wasm,885977,'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7')
 const model=zlib.gunzipSync(checked(paths.model,33400935,'5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53'),{maxOutputLength:90_000_000})
 const vad=zlib.gunzipSync(checked(paths.vad,1936861,'4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13'),{maxOutputLength:8_000_000})
 return extract(wasm,model,vad,pcm,lang)
}
if(parentPort&&workerData)try{
 const pcm=new Float32Array(workerData.pcm)
 const text=decodeFiles(workerData.paths,pcm,workerData.lang)
 parentPort.postMessage({ok:true,text})
}catch(e){parentPort.postMessage({ok:false,error:String(e?.message||'Ошибка распознавания').slice(0,300)})}
module.exports={extract,decodeFiles,MAX_PCM}
