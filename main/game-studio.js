'use strict';
// Reference-only Game Studio catalog. No network, process launch, installs or code
// from linked repositories. Existing project-bound skills remain the only loaded skills.
const fs=require('node:fs'),path=require('node:path');
const PRIMARY=['godot','unreal'];
const ENGINES=new Set(['godot','unreal','unity','unknown','mixed']);
const CATALOG=[
 ['director','Game Studio Director','https://github.com/Donchitos/Claude-Code-Game-Studios','workflow',['godot','unreal','unity'],'Иерархия ролей, project.yaml, рабочие этапы; архитектурный ориентир Claude Code, не готовая интеграция Чатика.'],
 ['unity-mcp','Unity MCP','https://github.com/CoplayDev/unity-mcp','engine',['unity'],'Только Unity Editor; не MCP для Godot или Unreal.'],
 ['infinigen','Infinigen','https://github.com/princeton-vl/infinigen','world',['godot','unreal','unity'],'Процедурная генерация 3D-мира; отдельно проверить экспорт и масштаб.'],
 ['blender-mcp','Blender MCP','https://github.com/ahujasid/mcp-for-blender','asset',['godot','unreal','unity'],'Сторонний community plugin для Blender, не официальный Blender Foundation; требуется отдельная установка и проверка разрешений.'],
 ['trellis2','TRELLIS.2','https://github.com/microsoft/TRELLIS.2','asset',['godot','unreal','unity'],'Генерация 3D; проверить зависимости GPU, модель и лицензию, затем импорт.'],
 ['unirig','UniRig','https://github.com/VAST-AI-Research/UniRig','rig',['godot','unreal','unity'],'Автоматический скелет; проверка rig, веса, формат экспорта.'],
 ['hy-motion','HY-Motion 1.0','https://github.com/Tencent-Hunyuan/HY-Motion-1.0','motion',['godot','unreal','unity'],'Генерация движения; требуется отдельный ретаргет на rig выбранного движка.'],
 ['llm-unity','LLMUnity','https://github.com/undreamai/LLMUnity','npc',['unity'],'Unity-специфичный NPC инструмент; не подходит напрямую для Godot/Unreal.'],
 ['kokoro','Kokoro','https://github.com/hexgrad/kokoro','voice',['godot','unreal','unity'],'TTS; языки, лицензия, производительность и импорт требуют проверки.'],
 ['ace-step','ACE-Step 1.5','https://github.com/ACE-Music/ACE-Step-1.5','music',['godot','unreal','unity'],'Внешняя музыкальная модель в каталоге; не установлена и не вызывается. Права и доступ проверять отдельно.'],
 ['hunyuan-foley','HunyuanVideo-Foley','https://github.com/Tencent-Hunyuan/HunyuanVideo-Foley','sfx',['godot','unreal','unity'],'Генерация Foley по видео; отдельная модель, проверка прав/экспорта.'],
 ['mirror','Mirror','https://github.com/MirrorNetworking/Mirror','network',['unity'],'Unity networking, не сетевой слой Godot или Unreal.'],
 ['autopilot','Autopilot','https://github.com/ramenvr/autopilot','playtest',['godot','unreal','unity'],'Референс внешнего игрового агента; не доказана совместимость с конкретной игрой, не должен выполнять внешние действия без разрешения.'],
 ['hyperframes','HyperFrames','https://github.com/heygen-com/hyperframes','trailer',['godot','unreal','unity'],'Видеопроизводство, HTML→MP4; отдельно от движка и без автопубликации.']
].map(([id,title,url,scope,engines,note])=>Object.freeze({id,title,url,scope,engines:Object.freeze(engines),status:'catalog',note}));
const PHASES=[
 {id:'plan',title:'Концепция',gate:'Цель, аудитория, игровой цикл, целевой движок и проверяемые критерии.'},
 {id:'prototype',title:'Прототип',gate:'Одна играемая вертикальная механика; no destructive migration.'},
 {id:'production',title:'Производство',gate:'Роли, ассеты с правами, интеграция в выбранный проект, размер и производительность.'},
 {id:'review',title:'Проверка',gate:'Фактический playtest, воспроизводимые сценарии, результат/ограничения и откат.'},
 {id:'delivery',title:'Поставка',gate:'Сборка и артефакты только после проверки; нет публикации без отдельного согласия.'}
].map(Object.freeze);
const ROLES=[
 {id:'director',title:'Режиссёр игры',phase:'plan',tools:['director'],skills:['game-loop','game-architecture']},
 {id:'gameplay',title:'Геймплей / движок',phase:'prototype',tools:['unity-mcp'],skills:['game-prototype','game-architecture']},
 {id:'world',title:'Мир и уровни',phase:'production',tools:['infinigen','blender-mcp'],skills:['game-assets']},
 {id:'character',title:'3D, rig и motion',phase:'production',tools:['trellis2','unirig','hy-motion','blender-mcp'],skills:['game-assets']},
 {id:'npc',title:'NPC и диалоги',phase:'production',tools:['llm-unity','kokoro'],skills:['game-architecture']},
 {id:'audio',title:'Звук',phase:'production',tools:['kokoro','ace-step','hunyuan-foley'],skills:['game-assets']},
 {id:'network',title:'Мультиплеер',phase:'production',tools:['mirror'],skills:['game-architecture']},
 {id:'qa',title:'Playtest и QA',phase:'review',tools:['autopilot'],skills:['game-playtest']},
 {id:'trailer',title:'Поставка и трейлер',phase:'delivery',tools:['hyperframes'],skills:[]}
].map(r=>Object.freeze({...r,tools:Object.freeze(r.tools),skills:Object.freeze(r.skills)}));
function ordinary(p,dir=false){
 try{const x=fs.lstatSync(p);return !x.isSymbolicLink()&&(dir?x.isDirectory():x.isFile())}catch{return false}
}
function detectProject(root){
 const fallback={engine:'unknown',markers:[],status:'needs-selection'};
 if(typeof root!=='string'||!root||!ordinary(root,true))return fallback;
 const markers=[],engines=new Set();
 const marker=(engine,name)=>{engines.add(engine);markers.push(name)};
 if(ordinary(path.join(root,'project.godot')))marker('godot','project.godot');
 if(ordinary(path.join(root,'ProjectSettings'),true)&&ordinary(path.join(root,'ProjectSettings','ProjectVersion.txt'))&&ordinary(path.join(root,'Assets'),true))marker('unity','ProjectSettings/ProjectVersion.txt');
 let dir,truncated=false;
 try{
  dir=fs.opendirSync(root);
  for(let n=0;;n++){
   const entry=dir.readSync();if(!entry)break;
   if(n>=512){truncated=true;break}
   if(entry.isFile()&&!entry.isSymbolicLink()&&/^[\p{L}\p{N}_. -]{1,120}\.uproject$/iu.test(entry.name)&&ordinary(path.join(root,entry.name)))marker('unreal',entry.name);
  }
 }catch{return fallback}finally{try{dir?.closeSync()}catch{}}
 if(truncated)return {engine:'unknown',markers:markers.slice(0,8),status:'needs-selection',scanLimited:true};
 const engine=engines.size===1?[...engines][0]:engines.size>1?'mixed':'unknown';
 return {engine,markers:markers.slice(0,8),status:engines.size===1?'detected':'needs-selection'};
}
function skillsSnapshot(view){
 const effective=new Set(Array.isArray(view?.effectiveIds)?view.effectiveIds:[]);
 return (Array.isArray(view?.skills)?view.skills:[]).filter(s=>s&&typeof s.id==='string'&&(s.mode==='game'||String(s.id).startsWith('game-'))).slice(0,32).map(s=>({id:s.id,title:String(s.title||s.id).slice(0,100),active:effective.has(s.id)}));
}
function manifest(project){
 return {schema:'chatik.game-studio',version:1,engine:project.engine,engineSelection:project.status,phase:'plan',markers:project.markers.slice()};
}
function state({root,skillsView}={}){
 const project=detectProject(root);const active=skillsSnapshot(skillsView);
 return {studio:'game-studio',version:1,project:{...project,primaryEngines:PRIMARY.slice()},manifest:manifest(project),
 phases:PHASES.map(x=>({...x})),roles:ROLES.map(r=>({...r,tools:r.tools.filter(id=>{const c=CATALOG.find(x=>x.id===id);return project.status!=='detected'||c.engines.includes(project.engine)}),skills:r.skills.filter(id=>active.some(s=>s.id===id&&s.active))})),
 catalog:CATALOG.map(x=>({...x,engines:x.engines.slice(),compatible:project.status==='detected'?x.engines.includes(project.engine):null})),installedSkills:active,
 limitations:['Каталог ссылок, не установленные инструменты.','Unreal и Godot — первичный выбор; Unity только для явного Unity-проекта.','Дополнительный неизвестный 3D-инструмент — уточнить; не подменять догадкой.']};
}
function appendContext(base,{root,workMode,skillsView}={}){
 if(workMode!=='game')return base;
 if(typeof base!=='string'||!base.trim())throw Error('Game Studio: empty prompt');
 const p=detectProject(root),a=skillsSnapshot(skillsView).filter(s=>s.active).map(s=>s.id).slice(0,4);
 const engine=p.status==='detected'?p.engine:'не определён — сначала уточни/проверь выбранный проект; не мигрируй автоматически';
 return base+'\n\n[Game Studio 1.9.3 — текущий игровой проект]\n'+
  'Движок: '+engine+'. Приоритет: существующий движок, новое решение Godot/Unreal после выбора владельца; Unity только для Unity-проекта. '+
  'Действуй как режиссёр: одна задача и одна проверяемая стадия за раз (концепция, играемый прототип, производство, playtest, поставка). '+
  'Сначала цель и критерий готовности; затем минимальная реализация, проверяемый результат, известные ограничения и безопасный откат. '+
  'Используй только применимые уже активные скиллы текущего профиля'+(a.length?' ('+a.join(', ')+')':' (не подтверждены)')+
  '; не загружай всю библиотеку. Внешние репозитории каталога — справка, не установленные инструменты: не устанавливай/не исполняй их автоматически, проверяй права, зависимости, экспорт и совместимость. '+
  'Не запускай движок, не покупай модели/ассеты, не вызывай платные сервисы или публикации без разрешения. Сохрани текущий корень, доступ и чужие изменения.';
}
module.exports={state,detectProject,appendContext,manifest,skillsSnapshot};

