'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const studio=require('../main/game-studio');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-game-studio-'));
let n=0;const check=(name,f)=>{f();n++;console.log('PASS '+name)};
function d(name){const x=path.join(temp,name);fs.mkdirSync(x);return x}
const skills={skills:[{id:'game-loop',title:'Loop',mode:'game'},{id:'game-assets',title:'Assets',mode:'game'},{id:'code-delivery',title:'Code',mode:'code'}],effectiveIds:['game-loop']};
try{
 const godot=d('godot');fs.writeFileSync(path.join(godot,'project.godot'),'[application]');
 const unreal=d('unreal');fs.writeFileSync(path.join(unreal,'My Game.uproject'),'{}');
 const unity=d('unity');fs.mkdirSync(path.join(unity,'Assets'));fs.mkdirSync(path.join(unity,'ProjectSettings'));fs.writeFileSync(path.join(unity,'ProjectSettings','ProjectVersion.txt'),'x');
 const empty=d('empty'),mixed=d('mixed');fs.writeFileSync(path.join(mixed,'project.godot'),'x');fs.writeFileSync(path.join(mixed,'Game.uproject'),'{}');
 check('Godot marker',()=>assert.equal(studio.detectProject(godot).engine,'godot'));
 check('Unreal marker',()=>assert.equal(studio.detectProject(unreal).engine,'unreal'));
 check('Unity explicit marker',()=>assert.equal(studio.detectProject(unity).engine,'unity'));
 check('unknown/mixed never guessed',()=>{assert.equal(studio.detectProject(empty).status,'needs-selection');assert.equal(studio.detectProject(mixed).engine,'mixed')});
 check('catalog reference-only + Unity filtering',()=>{const v=studio.state({root:godot,skillsView:skills});assert.equal(v.catalog.length,14);assert(v.catalog.every(x=>x.status==='catalog'&&x.url.startsWith('https://github.com/')));assert.equal(v.catalog.find(x=>x.id==='unity-mcp').compatible,false);assert.equal(v.catalog.find(x=>x.id==='llm-unity').compatible,false);assert(!v.roles.find(x=>x.id==='network').tools.includes('mirror'));assert.equal(v.catalog.find(x=>x.id==='blender-mcp').compatible,true);assert.equal(studio.state({root:unity}).catalog.find(x=>x.id==='mirror').compatible,true)});
 check('effective game skill snapshot only',()=>{const v=studio.state({root:godot,skillsView:skills});assert.deepEqual(v.installedSkills.map(x=>[x.id,x.active]),[['game-loop',true],['game-assets',false]]);assert.deepEqual(v.roles.find(x=>x.id==='director').skills,['game-loop']);assert(!JSON.stringify(v).includes('code-delivery'))});
 check('manifest pathless and phase gates',()=>{const v=studio.state({root:unreal});assert.equal(v.manifest.engine,'unreal');assert.equal(v.manifest.schema,'chatik.game-studio');assert.equal(v.phases.length,5);assert(!JSON.stringify(v).includes(temp));assert(v.phases.every(x=>x.gate))});
 check('only game-mode prompt modified',()=>{const orig='build';assert.equal(studio.appendContext(orig,{root:godot,workMode:'code'}),orig);assert.equal(studio.appendContext(orig,{root:godot,workMode:'slides'}),orig);const s=studio.appendContext(orig,{root:godot,workMode:'game',skillsView:skills});assert(s.startsWith(orig+'\n\n'));assert(s.includes('godot'));assert(s.includes('game-loop'));assert(!s.includes('game-assets'));assert(!s.includes('github.com'));assert(s.length<2000)});
 check('unknown game asks, no engine migration',()=>{const s=studio.appendContext('plan',{root:empty,workMode:'game'});assert(s.includes('не определён'));assert(s.includes('не мигрируй автоматически'))});
 check('bounded scan fails closed',()=>{const full=d('full');for(let i=0;i<513;i++)fs.writeFileSync(path.join(full,'f'+i),'');assert.equal(studio.detectProject(full).status,'needs-selection');assert.equal(studio.detectProject(full).scanLimited,true)});
 console.log(n+' checks PASS');
}finally{fs.rmSync(temp,{recursive:true,force:true})}

