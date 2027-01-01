'use strict'
const path=require('node:path')
const {createNativeDeviceModuleAdapter29}=require('./device-module-native-adapter-29')
const {createDevBridgeAdapter29}=require('./device-runtime-adapter-29')
const catalog=require('./device-release-catalog-29')
function createMainDeviceAdapter29({app,dialog,win}={}){
 const trustedRelease=catalog.trustedRelease,localAppDataRoot=process.env.LOCALAPPDATA
 const helperPath=app?.isPackaged?path.join(process.resourcesPath,'ChatikDeviceStageNative.exe'):path.join(app?.getAppPath()||'.','build','ChatikDeviceStageNative.exe')
 let native=null
 try{if(process.platform==='win32'&&trustedRelease&&typeof localAppDataRoot==='string')native=createNativeDeviceModuleAdapter29({localAppDataRoot,trustedRelease,executableSha256:catalog.executableSha256,executableBytes:catalog.executableBytes,helperPath,helperSha256:catalog.helperSha256,helperBytes:catalog.helperBytes})}catch{}
 return createDevBridgeAdapter29({native:native?.available===true?native:null,catalog:trustedRelease?{...trustedRelease,executableSha256:catalog.executableSha256,executableBytes:catalog.executableBytes,providerPin:catalog.providerPin}:null,chooseArchive:async()=>{
  const w=win?.();if(!w||w.isDestroyed())return null
  const r=await dialog.showOpenDialog(w,{title:'Выбрать проверенный архив Chatik Bridge',properties:['openFile'],filters:[{name:'Chatik Bridge ZIP',extensions:['zip']}]})
  return !r.canceled&&r.filePaths?.length===1?r.filePaths[0]:null
 }})
}
module.exports={createMainDeviceAdapter29}
