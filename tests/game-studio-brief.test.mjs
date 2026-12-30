import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {gameStudioBrief} from '../renderer/game-studio.mjs'
const require=createRequire(import.meta.url),{state}=require('../main/game-studio.js')
const {mkdtempSync,writeFileSync,mkdirSync,rmSync}=require('node:fs'),{tmpdir}=require('node:os'),{join}=require('node:path')
const root=mkdtempSync(join(tmpdir(),'chatik-game-brief-'))
try{
 const config={root,skillsView:{effectiveIds:['game-loop'],skills:[{id:'game-loop',title:'Game loop',mode:'game'},{id:'game-assets',title:'Assets',mode:'game'}]}}
 let data=state(config)
 assert.equal(data.project.status,'needs-selection')
 assert.equal(gameStudioBrief(data,{engine:'unknown',roles:['director'],goal:'test'}),'')
 assert.equal(gameStudioBrief(data,{engine:'godot',roles:['director'],goal:'   '}),'')
 const brief=gameStudioBrief(data,{engine:'godot',roles:['director','qa'],goal:'One short original game'})
 assert.match(brief,/Godot/);assert.match(brief,/One short original game/)
 assert.match(brief,/Режиссёр игры/);assert.match(brief,/Playtest и QA/);assert.doesNotMatch(brief,/Мультиплеер/)
 assert.match(brief,/не устанавливай\/не исполняй|Не мигрируй движок и не устанавливай/)
 assert.match(brief,/предварительный выбор/)
 writeFileSync(join(root,'project.godot'),'[application]\n')
 data=state(config)
 assert.equal(data.project.engine,'godot')
 assert.match(gameStudioBrief(data,{engine:'godot',roles:['director'],goal:'prototype'}),/существующий проект/)
 assert(data.installedSkills.find(x=>x.id==='game-loop').active)
 assert(!data.installedSkills.find(x=>x.id==='game-assets').active)
 assert(data.catalog.every(x=>x.status==='catalog'))
 console.log('PASS Game Studio brief: selected roles, detected vs preliminary engine, real skill state, catalog-only no automatic tool actions')
}finally{rmSync(root,{recursive:true,force:true})}
