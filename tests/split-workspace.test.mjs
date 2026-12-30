import assert from 'node:assert/strict'
import {workspaceScope,sameProject,secondaryChats,normalizeDivider} from '../renderer/split-workspace.mjs'
const scope=workspaceScope({allowed:true,profileId:'primary',projectId:'p',root:'C:/mock',chatId:'a',epoch:'e',egoAllowed:true})
assert(scope);assert.equal(workspaceScope({...scope,allowed:false}),null);assert.equal(workspaceScope({...scope,allowed:true,chatId:null}),null)
assert.equal(sameProject(scope,{...scope,chatId:'b'}),true);assert.equal(sameProject(scope,{...scope,profileId:'foreign'}),false)
const row={id:'b',root:'C:/mock',projectId:'p',profileId:'primary',title:'Second',active:true,status:'thinking',provider:'codex',messages:[{role:'system',text:'not visible'},{role:'assistant',text:'actual text'},{role:'user',text:'question'}]}
const views=secondaryChats(scope,[row,{...row,id:'foreign',profileId:'different'},{...row,id:'other-root',root:'C:/else'},{...row,id:'other-project',projectId:'else'},{...row,id:'a'},{...row,id:'b'}])
assert.deepEqual(views.map(x=>x.id),['b']);assert.equal(views[0].messages.length,2);assert.equal(views[0].active,true)
assert.equal(normalizeDivider(-5),30);assert.equal(normalizeDivider(100),70);assert.equal(normalizeDivider(NaN),52)
console.log('split-workspace scope/project/profile, visible user/assistant only, active truth, divider bounds PASS')

