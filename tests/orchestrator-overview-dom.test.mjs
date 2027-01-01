import assert from 'node:assert/strict'
import {test} from 'node:test'
import {webcrypto} from 'node:crypto'
globalThis.crypto??=webcrypto
class Node{
 constructor(tag){this.tagName=tag.toUpperCase();this.className='';this.children=[];this.dataset={};this.style={};this.attributes={};this.value='';this._text='';this.checked=false;this.hidden=false;this.disabled=false}
 set textContent(v){this._text=String(v);this.children=[]}
 get textContent(){return this._text+this.children.map(n=>n.textContent).join(' ')}
 get options(){return this.children.filter(n=>n.tagName==='OPTION')}
 get firstElementChild(){return this.children[0]??null}
 append(...n){this.children.push(...n);for(const x of n)x.parentElement=this}
 replaceChildren(...n){this.children=[];this._text='';this.append(...n)}
 setAttribute(k,v){this.attributes[k]=v}
 getAttribute(k){return this.attributes[k]??null}
 querySelectorAll(q){return all(this).filter(n=>q==='input:checked'?n.tagName==='INPUT'&&n.checked:false)}
 contains(n){return !!n&&all(this).includes(n)}
 focus(){globalThis.document.activeElement=this}
}
const all=n=>[n,...n.children.flatMap(all)],find=(n,p)=>all(n).find(p),cls=(n,c)=>n.className.split(' ').includes(c)
globalThis.document={createElement:tag=>new Node(tag),activeElement:null}
const {renderOrchestratorOverview:render}=await import('../renderer/orchestrator-overview.mjs')
const {mountDispatcher,profileChannelText,channelReadinessText}=await import('../renderer/command-dispatcher.mjs')
const now=Date.now(),window={durationMins:300,remainingPercent:0,resetAt:now+60000,stale:false}
test('overview renders confirmed depleted quota even if permission denied; hides stale or unverified numbers',()=>{
 const host=new Node('main'),base={version:1,available:true,profileId:'primary',observedAt:now,local:{name:'Primary',activity:{state:'observed',count:0,rows:[]},pool:{version:1,profileId:'primary',total:1,sources:{},rows:[{source:'planner',label:'Known task',status:'active-unverified'}]},quota:null},peers:[]}
 const update=quota=>render(host,{...base,local:{...base.local,quota}})
 update({state:'blocked',permission:false,windows:[window],checkedAt:now})
 const progress=find(host,n=>n.tagName==='PROGRESS');assert(progress);assert.equal(progress.value,0);assert(host.textContent.includes('0%'));assert(host.textContent.includes('Known task'))
 update({state:'blocked',permission:false,windows:[{...window,stale:true}],checkedAt:now})
 assert(!find(host,n=>n.tagName==='PROGRESS'))
 update({state:'unverified',permission:true,windows:[window],checkedAt:now})
 assert(!find(host,n=>n.tagName==='PROGRESS'));assert(!host.textContent.includes('0%'))
 update({state:'stale',permission:true,windows:[window],checkedAt:now})
 assert(!find(host,n=>n.tagName==='PROGRESS'))
 render(host,{version:1,available:false});assert(!host.textContent.includes('Known task'))
})
test('permission panel stays discoverable while denied and never enables actions without config',async()=>{
 const host=new Node('main'),calls=[],roster=[{id:'primary',name:'Primary',current:true,running:true,status:'active'},{id:'peer',name:'Peer',running:true,status:'active'},{id:'closed',name:'Closed',running:false,status:'active'}]
 let gate='connected-mode-required',config=null,targets=null
 const state=()=>({version:1,state:gate,observedAt:Date.now()})
 const call=async(op,data)=>{calls.push([op,data]);if(op==='command-center:readiness')return state();if(op==='command-center:control-config'){if(!config)throw Error('gate denied');return {...config,readiness:state()}}if(op==='command-center:control-targets'){if(!targets)throw Error('gate denied');return targets}if(op==='command-center:schedule-list')return {profileId:'primary',rows:[]};throw Error(op)}
 const c=mountDispatcher({host,call,notify:()=>{},allowed:()=>true,profileId:()=>'primary',profiles:async()=>({profiles:roster}),openProfile:()=>{}})
 const wait=()=>new Promise(r=>setImmediate(r)),panel=()=>find(host,n=>cls(n,'ccd-permission')),checkbox=()=>find(panel(),n=>n.tagName==='INPUT'),save=()=>find(panel(),n=>n.tagName==='BUTTON'),card=id=>find(host,n=>n.dataset.profileId===id)
 c.activate();await wait()
 assert(panel()&&!panel().hidden);assert(checkbox().disabled);assert(save().disabled);assert(panel().textContent.includes(channelReadinessText(state(),null)))
 assert(card('peer').textContent.includes(profileChannelText(roster[1],null,null,state())));assert(card('closed').textContent.includes(profileChannelText(roster[2],null,null,state())))
 gate='channel-disabled';config={available:false,configurable:true,enabled:false,senders:[]};targets=[];await c.refresh(true)
 assert(!checkbox().disabled);assert(!checkbox().checked);assert(!save().disabled);assert(panel().textContent.includes(channelReadinessText(state(),config)))
 gate='checking-cli';config={...config,enabled:true};await c.refresh(true)
 assert(panel().textContent.includes(channelReadinessText(state(),config)))
 gate='local-channel-ready';config={...config,available:true};targets=[{profileId:'peer',epoch:'e1',asOf:Date.now(),busy:false,projects:[]}];await c.refresh(true)
 assert(card('peer').textContent.includes(profileChannelText(roster[1],targets[0],config,state())))
 targets=[{...targets[0],asOf:Date.now()-60000}];await c.refresh(true)
 assert(card('peer').textContent.includes(profileChannelText(roster[1],targets[0],config,state())))
 assert(!calls.some(([op])=>/control-configure|control-submit|control-confirm|codex:status/.test(op)))
 c.clear()
})
test('profile channel state separates closed, absent, local, fresh and stale evidence',()=>{
 const t={epoch:'x',asOf:now},p={running:true}
 const cases=[profileChannelText({running:false},null,null,null,now),profileChannelText(p,null,null,null,now),profileChannelText(p,{...t,local:true},null,null,now),profileChannelText(p,t,null,null,now),profileChannelText(p,{...t,asOf:now-60000},null,null,now)]
 assert.equal(new Set(cases).size,5)
})

test('remote observed quota renders as read-only percentage, unknown remote quota never renders numbers',()=>{
 const host=new Node('main'),base={version:1,available:true,profileId:'primary',observedAt:now,local:{name:'Primary',activity:{rows:[]},quota:null},peers:[]}
 const q={state:'observed',profileId:'peer',checkedAt:now,windows:[{durationMins:300,remainingPercent:65,resetAt:now+60000}]}
 render(host,{...base,peers:[{profileId:'peer',name:'Peer',quota:q}]})
 assert.equal(find(host,n=>n.tagName==='PROGRESS')?.value,65);assert(host.textContent.includes('65%'));assert(!find(host,n=>n.tagName==='BUTTON'))
 render(host,{...base,peers:[{profileId:'peer',name:'Peer',quota:{...q,state:'unknown'}}]});assert(!find(host,n=>n.tagName==='PROGRESS'))
})
