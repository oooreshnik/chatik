'use strict'
// A short-lived, explicitly armed permission for audio in the trusted main frame only.
let armedId=null,expires=0,used=false
function arm(wc){if(!wc||wc.isDestroyed())throw Error('Окно недоступно');armedId=wc.id;expires=Date.now()+15000;used=false}
function revoke(){armedId=null;expires=0;used=false}
function allowed(wc,url,details){
 return !!wc&&!wc.isDestroyed()&&wc.id===armedId&&Date.now()<expires&&details?.isMainFrame===true&&details.requestingUrl===url
}
function request(wc,url,details){
 if(used||!allowed(wc,url,details)||!Array.isArray(details.mediaTypes)||details.mediaTypes.length!==1||details.mediaTypes[0]!=='audio')return false
 // Do not allow a second media request from this gesture.
 used=true;return true
}
module.exports={arm,revoke,allowed,request}
