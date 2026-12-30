import assert from 'node:assert/strict'
import {normalizeMark,cropBounds,scopeKey,feedbackDraft,rasterHash} from '../renderer/visual-feedback.mjs'
const scope={profileId:'a',projectId:'p',chatId:'c',root:'R',epoch:'e'}
assert(scopeKey(scope))
assert.notEqual(scopeKey(scope),scopeKey({...scope,chatId:'d'}))
assert.equal(scopeKey({...scope,projectId:''}),'')
assert.equal(normalizeMark('rect',{x:.1,y:.1},{x:.101,y:.8}),null)
assert.equal(normalizeMark('arrow',{x:.1,y:.1},{x:.101,y:.101}),null)
let a=normalizeMark('rect',{x:1.2,y:-.2},{x:.3,y:.7},'a'.repeat(600))
assert.equal(a.a.x,1);assert.equal(a.a.y,0);assert.equal(a.note.length,500)
let b=cropBounds([a]);assert(b.x<=.3&&b.y===0&&b.x+b.w===1)
assert(feedbackDraft('a.png','f'.repeat(64),[a]).includes('100%, 0%'))
const source='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4xkAAAAASUVORK5CYII='
assert.match(await rasterHash(source),/^[a-f0-9]{64}$/)
await assert.rejects(()=>rasterHash('data:image/svg+xml;base64,YQ=='))
console.log('PASS visual feedback normalized geometry, scope, hash, draft and invalid raster')
