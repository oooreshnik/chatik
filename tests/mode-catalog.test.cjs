'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const catalog=require('../main/mode-catalog');
test('curated stable cards, categories, complete descriptive fields',()=>{
 const all=catalog.publicCatalog({neuroofficeEnabled:true});
 assert.equal(all.version,1);assert.equal(all.defaultId,'code');assert.equal(all.modes.length,30);assert.equal(all.categories.length,7);
 const ids=new Set(),categories=new Set(all.categories.map(x=>x.id));assert.equal(categories.size,7);
 for(const m of all.modes){
  assert.match(m.id,/^[a-z][a-z0-9-]{1,39}$/);assert(!ids.has(m.id));ids.add(m.id);assert(categories.has(m.category));
  for(const key of ['label','purpose','availabilityNote','statusLabel','mascot']){assert.equal(typeof m[key],'string');assert(m[key].length);}
  assert(m.requirements.length&&m.requirements.every(r=>typeof r.id==='string'&&typeof r.label==='string'&&['skill','tool','permission'].includes(r.kind)));
  assert.equal(m.examples.length,2);assert(m.examples.every(e=>typeof e.title==='string'&&typeof e.prompt==='string'&&e.prompt.length>10));
  assert.match(m.style.accent,/^#[0-9a-f]{6}$/i);assert.match(m.style.icon,/^[A-Za-z0-9]+$/);
  assert(m.keywords.length>=3&&m.keywords.every(x=>typeof x==='string'));
 }
 for(const id of categories)assert(all.modes.some(m=>m.category===id));
 for(const id of ['general','code','game','slides','neurooffice','image-gen','music-gen','audio-studio','video-edit','shorts','lifestyle','travel','teacher','education','language','animation-3d','design-brand','web-dev','mobile-dev','marketing','analytics','business','organizer','finance-edu','research','writing'])assert(ids.has(id));
});
test('all local workshops; restricted NeuroOffice opt-in stays private',()=>{
 const visible=catalog.publicCatalog();
 assert.equal(visible.modes.length,29);assert(!visible.modes.some(m=>m.id==='neurooffice'));
 assert.equal(visible.modes.filter(m=>m.selectable).length,29);
 const internal=catalog.publicCatalog({neuroofficeEnabled:true});
 assert.equal(internal.modes.filter(m=>m.selectable).length,30);
 assert.equal(catalog.isSelectableMode('neurooffice'),false);assert.equal(catalog.isSelectableMode('neurooffice',{neuroofficeEnabled:true}),true);
 assert.equal(catalog.isSelectableMode('neurooffice',{neuroofficeEnabled:1}),false);
});
test('local selection does not grant tool permissions or unknown IDs',()=>{
 const publicView=catalog.publicCatalog({tools:{'music-generation':true,'image-generation':true,'video-editor':true}});
 assert.deepEqual(publicView,catalog.publicCatalog());
 for(const m of publicView.modes.filter(x=>!['code','game','slides'].includes(x.id))){
  assert.equal(m.selectable,true);assert(m.requirements.every(r=>r.state==='unknown'));
 }
 for(const m of publicView.modes.filter(x=>x.kind==='planned')){
  assert.equal(m.availability,'planned');assert.equal(m.selectable,false);assert.equal(m.statusLabel,'В разработке');
  assert(m.requirements.every(r=>r.state==='planned'));assert.equal(catalog.isSelectableMode(m.id,{neuroofficeEnabled:true}),false);
 }
 for(const x of ['__proto__','constructor','../code','unknown',null,{}]){assert.equal(catalog.getMode(x),null);assert.equal(catalog.isSelectableMode(x),false)}
});
test('no persona/harness runtime or route export; clone isolation',()=>{
 assert.equal(catalog.modePrompt,undefined);assert.equal(catalog.routeIntent,undefined);assert.equal(catalog.isMode,undefined);
 const a=catalog.publicCatalog();for(const m of a.modes){assert(!Object.hasOwn(m,'persona'));assert(!Object.hasOwn(m,'harness'))}
 const before=catalog.publicCatalog();a.modes[0].label='changed';a.modes[0].examples[0].prompt='changed';a.modes[0].requirements[0].label='changed';a.categories[0].label='changed';
 assert.deepEqual(catalog.publicCatalog(),before);
 assert(Object.isFrozen(catalog.MODES)&&Object.isFrozen(catalog.MODES[0].examples));
});

