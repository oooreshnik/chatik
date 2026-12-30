import test from 'node:test'
import assert from 'node:assert/strict'
import {composeBrief,recommendations} from '../renderer/combined-brief.mjs'
import catalog from '../main/mode-catalog.js'

test('only supported, explicitly selected companion tasks enter the draft',()=>{
 const choices={'web-dev':{enabled:true,text:'Мой сайт'},'design-brand':{enabled:false,text:'Черновик'},neurooffice:{enabled:true,text:'Внутренний режим'}}
 const build=()=>composeBrief('Игра','game',choices,id=>catalog.getMode(id).label)
 assert.match(build(),/2\. Веб-разработка — Мой сайт/)
 assert.doesNotMatch(build(),/Черновик|Внутренний/)
 choices['design-brand'].enabled=true
 assert.match(build(),/3\. Дизайн и брендинг — Черновик/)
 choices['web-dev'].text='  '
 assert.throws(build,/описание/)
})
test('unrelated modes and empty selections leave the brief unchanged',()=>{
 assert.deepEqual(recommendations('travel'),[])
 assert.deepEqual(recommendations('constructor'),[])
 assert.equal(composeBrief('Текст','web-dev',{}),'Текст')
})
