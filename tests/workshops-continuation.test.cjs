'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os');
const c=require('../main/mode-catalog'),{registry,guide}=require('../main/workshops'),m=require('../main/mode-manifest'),{SkillsLibrary}=require('../main/skills-library');
test('30 scoped original workshop harnesses; protected mode remains gated',()=>{
 assert.equal(c.MODES.length,30);assert.equal(Object.keys(registry).length,30);
 for(const x of c.MODES){const w=registry[x.id];assert.ok(w&&w.skill.startsWith('chatik-'));assert.ok(w.fields.length>=2&&w.steps.length>=3&&w.tests.length>=2&&w.tools.length>=1);assert.ok(guide(x.id).includes(w.skill));}
 assert.equal(m.modeManifest().modes.length,29);
 assert.equal(m.modeManifest().modes.filter(x=>x.execution==='existing-mode').length,29);
 assert.equal(m.modeManifest({neuroofficeEnabled:true}).modes.length,30);
 const l=new SkillsLibrary(path.join(os.tmpdir(),'chatik22-unwritten-regression-profile'));
 const root=path.join(os.tmpdir(),'chatik22-unwritten-regression-project'),v=l.view(root);
 const skills=v.skills.filter(x=>x.id.startsWith('builtin-chatik-'));
 assert.equal(skills.length,29);assert.equal(new Set(skills.map(x=>x.mode)).size,29);
 for(const row of skills){assert.ok(l.detail(row.id).instructions.includes(registry[row.mode].skill));if(row.mode!=='code')assert.ok(l.buildPrompt(root,'Test request',{workMode:row.mode}).includes(registry[row.mode].skill));}
});
test('intent: delivery format outranks topic, conservative explicit recommendations',()=>{
 const expect=(text,expected,currentMode='general')=>assert.deepEqual(m.suggest({text,currentMode}).map(x=>x.modeId),expected,text);
 expect('Хочу путешествие в Китай, помоги подобрать билеты',['travel']);
 expect('Сделай сайт о путешествиях',['web-dev']);
 expect('Создай мобильную игру',['game']);
 expect('Создай мобильное приложение',['mobile-dev']);
 expect('Подготовь ролик о путешествии',['video-edit']);
 expect('Создай web site about travel',['web-dev']);
 expect('Не делай сайт, а подбери билеты',['travel']);
 expect('Не надо делать сайт',[]);
 expect('Создай игру и сделай презентацию',['game','slides']);
 expect('Создай сайт и спланируй поездку',['web-dev','travel']);
 expect('Автоматизируй заявки',['automation']);
 expect('Создай игру',[],'game');
 expect('Нейроофис',[]);
 expect('привет',[]);
 assert.equal(m.recommendMode({text:'Создай игру и сделай презентацию',currentMode:'game'}),null);
 assert.ok(m.suggest({text:'Создай сайт',currentMode:'general'}).every(x=>x.state==='available'&&x.tools.length>0));
 assert.equal(m.providerCapabilities().providers.find(x=>x.id==='antigravity').state,'planned');
});
test('local workshops calculate only supplied values, validate dates, no real prices',async()=>{
 const {localCheck}=await import('../renderer/workshop-tools.mjs');
 const route=registry.travel;
 const results=localCheck(route,{first:'Москва',second:'Пекин',data:'Сиань',depart:'2027-04-04',back:'2027-04-14',amounts:'12000 5000'});
 assert.ok(results.some(x=>x.includes('10')));assert.ok(results.some(x=>x.includes('17')));assert.ok(results.some(x=>x.includes('не проверялись')));
 assert.throws(()=>localCheck(route,{first:'A',second:'B',depart:'2027-02-31',back:'2027-04-14'}));
 assert.throws(()=>localCheck(route,{first:'A',second:'B',depart:'2027-04-14',back:'2027-04-04'}));
 assert.throws(()=>localCheck(registry['image-gen'],{option:'0:0'}));
 assert.throws(()=>localCheck(registry['design-brand'],{paper:'#12',ink:'#FFFFFF'}));
 assert.ok(localCheck(registry.automation,{first:'Webhook',second:'Queue',keys:'id,status',data:'{"id":1}'}).some(x=>x.includes('status')));
 assert.ok(localCheck(registry.lottie,{rate:60,length:4}).some(x=>x.includes('240')));
});
