'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process'),wp=require('../main/working-profiles')
const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-control-e2e-')),registry=wp.registry(root)
const A=registry.handle('create',{name:'Fixture A'},'primary',()=>true),B=registry.handle('create',{name:'Fixture B'},'primary',()=>true)
const entry=path.join(__dirname,'profile-control-desktop-process.cjs'),exe=path.resolve(__dirname,'../node_modules/electron/dist/electron.exe'),children=[]
const wait=ms=>new Promise(r=>setTimeout(r,ms))
function start(role,id){const log=fs.openSync(path.join(root,role+'-fixture.log'),'w');try{const child=spawn(exe,[entry,'--chatik-profile='+id],{env:{...wp.launchEnv(process.env),CHATIK_CONTROL_FIXTURE_ROOT:root,CHATIK_CONTROL_ROLE:role},windowsHide:true,stdio:['ignore',log,log]});children.push(child);return child}finally{fs.closeSync(log)}}
async function until(fn,ms=130000){const end=Date.now()+ms;while(Date.now()<end){const v=fn();if(v)return v;await wait(200)}throw Error('Fixture timed out')}
;(async()=>{
 const homeA=registry.profileDir(A.id),homeB=registry.profileDir(B.id)
 const ready=async p=>{await until(()=>fs.existsSync(path.join(p,'ready-fixture.json'))||fs.existsSync(path.join(p,'result-fixture.json')),60000);if(fs.existsSync(path.join(p,'result-fixture.json')))throw Error(fs.readFileSync(path.join(p,'result-fixture.json'),'utf8'))}
 start('a',A.id);await ready(homeA);start('b',B.id);await ready(homeB);start('source','primary')
 const homes=[root,registry.profileDir(A.id),registry.profileDir(B.id)]
 await until(()=>homes.every(p=>fs.existsSync(path.join(p,'result-fixture.json'))))
 const reports=homes.map(p=>JSON.parse(fs.readFileSync(path.join(p,'result-fixture.json'),'utf8')))
 console.log(JSON.stringify({reports,passed:reports.every(r=>r.passed),fixtureRoot:root},null,2))
 assert(reports.every(r=>r.passed),JSON.stringify(reports))
})().catch(err=>{console.error(err.message);console.error('Fixture root: '+root);process.exitCode=1}).finally(async()=>{for(const child of children)if(child.exitCode===null)child.kill();await wait(250)})
