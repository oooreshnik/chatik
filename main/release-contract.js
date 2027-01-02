'use strict'
// Versioned installer identity is deliberately separate from the data lineage.
// An in-place preview update must not rediscover another profile's credentials.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const APP_ID='com.nestdesk.desktop.preview25',DATA_NAME='Чатик Preview 2.5',LINEAGE='preview25',RECEIPT='chatik-release-lineage-v1.json'
const releasePattern=/^\d{1,5}\.\d{1,5}\.\d{1,5}(?:-preview\.\d{1,5})?$/
const validVersion=value=>typeof value==='string'&&releasePattern.test(value)
function regionAdvisory(version){
 // Only expressly approved development versions; real server policy and
 // dual-source public-IP proof still gate every advisory onboarding.
 return version==='2.5.0-preview.2'||version==='2.6.0-preview.1'||version==='2.7.0-preview.1'||version==='2.7.0-preview.2'||version==='2.7.0-preview.3'||version==='2.8.0-preview.1'||version==='2.8.2-preview.1'||version==='2.9.0-preview.1'||version==='2.9.0-preview.2'||version==='3.0.0-preview.1'||version==='3.0.0-preview.2'
}
function versionParts(value){
 if(!validVersion(value))throw Error('Invalid release version')
 const [core,pre]=value.split('-preview.')
 return [...core.split('.').map(Number),pre===undefined?1:0,pre===undefined?0:Number(pre)]
}
function compareVersions(a,b){
 const left=versionParts(a),right=versionParts(b)
 for(let i=0;i<left.length;i++)if(left[i]!==right[i])return Math.sign(left[i]-right[i])
 return 0
}
function canonicalRoot(base){
 if(typeof base!=='string'||!path.isAbsolute(base))throw Error('Invalid release data root')
 const st=fs.lstatSync(base),actual=fs.realpathSync.native(base),target=path.resolve(base)
 if(!st.isDirectory()||st.isSymbolicLink()||(process.platform==='win32'?actual.toLowerCase()!==target.toLowerCase():actual!==target))throw Error('Invalid release data root')
 return actual
}
function readReceipt(file){
 let stat
 try{stat=fs.lstatSync(file)}catch(e){if(e.code==='ENOENT')return null;throw e}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>4096)throw Error('Invalid release receipt')
 const row=JSON.parse(fs.readFileSync(file,'utf8'))
 if(row?.schemaVersion!==1||row.lineage!==LINEAGE||!validVersion(row.currentVersion)||
    !(row.previousVersion===null||validVersion(row.previousVersion))||
    typeof row.existingData!=='boolean'||!Number.isSafeInteger(row.recordedAt)||row.recordedAt<0)throw Error('Invalid release receipt')
 return row
}
// Run only in the locked primary process. No profile, token, license, route,
// session or workspace file is opened, copied, repinned or transformed here.
function recordUpgrade(base,version,{now=Date.now}={}){
 if(!validVersion(version))throw Error('Invalid release version')
 const root=canonicalRoot(base),file=path.join(root,RECEIPT),prior=readReceipt(file)
 if(prior?.currentVersion===version)return {status:'unchanged',receipt:prior}
 if(prior&&compareVersions(version,prior.currentVersion)<0)return {status:'newer-receipt',receipt:prior}
 const recordedAt=now()
 if(!Number.isSafeInteger(recordedAt)||recordedAt<0)throw Error('Invalid release clock')
 const existingData=['settings.json','workspace-v1.bin','working-profiles-v1.json','working-profiles-v1'].some(name=>!!fs.lstatSync(path.join(root,name),{throwIfNoEntry:false}))
 const row={schemaVersion:1,lineage:LINEAGE,currentVersion:version,previousVersion:prior?.currentVersion??null,existingData,recordedAt}
 const tmp=file+'.'+crypto.randomUUID()+'.tmp'
 fs.writeFileSync(tmp,JSON.stringify(row),{flag:'wx',mode:0o600})
 try{fs.renameSync(tmp,file)}finally{fs.rmSync(tmp,{force:true})}
 return {status:'recorded',receipt:row}
}
function verifyBuildIdentity(pkg,config){
 const b=pkg?.build
 if(pkg?.version!=='3.0.0-preview.2'||config?.displayVersion!==pkg.version||b?.appId!==APP_ID||
    b.productName!==DATA_NAME||b.extraMetadata?.productName!==DATA_NAME||
    b.buildVersion!=='3.0.0.2'||b.directories?.output!=='release-300-preview2'||
    b.artifactName!=='Chatik-Preview-3.0.0-2.${ext}'||b.win?.artifactName!==b.artifactName||
    !b.files?.includes('main/release-contract.js'))throw Error('Release identity contract changed')
 return true
}
module.exports={APP_ID,DATA_NAME,LINEAGE,RECEIPT,validVersion,regionAdvisory,compareVersions,recordUpgrade,verifyBuildIdentity}
