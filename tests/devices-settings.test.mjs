import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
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
test('Settings entry point is wired to read-only Devices tab',()=>{
 const html=readFileSync(new URL('../renderer/index.html',import.meta.url),'utf8'),js=readFileSync(new URL('../ui.mjs',import.meta.url),'utf8')
 assert.match(html,/data-settings-tab="devices" aria-controls="settingsDevicesPane"/)
 assert.match(html,/id="settingsDevicesPane" data-settings-page="devices" role="tabpanel" hidden/)
 assert.match(html,/id="settingsDevicesView"/)
 assert.match(js,/if\(page==='devices'\)renderDevicesSettings\(\$\('settingsDevicesView'\)\)/)
 assert.match(js,/import '\.\/renderer\/devices-settings\.css'/)
})
