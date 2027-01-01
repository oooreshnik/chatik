import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {buildDevicesView,renderDevicesSettings} from '../renderer/devices-settings.mjs'
const now=1700000000000,profileId='primary'
const obs=(extra={})=>({version:1,source:'chatik-main-devices',profileId,observedAt:now,module:{managed:true,installed:true},devices:[],...extra})
const device=(extra={})=>({model:'m5stickc-plus2',profileId,mode:'chatik',verified:true,observedAt:now,support:'supported',pairing:'chatik-confirmed',session:'chatik-confirmed',firmwareCapability:'chatik-compatible',connection:'connected',...extra})
const build=(observation,extra={})=>buildDevicesView({profileId,now,trustedMain:true,observation,...extra})
const plus=v=>v.devices[0],s3=v=>v.devices[1]
test('unknown by default; separate unmanaged Dot Bridge and accurate hardware not firmware capabilities',()=>{
 const v=buildDevicesView()
 assert.equal(v.module.state,'unknown');assert.equal(v.external.state,'unmanaged')
 assert.equal(plus(v).voice,'unsupported');assert.equal(s3(v).voice,'hardware-capable')
 for(const d of v.devices){assert.equal(d.compatibility,'unverified');assert.equal(d.connection,'unknown')}
})
test('installation and connection are distinct, exact fresh trusted main proof only',()=>{
 const empty=build(obs());assert.equal(empty.module.state,'installed');assert.equal(plus(empty).connection,'unknown')
 const connected=build(obs({devices:[device()]}))
 assert.equal(connected.module.state,'installed');assert.equal(plus(connected).compatibility,'supported');assert.equal(plus(connected).connection,'connected')
 assert.equal(s3(connected).connection,'unknown')
 const disconnected=build(obs({devices:[device({connection:'disconnected',session:'disconnected'})]}));assert.equal(plus(disconnected).connection,'disconnected')
 const notInstalled=build(obs({module:{managed:true,installed:false}}));assert.equal(notInstalled.module.state,'not-installed')
 const unsupported=build(obs({devices:[device({support:'unsupported'})]}));assert.equal(plus(unsupported).compatibility,'unsupported');assert.equal(plus(unsupported).connection,'unknown')
 const contradiction=build(obs({module:{managed:true,installed:false},devices:[device()]}));assert.equal(contradiction.module.state,'unknown');assert.equal(plus(contradiction).connection,'unknown')
})
test('foreign profile, untrusted, invalid and stale observations never produce connected',()=>{
 const values=[
  build(obs({devices:[device()]}),{trustedMain:false}),
  build(obs({profileId:'peer',devices:[device()]})),
  build(obs({source:'renderer',devices:[device()]})),
  build(obs({observedAt:now-120001,devices:[device()]})),
  build(obs({devices:[device({observedAt:now-120001})]})),
  build(obs({devices:[device({verified:false})]})),
  build(obs({devices:[device({observedAt:now+1})]})),
  build(obs({devices:[device(),device({connection:'disconnected'})]})),
  build(obs({devices:[device({model:'unknown-model'})]}))
 ]
 for(const v of values){assert.equal(plus(v).connection,'unknown');assert.equal(v.external.state,'unmanaged')}
 assert.equal(values[3].module.state,'stale')
})
test('exact Chatik mode, profile, pairing, firmware and authenticated session are each required for connection',()=>{
 const denied=[
  {profileId:'peer'}, {profileId:undefined}, {mode:'Dot',pairing:'dot-only'}, {mode:'Dot'}, {mode:'Chatik'}, {mode:undefined},
  {pairing:'dot-only'}, {pairing:true}, {pairing:undefined}, {session:'dot-confirmed'}, {session:'disconnected'}, {session:true}, {session:undefined},
  {firmwareCapability:'unsupported'}, {firmwareCapability:true}, {firmwareCapability:undefined}, {connection:'disconnected'}
 ]
 for(const row of denied){
  const v=build(obs({devices:[device(row)]}))
  assert.equal(plus(v).connection,'unknown',JSON.stringify(row));assert.equal(v.external.state,'unmanaged')
 }
 const noModule=build(obs({module:{managed:true,installed:false},devices:[device({mode:'Dot',pairing:'dot-only'})]}))
 assert.equal(noModule.module.state,'not-installed');assert.equal(plus(noModule).connection,'unknown')
 const safe=build(obs({devices:[device({pairingId:'PRIVATE_PAIR',sessionId:'PRIVATE_SESSION',token:'PRIVATE_TOKEN',deviceSerial:'PRIVATE_SERIAL'})]}))
 assert.equal(plus(safe).connection,'connected');assert.ok(!JSON.stringify(safe).includes('PRIVATE_'))
})
test('renderer view neither trusts/injects raw device text nor contains action placeholders',()=>{
 class Node{
  constructor(tag,doc){this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];this.dataset={};this.className='';this.textContent=''}
  append(...items){this.children.push(...items)}
  replaceChildren(...items){this.children=items}
 }
 const doc={createElement:tag=>new Node(tag,doc)},host=new Node('div',doc)
 const walk=n=>[n,...n.children.flatMap(walk)],txt=n=>walk(n).map(x=>x.textContent).join(' ')
 renderDevicesSettings(host,{profileId,now,trustedMain:true,observation:obs({devices:[device({name:'<script>PRIVATE</script>',prompt:'PRIVATE',connection:'connected'})]})})
 assert.ok(txt(host).includes('M5StickC PLUS2'));assert.ok(txt(host).includes('M5StickS3'));assert.ok(txt(host).includes('Dot Voice Bridge'))
 assert.ok(txt(host).includes('Подключён'));assert.ok(!txt(host).includes('PRIVATE'))
 assert.equal(walk(host).some(x=>['BUTTON','A','INPUT','SELECT'].includes(x.tagName)),false)
 renderDevicesSettings(host);assert.equal(host.children.length,1);assert.ok(txt(host).includes('Неизвестно'));assert.ok(!txt(host).includes('PRIVATE'))
})
test('Settings entry point is wired to owner Devices tab',()=>{
 const html=readFileSync(new URL('../renderer/index.html',import.meta.url),'utf8'),js=readFileSync(new URL('../ui.mjs',import.meta.url),'utf8')
 assert.match(html,/data-settings-tab="devices" aria-controls="settingsDevicesPane"/)
 assert.match(html,/id="settingsDevicesPane" data-settings-page="devices" role="tabpanel" hidden/)
 assert.match(html,/id="settingsDevicesView"/)
 assert.match(js,/void refreshDevices\('status'\)/)
 assert.match(js,/import '\.\/renderer\/devices-settings\.css'/)
})

