'use strict'
// Read-only file-presence checks. No process spawn, login, network, download or PATH mutation.
const fs=require('node:fs'),path=require('node:path')
const {inventory}=require('./download-center')
const PROVIDERS=Object.freeze(['codex','claude','antigravity'])
function desiredProvider(value,{legacy=false}={}){
 if(value===undefined&&legacy)return null
 if(typeof value!=='string'||!PROVIDERS.includes(value))throw Error('Invalid desired provider')
 return value
}
function inspectEnvironment({base,root=base,env=process.env,platform=process.platform,arch=process.arch,scan=inventory,file=p=>{try{return fs.statSync(p).isFile()}catch{return false}}}={}){
 const safeFile=p=>{try{return !!p&&file(p)===true}catch{return false}}
 let rows=[]
 try{rows=scan({base,root,env,platform,arch,exists:safeFile})}catch{}
 const state=id=>{const s=rows.find(x=>x?.id===id)?.status;return ['detected','not-detected','unknown'].includes(s)?s:'unknown'}
 const win=platform==='win32',supported=win&&arch==='x64',sys=typeof env.SystemRoot==='string'&&path.isAbsolute(env.SystemRoot)?env.SystemRoot:null
 const wsl=win&&sys?safeFile(path.join(sys,'System32','wsl.exe'))?'detected':'not-detected':'unknown'
 const dirList=String(env.PATH||env.Path||'').split(path.delimiter).filter(d=>path.isAbsolute(d)&&!d.startsWith('\\\\')).slice(0,200)
 const agy=win?dirList.some(d=>['agy.exe','agy.cmd'].some(n=>safeFile(path.join(d,n))))?'detected':'not-detected':'unknown'
 const claude=win?dirList.some(d=>['claude.exe','claude.cmd'].some(n=>safeFile(path.join(d,n))))?'detected':'not-detected':'unknown'
 const entry=(id,state,required)=>({id,state,required})
 return {version:1,providers:[
  {id:'codex',integration:supported?'supported':'unknown',checks:[entry('codex',state('codex'),true),entry('git',state('git'),false),entry('node',state('node'),false)]},
  {id:'claude',integration:supported?'protected-environment':'unknown',checks:[entry('wsl',wsl,true),entry('claude',claude,false),entry('protected-room','unverified',true)]},
  {id:'antigravity',integration:'planned',checks:[entry('agy',agy,false),entry('adapter','not-supported',true)]}
 ]}
}
module.exports={PROVIDERS,desiredProvider,inspectEnvironment}
