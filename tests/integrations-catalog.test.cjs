'use strict'
const assert=require('node:assert/strict')
const {catalog,validate,exportOutline}=require('../main/integrations-catalog')
const skillsView={modes:[{id:'code'},{id:'game'},{id:'slides'}],effectiveIds:['builtin-code-delivery'],
 skills:[['builtin-code-delivery','code'],['builtin-safe-work','all'],['builtin-architecture','code'],['builtin-slides-story','slides'],['builtin-slides-layout','slides']].map(([id,mode])=>({id,mode,title:id,builtin:true}))}
const view=catalog({skillsView,github:{eligible:true,bound:true},ego:{installed:true,enabled:true}})
assert.deepEqual(view.roles.map(r=>r.id),['developer','architect','presentation-editor'])
assert.equal(view.integrations[0].state,'bound');assert.equal(view.integrations[1].enabled,false)
assert.equal(catalog().integrations[0].state,'unavailable')
assert.equal(catalog({github:{eligible:true}}).integrations[0].state,'not-connected')
assert.equal(catalog({skillsView:{...skillsView,skills:skillsView.skills.map(s=>({...s,builtin:false}))}}).roles.length,0)
const raw=exportOutline(['developer','architect'],view)
assert.deepEqual(validate(raw,view).steps,[{role:'developer'},{role:'architect'}])
assert.throws(()=>validate(raw,catalog()),/недоступна/)
for(const invalid of [
 '{"format":"chatik-workflow-outline","version":1,"steps":[]}',
 '{"format":"chatik-workflow-outline","version":1,"steps":[{"role":"developer","command":"x"}]}',
 '{"format":"chatik-workflow-outline","version":1,"steps":[{"role":"developer","__proto__":{}}]}',
 '{"format":"chatik-workflow-outline","version":1,"steps":[{"role":"none"}]}',
 '{"format":"chatik-workflow-outline","version":2,"steps":[{"role":"developer"}]}',
 '{"format":"chatik-workflow-outline","version":1,"steps":[{"role":"developer"}],"key":"secret"}',
 'x'.repeat(4097),'[]'
])assert.throws(()=>validate(invalid,view))
assert.throws(()=>exportOutline(Array(9).fill('developer'),view))
assert.throws(()=>exportOutline(['unknown'],view))
assert(!raw.includes('secret'))
console.log('integrations-catalog: role availability, connector truthfulness, schema allowlist and size verified')
