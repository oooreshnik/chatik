'use strict'
// Test-only in-process broker. Not a real service or a production code path.
// Models GitHub broker lifecycle without opening a network/IPC socket.
function createMockBroker({active,readStatus}){
 let closed=false
 function request(name,args={}){
  if(closed||!active())throw Error('Mock broker inactive')
  if(name!=='ego_status'||!args||Object.getPrototypeOf(args)!==Object.prototype||Object.keys(args).length)throw Error('Tool not allowed')
  return readStatus()
 }
 return {config:null,request,close(){closed=true}}
}
module.exports={createMockBroker}
