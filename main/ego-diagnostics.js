'use strict'
// Diagnostics only. The installed third-party service has not established
// a Chatik profile binding, constrained tool surface, or protected routing.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const KEY='egoBrowserRequested'
const RELEASE_BLOCKERS=Object.freeze(['profile-binding-unverified','read-only-boundary-unverified','protected-route-unverified'])
function diagnostic({settings={},home=os.homedir(),platform=process.platform,stat=fs.statSync}={}){
 let installed=false
 if(platform==='win32'){
  try{installed=stat(path.join(home,'.local','share','ego','active_version_dir','ego-browser-mcp.exe')).isFile()===true}catch{}
 }
 return {connector:'ego-browser',requested:settings[KEY]===true,installed,enabled:false,
  state:platform!=='win32'?'unsupported-platform':installed?'installed-unverified':'not-detected',
  blockers:[...RELEASE_BLOCKERS],checked:'local executable presence only'}
}
function preference(settings,requested){
 if(requested!==true&&requested!==false)throw Error('Explicit boolean required')
 return {...settings,[KEY]:requested}
}
// Intentionally no command, args, URL, pipe, credentials or MCP config.
function liveConfig(){return null}
module.exports={diagnostic,preference,liveConfig,KEY}
