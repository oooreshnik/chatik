'use strict'
// Shared synthetic browser fixture; no real profile, credential or network.
const fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'..')
const source=[
 "import './renderer/working-profiles.css'; import {workingProfilesUI} from './renderer/working-profiles.mjs'",
 "const calls=[],notices=[],decisions=[],id='fixture-existing-profile';let state='active'",
 "const roster=()=>[{id:'primary',name:'Основной',current:true,status:'active',running:false},{id,name:'Прежний профиль',current:false,status:state,running:false}]",
 "const call=async(op,args)=>{calls.push([op,args]);if(op==='list')return {profiles:roster(),manage:true,limit:5};if(['archive','restore','open'].includes(op)){if(args.id!==id)throw Error('wrong id');if(op==='archive')state='archived';if(op==='restore')state='active';if(op==='open'&&state!=='active')throw Error('archived');return {id,status:state};}throw Error(op)}",
 "const base={required:true,creation:true,draftId:'new-draft',name:'',desiredProvider:'codex',assigned:[],candidates:[],manualSelection:true,environment:{version:1,providers:[]},connection:{status:'unknown'}}",
 "const onboarding=async(op,args)=>{calls.push([op,args]);if(op==='create:start')return base;if(op==='create:routes')return {...base,routeError:'Второй маршрут закреплён за другим профилем. Откройте прежний профиль.',routeErrorCode:'OCCUPIED',recoveryRequired:'occupied-secondary'};if(op==='create:cancel')return {ok:true};if(op==='create:status')return base;throw Error('unexpected '+op)}",
 "const panel=workingProfilesUI({call,onboarding,beforeCreate:async()=>true,notify:t=>notices.push(t),error:e=>e.message,decide:async(...a)=>{decisions.push(a);return true},getState:()=>({})})",
 "window.fixture={calls,notices,decisions,roster};panel.open()"
].join('\n')
async function build(temp){
 const esbuild=require(process.env.CHATIK_FIXTURE_ESBUILD||'esbuild')
 const result=await esbuild.build({stdin:{resolveDir:root,contents:source},bundle:true,write:false,outfile:'fixture.js',plugins:[{name:'unrelated-appearance-fixture',setup(build){build.onResolve({filter:/profile-identity\.mjs$/},()=>({path:'appearance',namespace:'fixture'}));build.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export function mountProfileAppearance(){return {setActive(){},dispose(){},value(){return {version:1,mascot:"orbit",accent:"mint",theme:"dark"}}}}; export function mountProfileIdentity(){return {openEditor(){}}}; export function mascotMark(){return document.createElement("span")}',loader:'js'}))}}]})
 for(const file of result.outputFiles)fs.writeFileSync(path.join(temp,path.basename(file.path)),file.contents)
 fs.writeFileSync(path.join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="fixture.css"><style>body{background:#121c20;color:#eee;font:14px system-ui;--ink:#eef;--line:#455;--card:#182427;--muted:#aab;--accent:#5cc}[hidden]{display:none!important}</style><script src="fixture.js" defer></script>')
}
module.exports={build}
if(require.main===module)build(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1})
