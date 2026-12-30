'use strict'
const {test}=require('node:test'),a=require('assert/strict')
const {modeManifest,recommendMode,providerCapabilities}=require('../main/mode-manifest')
test('manifest exposes local workshops, gated NeuroOffice; provider capabilities remain independent',()=>{
 const normal=modeManifest({neuroofficeEnabled:false});a.equal(normal.modes.length,29);a.equal(normal.modes.filter(x=>x.execution==='existing-mode').length,29);a.equal(normal.modes.filter(x=>x.routing==='explicit-selection').length,29)
 const internal=modeManifest({neuroofficeEnabled:true});a.equal(internal.modes.length,30);a.equal(internal.modes.filter(x=>x.execution==='existing-mode').length,30)
})
test('real game/slides/travel recommendations require explicit selection',()=>{
 a.equal(recommendMode({text:'Создай игру в Godot',currentMode:'code'}).modeId,'game')
 a.equal(recommendMode({text:'Сделай презентацию на 8 слайдов',currentMode:'code'}).modeId,'slides')
 const t=recommendMode({text:'Спланируй поездку на Байкал',currentMode:'code'});a.equal(t.modeId,'travel');a.equal(t.selectable,true);a.equal(t.state,'available');a.ok(t.tools.length)
 a.equal(recommendMode({text:'Создай игру',currentMode:'game'}),null)
})
test('unknown and tied requests do not auto-route; capability remains unknown',()=>{
 a.equal(recommendMode({text:'привет',currentMode:'code'}),null)
 a.equal(recommendMode({text:'Создай игру и сделай презентацию',currentMode:'code'}),null)
 a.equal(recommendMode({text:'Нейроофис',currentMode:'code',neuroofficeEnabled:false}),null)
 const p=providerCapabilities({codex:true});a.equal(p.providers.find(x=>x.id==='codex').state,'confirmed');a.equal(p.providers.find(x=>x.id==='claude').state,'unknown');a.equal(p.providers.find(x=>x.id==='antigravity').state,'planned')
})
