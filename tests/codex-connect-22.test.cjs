'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
// Execute the actual renderer handlers with a minimal DOM/IPC fixture. No bundle,
// packaged application, OAuth browser or live account is opened by this suite.
function ui(loadCodexModels=()=>{}){
 const source=fs.readFileSync(path.join(__dirname,'..','ui.mjs'),'utf8')
 const slice=(begin,end)=>{
  const start=source.indexOf(begin),stop=source.indexOf(end,start)
  assert(start>=0&&stop>start)
  return source.slice(start,stop)
 }
 const fields={},calls=[],messages=[],answers=[]
 const $=id=>fields[id]??={dataset:{},firstChild:{},setAttribute(){},replaceChildren(...args){this.textContent=args.join('')}}
 const nothing=()=>{},no=()=>false
 const ctx={state:{localTest:true},liveWork:null,gameStudio:null,headerProvider:null,voicePanel:{sync:nothing},assistantPanel:null,scheduledPanel:null,localToggleBusy:false,
  lightMode:no,shieldUI:no,drawMeters:nothing,syncReasoningPicker:nothing,isCodex:no,canWrite:no,icon:()=>'',error:e=>e.message,
  clearCodexLimits:nothing,codexModels:[],loadCodexModels,pollCodexLimits:nothing,resetCodexModels:nothing,decide:async()=>true,
  $,notify:msg=>messages.push(msg),call:async(op,...args)=>{calls.push(op);const x=answers.shift();if(x instanceof Error)throw x;return x}}
 vm.runInNewContext(slice('function drawMainCodex(message)','async function toggleLocalMode(')+'\n'+slice('let codexInfo=null,codexBusy=false',"$('codexCopy').onclick="),ctx)
 return {$,calls,messages,answers,check:$('codexCheck').onclick}
}
test('new profile shows browser/device login immediately for a shared CLI and no download',async()=>{
 const {$,calls,answers,check}=ui()
 const info={installed:true,managed:true,source:'shared',version:'0.180.0',signed:false}
 answers.push(info,{...info,signed:true},info)
 await check()
 assert.equal($('codexInstall').hidden,true)
 assert.equal($('codexLogin').hidden,false);assert.equal($('codexDevice').hidden,false)
 assert.match($('codexStatus').textContent,/Общий CLI/)
 assert.equal($('mainCodexAction').textContent,'Войти через браузер')
 await $('codexLogin').onclick()
 assert.equal($('codexCompact').dataset.connected,'true')
 await $('codexLogout').onclick()
 assert.equal($('codexCompact').dataset.connected,'false')
 assert.deepEqual(calls,['codex:status','codex:login','codex:logout'])
})
test('failed installation does not claim success. Retry checks without reinstalling',async()=>{
 const {$,calls,answers,messages,check}=ui()
 answers.push({installed:false,reason:'missing',canInstall:true},{installed:false,message:'Не удалось запустить CLI',reason:'invalid',canInstall:true},new Error('Проверка недоступна'))
 await check()
 assert.equal($('codexInstall').hidden,false)
 await $('codexInstall').onclick()
 assert.deepEqual(messages,['Не удалось запустить CLI'])
 assert.equal($('codexCheck').textContent,'Повторить')
 await check()
 assert.equal($('mainCodexHint').textContent,'Проверка недоступна')
 assert.equal($('mainCodexAction').textContent,'Повторить')
 assert.equal($('codexInstall').hidden,true)
 assert.deepEqual(calls,['codex:status','codex:install','codex:status'])
})
test('model list failure keeps a successful profile login and does not offer reinstallation',async()=>{
 const {$,answers,check}=ui(async()=>{throw Error('models unavailable')})
 answers.push({installed:true,signed:true,version:'0.180.0'})
 await check()
 assert.equal($('codexCompact').dataset.connected,'true')
 assert.equal($('codexInstall').hidden,true)
 assert.match($('codexStatus').textContent,/Вход выполнен/)
})
test('obsolete status response cannot restore an old signed-in banner',async()=>{
 const {$,answers,check}=ui()
 let release
 answers.push(new Promise(r=>{release=r}),{installed:true,signed:false,version:'0.180.0',source:'path'})
 const previous=check()
 await check()
 release({installed:true,signed:true,version:'0.180.0'})
 await previous
 assert.equal($('codexCompact').dataset.connected,'false')
 assert.equal($('codexInstall').hidden,true)
})
