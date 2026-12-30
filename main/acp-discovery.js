'use strict'
// ACP v1 discovery foundation. No authentication, session/new, prompt,
// tool execution, automatic process launch or OAuth extraction.
// Official Antigravity docs: https://antigravity.google/docs/ide/extensions/acp/
const path=require('node:path'),fs=require('node:fs')
const VERSION=1,MAX_LINE=128*1024
function candidatePaths(env=process.env){
 const dirs=[...(String(env.PATH||'').split(path.delimiter)),
  env.LOCALAPPDATA&&path.join(env.LOCALAPPDATA,'Programs','Antigravity','bin'),
  env.USERPROFILE&&path.join(env.USERPROFILE,'.local','bin')].filter(x=>typeof x==='string'&&path.isAbsolute(x))
 return [...new Set(dirs.map(d=>path.join(d,process.platform==='win32'?'agy.exe':'agy')))]
}
function discoverAgy({paths=candidatePaths(),stat=fs.lstatSync,realpath=fs.realpathSync.native}={}){
 for(const f of paths.slice(0,200)){try{if(path.isAbsolute(f)&&stat(f).isFile()&&!stat(f).isSymbolicLink()&&realpath(f)===path.resolve(f))return {state:'found',path:f,verified:false}}catch{}}
 return {state:'not-installed',verified:false}
}
function normalizeInit(v){
 if(!v||v.protocolVersion!==VERSION||typeof v.agentInfo?.name!=='string')throw Error('Неподдерживаемый ACP протокол.')
 const c=v.agentCapabilities||{},p=c.promptCapabilities||{}
 return {schemaVersion:VERSION,serverName:v.agentInfo.name.slice(0,100),serverVersion:String(v.agentInfo.version||'').slice(0,60),
  capabilities:{loadSession:c.loadSession===true,promptImage:p.image===true,promptAudio:p.audio===true,promptEmbeddedContext:p.embeddedContext===true,mcpHttp:c.mcpCapabilities?.http===true,mcpSse:c.mcpCapabilities?.sse===true},authenticated:false,execution:'not-tested'}
}
function initializeACP({child,timeoutMs=5000}){
 if(!child?.stdin||!child?.stdout)throw Error('Нужен подтверждённый ACP процесс.')
 return new Promise((resolve,reject)=>{
  let buffer='',done=false,total=0
  const finish=(err,x)=>{if(done)return;done=true;clearTimeout(timer);child.stdout.off('data',data);child.off('error',failure);child.off('exit',exited);try{child.stdin.end()}catch{};try{child.kill()}catch{};err?reject(err):resolve(x)}
  const failure=()=>finish(Error('ACP процесс недоступен.')),exited=()=>finish(Error('ACP завершён до ответа.')),timer=setTimeout(()=>finish(Error('ACP не ответил вовремя.')),timeoutMs);timer.unref?.()
  function data(chunk){total+=chunk.length;if(total>MAX_LINE)return finish(Error('ACP ответ слишком большой.'));buffer+=chunk.toString('utf8');let n
   while((n=buffer.indexOf('\n'))!==-1){const line=buffer.slice(0,n).trim();buffer=buffer.slice(n+1);if(!line)continue
    let x;try{x=JSON.parse(line)}catch{return finish(Error('Некорректный ACP JSON.'))}
    if(x.jsonrpc!=='2.0')return finish(Error('Некорректный ACP протокол.'))
    // No server tool requests are authorized in discovery.
    if(x.method&&x.id!==undefined)return finish(Error('ACP запрашивает неразрешённое действие.'))
    if(x.id!==1)continue
    if(x.error)return finish(Error('ACP handshake отклонён.'))
    try{return finish(null,normalizeInit(x.result))}catch(e){return finish(e)}
   }
  }
  child.stdout.on('data',data);child.on('error',failure);child.on('exit',exited)
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:VERSION,clientCapabilities:{fs:{readTextFile:false,writeTextFile:false},terminal:false},clientInfo:{name:'Chatik',version:'2.0.0'}}})+'\n')
 })
}
module.exports={VERSION,discoverAgy,normalizeInit,initializeACP}
