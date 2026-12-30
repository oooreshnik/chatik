'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
class Node{constructor(){this.children=[];this.dataset={};this.attributes={};this.value='';this.events={}}append(...n){this.children.push(...n)}prepend(n){this.children.unshift(n)}setAttribute(k,v){this.attributes[k]=v}removeAttribute(k){delete this.attributes[k];if(k==='data-state')delete this.dataset.state}addEventListener(k,f){this.events[k]=f}}
test('real synchronous draft transaction, no delayed write or submit; scope and conflicts clear',async()=>{
 global.document={createElement:()=>new Node()}
 const {mountVoiceDraftFeedback}=await import('../renderer/voice-draft-feedback.mjs')
 const host=new Node(),input=new Node();let scope={profileId:'a',root:'r',chatId:'1'},enabled=true
 const ui=mountVoiceDraftFeedback({host,input,getScope:()=>scope,allowed:()=>enabled,duration:20}),badge=host.children[0]
 assert.equal(ui.apply(scope,'поручение',()=>{assert.equal(badge.dataset.state,'writing');input.value='поручение'}),true)
 assert.equal(input.value,'поручение');assert.equal(badge.dataset.state,'written');assert.match(badge.children[1].textContent,/не отправлено/)
 assert.equal(ui.apply({...scope,chatId:'other'},'bad',()=>assert.fail('stale action')),false)
 assert.equal(badge.hidden,true);assert.equal(input.value,'поручение')
 assert.equal(ui.apply(scope,'new',()=>{scope={...scope,chatId:'2'}}),false);assert.equal(badge.hidden,true)
 assert.equal(ui.apply(scope,'new',()=>{input.value='new'}),true);input.events.input();assert.equal(badge.hidden,true)
 assert.equal(ui.apply(scope,'new',()=>{input.value='new'}),true);enabled=false;ui.sync();assert.equal(badge.hidden,true)
 enabled=true;assert.throws(()=>ui.apply(scope,'bad',()=>{throw Error('write')}));assert.equal(badge.hidden,true)
 assert.equal(ui.apply(scope,'new',()=>{input.value='new'}),true);await new Promise(r=>setTimeout(r,40));assert.equal(badge.hidden,true);assert.equal(input.value,'new')
})
