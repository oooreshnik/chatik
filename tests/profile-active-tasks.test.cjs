'use strict'
const assert=require('node:assert/strict')
const {describeView}=require('../main/profile-command-broker')
const {snapshot}=require('../main/active-projects')
const db={chats:[{id:'a',root:'profileA',projectId:'p1',title:'Real chat A'},{id:'b',root:'profileB',projectId:'p2',title:'Real chat B'}],projectRegistry:[{id:'p1',root:'profileA',name:'Project one',status:'active'},{id:'p2',root:'profileB',name:'Project two',status:'active'}]}
const turns=[{chatId:'a',root:'profileA',turnId:'one',provider:'codex',status:'editing',started:true,startedAt:1000,raw:'never share'},{chatId:'b',root:'profileB',turnId:'two',provider:'claude',status:'preparing',started:false},{chatId:'a',root:'profileA',turnId:'gone',provider:'codex',status:'completed',ended:true}]
const actual=snapshot(db,turns,null)
assert.equal(actual.known,true);assert.equal(actual.rows.length,2)
const view=describeView({projects:[],busy:true,tasksKnown:true,activeTasks:actual.rows})
assert.equal(view.tasksKnown,true);assert.deepEqual(view.activeTasks.map(x=>[x.projectId,x.chatId,x.turnId,x.chatTitle]),[['p1','a','one','Real chat A'],['p2','b','two','Real chat B']]);assert.equal(view.activeTasks[1].providerStarted,false)
assert(!JSON.stringify(view).includes('profileA'));assert(!JSON.stringify(view).includes('never share'))
assert.deepEqual(describeView(view),view)
assert.equal(describeView({projects:[],busy:false}).tasksKnown,undefined)
assert.equal(describeView({projects:[],busy:false,tasksKnown:true,activeTasks:[]}).tasksKnown,true)
let sensitive={...actual.rows[0],chatTitle:'token: secret-fixture',projectName:'C:\\private\\path'}
assert.equal(describeView({tasksKnown:true,activeTasks:[sensitive]}).activeTasks[0].chatTitle,'')
assert.equal(describeView({tasksKnown:true,activeTasks:[sensitive]}).activeTasks[0].projectName,'')
assert.equal(describeView({tasksKnown:true,activeTasks:[{...sensitive,status:'cancelled'}]}).tasksKnown,undefined)
assert.equal(describeView({tasksKnown:true,activeTasks:[sensitive,sensitive]}).tasksKnown,undefined)
assert.equal(snapshot(db,turns.map(t=>({...t,ended:true})),null).rows.length,0)
console.log('PASS profile tasks: multi-project actual status, explicit zero vs unavailable, no paths/raw, preparation, finished exclusion, canonical signed descriptor, redaction and duplicate rejection')
