'use strict'
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path')
const pkg=require('../package.json')
const archive=path.resolve(__dirname,'..',pkg.build.directories.output,'win-unpacked/resources/app.asar')
const packed=process.env.CHECK_ASAR==='1'
if(packed&&require(path.join(archive,'package.json')).version!==pkg.version)throw Error('wrong ASAR version')
const wp=packed?require(path.join(archive,'main/working-profiles.js')):require('../main/working-profiles')
// Synthetic Electron processes; no UI, license server or userData of installed application.
const base=process.env.CHATIK_PROFILE_TEST_HOME
if(!base)throw Error('test fixture only')
const root=fs.realpathSync.native(base),registry=wp.registry(root),id=wp.parseProfile(process.argv)
app.setPath('userData',registry.profileDir(id,{create:true}))
const sd=path.join(app.getPath('userData'),'session-fixture');fs.mkdirSync(sd,{recursive:true});app.setPath('sessionData',sd)
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-gpu')
if(!app.requestSingleInstanceLock()){app.exit(3);return}
let release
app.whenReady().then(()=>{
 release=registry.begin(id)
 const file=path.join(app.getPath('userData'),'fixture-task.log')
 let turns=0
 const tick=setInterval(()=>{if(fs.existsSync(path.join(app.getPath('userData'),'fixture-stop')))app.quit();else fs.appendFileSync(file,++turns+'\n')},100)
 app.on('before-quit',()=>{clearInterval(tick);release()})
 setTimeout(()=>app.quit(),40000)
})