// Exercise the actual Settings tab/entry source and real device DOM renderer,
// not just a string match or the standalone card renderer.
const actualUI=()=>readFileSync(new URL('../ui.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n')
const labels={refresh:'\u041e\u0431\u043d\u043e\u0432\u0438\u0442\u044c',connect:'\u041f\u043e\u0434\u043a\u043b\u044e\u0447\u0438\u0442\u044c',disconnect:'\u041e\u0442\u043a\u043b\u044e\u0447\u0438\u0442\u044c',install:'\u0423\u0441\u0442\u0430\u043d\u043e\u0432\u0438\u0442\u044c \u043c\u043e\u0434\u0443\u043b\u044c'}
const settled=()=>new Promise(r=>setImmediate(r))
function entryFixture(){
 const nodes=new Map(),calls=[],events=[],notices=[]
 class Node{
  constructor(tag,doc){this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];this.dataset={};this.className='';this.textContent='';this.listeners={};this.disabled=false;this.hidden=false;this.open=false;this.value='';this.selectedOptions=[]}
  append(...items){this.children.push(...items)}
  prepend(...items){this.children.unshift(...items)}
  replaceChildren(...items){this.children=items}
  setAttribute(k,v){this[k]=v}
  addEventListener(k,f){(this.listeners[k]??=[]).push(f)}
  dispatch(k,target){for(const f of this.listeners[k]||[])f({target})}
  contains(n){return this===n||this.children.some(c=>c.contains(n))}
  matches(sel){return sel.split(',').includes(this.tagName.toLowerCase())}
  querySelectorAll(sel){return this.children.flatMap(n=>[...(n.matches(sel)?[n]:[]),...n.querySelectorAll(sel)])}
  querySelector(sel){return this.querySelectorAll(sel)[0]||null}
  before(){} after(){} showModal(){this.open=true}
  click(){if(!this.disabled)this.onclick?.()}
 }
 const doc={createElement:tag=>new Node(tag,doc),activeElement:null}
 const $=id=>{if(!nodes.has(id))nodes.set(id,new Node('div',doc));return nodes.get(id)}
 $('otherAccount').append(new Node('summary',doc))
 const panes={},tabs={}
 for(const page of ['account','devices','models','voice']){
  const pane=panes[page]=new Node('section',doc),tab=tabs[page]=new Node('button',doc);pane.dataset.settingsPage=page;tab.dataset.settingsTab=page
 }
 panes.devices.append($('settingsDevicesView'))
 doc.querySelector=sel=>panes[/\[data-settings-page="([^"]+)"\]/.exec(sel)?.[1]]||null
 doc.querySelectorAll=sel=>sel==='[data-settings-tab]'?Object.values(tabs):sel==='[data-settings-page]'?Object.values(panes):[]
 const context=vm.createContext({document:doc,$,settingsPage:'account',settingsVoiceRead:0,state:{localTest:true,license:{plan:'pro',expires_at:'2099-01-01'}},db:{root:'C:/synthetic',workProfile:{name:'Fixture'}},codexInfo:{signed:true},lightMode:()=>false,isCodex:()=>true,settingsThemes:null,syncCurrentPlanSettings:()=>{},integrationsPanel:{refresh(){}},notify:v=>notices.push(v),error:e=>String(e),renderDevicesSettings,call:(op,payload)=>new Promise((resolve,reject)=>calls.push({op,payload:JSON.parse(JSON.stringify(payload)),resolve,reject})),api:{event:fn=>events.push(fn)}})
 const src=actualUI(),start=src.indexOf('let deviceRead='),end=src.indexOf("$('settingsTheme').onclick=",start);assert(start>=0&&end>start)
 vm.runInContext(src.slice(start,end),context)
 const evStart=src.indexOf('api.event(e=>{'),evEnd=src.indexOf(" if(e.kind==='alarm:change')",evStart);assert(evStart>=0&&evEnd>evStart)
 vm.runInContext(src.slice(evStart,evEnd)+'})',context)
 const host=$('settingsDevicesView'),button=label=>host.querySelectorAll('button').find(n=>n.textContent===label)
 const status=(extra={})=>({available:true,profileId:'primary',observedAt:Date.now(),module:'installed',pairing:'paired',connected:false,canInstall:false,canPair:false,canConnect:true,canDisconnect:false,...extra})
 return {doc,$,host,tabs,panes,calls,notices,button,status,open:()=>vm.runInContext("showSettingsDialog('devices')",context),event:()=>events[0]({kind:'devices:status'}),text:()=>{const walk=n=>[n.textContent,...n.children.flatMap(walk)];return walk(host).join(' ')}}
}
test('actual Devices settings entry requests status and renders actionable controls from trusted response, then connects explicitly',async()=>{
 const f=entryFixture();f.open();assert.equal(f.$('settings').open,true);assert.equal(f.panes.devices.hidden,false)
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].op,'devices:status');assert.deepEqual(f.calls[0].payload,{})
 assert(f.button(labels.refresh));assert(f.button(labels.connect)?.disabled)
 f.calls[0].resolve(f.status());await settled()
 assert.equal(f.button(labels.refresh).disabled,false);assert.equal(f.button(labels.connect).disabled,false)
 assert.equal(f.button(labels.install).disabled,true);assert.equal(f.button(labels.disconnect).disabled,true)
 f.button(labels.connect).click();assert.equal(f.calls.at(-1).op,'devices:connect')
 f.event();assert.equal(f.calls.length,2,'no auto-peek while explicit connect pending')
 f.calls[1].resolve(f.status({connected:true,model:'m5stickc-plus2',canConnect:false,canDisconnect:true}));await settled()
 assert.equal(f.button(labels.disconnect).disabled,false);assert.equal(f.button(labels.connect).disabled,true)
 f.event();assert.equal(f.calls.at(-1).op,'devices:peek');f.calls.at(-1).resolve(f.status({available:false,reason:'owner-required',observedAt:null,module:'unknown',pairing:'unpaired',canConnect:false}));await settled()
 assert.match(f.text(),/\u043e\u0441\u043d\u043e\u0432\u043d\u043e\u0439 \u043f\u0440\u043e\u0444\u0438\u043b\u044c Pro \u0432 \u043b\u043e\u043a\u0430\u043b\u044c\u043d\u043e\u043c \u0440\u0435\u0436\u0438\u043c\u0435/)
 assert.equal(f.button(labels.refresh).disabled,false);assert.equal(f.button(labels.connect).disabled,true)
 f.tabs.account.click();const n=f.calls.length;f.event();assert.equal(f.calls.length,n,'inactive tab ignores device events')
})
test('actual device event cached peek does not reset focused or dirty pairing fields; stale response cannot override explicit refresh',async()=>{
 const f=entryFixture();f.open();f.calls[0].resolve(f.status({pairing:'unpaired',canPair:true,canConnect:false}));await settled()
 const field=f.host.querySelectorAll('input').find(x=>x.type==='password');assert(field)
 f.doc.activeElement=field;f.event();assert.equal(f.calls.length,1)
 f.doc.activeElement=null;f.event();assert.equal(f.calls.at(-1).op,'devices:peek')
 field.value='fixture-unsent';f.host.dispatch('input',field);f.calls.at(-1).resolve(f.status());await settled()
 assert(f.host.contains(field));assert.equal(field.value,'fixture-unsent')
 f.event();assert.equal(f.calls.length,2,'dirty form suppresses auto-peek')
 f.button(labels.refresh).click();assert.equal(f.calls.at(-1).op,'devices:status')
 f.calls.at(-1).resolve(f.status({pairing:'unpaired',canPair:true,canConnect:false}));await settled()
 f.event();assert.equal(f.calls.at(-1).op,'devices:peek');const stale=f.calls.at(-1)
 f.button(labels.refresh).click();const fresh=f.calls.at(-1);assert.equal(fresh.op,'devices:status')
 fresh.resolve(f.status());await settled();stale.resolve(f.status({available:false,reason:'owner-required',canConnect:false}));await settled()
 assert.equal(f.button(labels.connect).disabled,false)
 f.$('settings').open=false;const n=f.calls.length;f.event();assert.equal(f.calls.length,n,'closed dialog ignores device events')
})
