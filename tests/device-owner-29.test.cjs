'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createDeviceOwner29}=require('../main/device-owner-29')
const j=o=>{const b=Buffer.from(JSON.stringify(o));return Buffer.concat([Buffer.from([74,b.length>>8,b.length&255]),b])}
function fixture(){
 let o={profileId:'p1',routeEpoch:'route',ownerEpoch:'license'},allow=true,approve=true,installed=false,state='unpaired',cfg={},input,exited
 const log=[],child={writeLine:()=>true,onData:f=>{input=f},onExit:f=>{exited=f},stop:()=>log.push('stop')}
 const a={available:true,inspect:async()=>({module:installed?'installed':'not-installed',pairing:state}),install:async()=>{log.push('install');installed=true},provision:async()=>{log.push('provision');state='pending';return {pairing:state}},configure:async()=>{log.push('configure');state='configured';return {pairing:state}},verify:async()=>{log.push('verify');state='paired';return {pairing:state}},openRun:async()=>{log.push('run');return child}}
 const c=createDeviceOwner29({adapter:a,owner:()=>o,authorized:()=>allow,confirm:async k=>(log.push('confirm:'+k),approve),settings:()=>cfg,saveSettings:(_o,v)=>{cfg=v},captureVoiceScope:()=>null,voiceAuthorized:()=>false,onPCM:()=>false,now:()=>1704067200000})
 return {c,log,deny:()=>{approve=false},switchOwner:()=>{o={...o,ownerEpoch:'different'}},revoke:()=>{allow=false},send:x=>input(j(x)),exit:()=>exited()}
}
test('explicit install, pairing and connect gate actual runtime status on exact authenticated channels',async()=>{
 const f=fixture();assert.equal((await f.c.action('status')).module,'not-installed');await f.c.action('install');assert.equal(f.c.status().module,'installed');await f.c.action('pair',{host:'192.168.1.2',port:'COM5',ssid:'fixture',password:'synthetic'});assert.equal(f.c.status().pairing,'paired');await f.c.action('connect');assert.equal(f.c.status().connected,false);f.send({kind:'listening'});f.send({kind:'channel',role:'control',state:'connected'});assert.equal(f.c.status().connected,false);f.send({kind:'channel',role:'voice',state:'connected'});assert.equal(f.c.status().connected,true);assert.equal(f.c.quotaBinding().localQuotaEnabled,false);await f.c.action('consent',{localQuotaEnabled:true,notifyQuotaRestored:true});assert.equal(f.c.quotaBinding().localQuotaEnabled,true);assert.equal(f.c.quotaBinding().notifyQuotaRestored,true);await f.c.action('disconnect');assert.equal(f.c.status().connected,false)
})
test('unapproved install and malformed pairing never call backend',async()=>{const f=fixture();await f.c.action('status');f.deny();await f.c.action('install');assert(!f.log.includes('install'));await assert.rejects(f.c.action('pair',{host:'8.8.8.8',port:'COM5',ssid:'fixture',password:'synthetic'}));assert(!f.log.includes('provision'))})
test('owner swap closes device and clears consent boundary',async()=>{const f=fixture();await f.c.action('status');await f.c.action('install');await f.c.action('pair',{host:'192.168.1.2',port:'COM5',ssid:'fixture',password:'synthetic'});await f.c.action('connect');f.send({kind:'listening'});f.switchOwner();assert.equal(f.c.quotaBinding(),null);assert(f.log.includes('stop'));assert.equal(f.c.status().module,'unknown')})
