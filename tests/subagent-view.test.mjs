import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeChild,elapsedChild} from '../renderer/subagent-view.mjs'
const scope={profileId:'primary',projectId:'project',chatId:'chat'},base={id:'child',chatId:'chat',projectId:'project',provider:'codex',access:'read',role:'review',status:'running',label:'Review',color:'violet',icon:'diamond',startedAt:1000,updatedAt:1500,result:'<script>literal output</script>',events:[{label:'Command',phase:'completed',durationMs:42,raw:'SECRET'}],raw:'SECRET'}
test('renderer accepts only exact current child scope and typed metadata, preserves literal safe output',()=>{
 const r=normalizeChild(base,scope);assert(r);assert.equal(r.color,'violet');assert.equal(r.icon,'diamond');assert.equal(r.result,base.result);assert(!JSON.stringify(r).includes('SECRET'));assert.equal(elapsedChild(r,61000),'01:00')
 assert.equal(normalizeChild(base,{...scope,chatId:'other'}),null);assert.equal(normalizeChild({...base,provider:'claude'},scope),null);assert.equal(normalizeChild({...base,access:'write'},scope),null);assert.equal(normalizeChild({...base,status:'made-up'},scope),null)
 const final=normalizeChild({...base,status:'completed',endedAt:61000,terminalVerified:true},scope);assert.equal(elapsedChild(final,200000),'01:00');assert(final.terminalVerified)
})
