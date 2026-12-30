import assert from 'node:assert/strict';
import {buildTimeline} from '../renderer/command-timeline.mjs';
const now=1700000000000;
const model=buildTimeline({now,profileId:'a',roster:[{id:'a',name:'A',live:{lastSeen:now,quotas:[{label:'5 часов',remainingPercent:30,resetAt:now+3600000},{label:'7 дней',remainingPercent:0,resetAt:now+7*86400000}]}},{id:'b',live:{lastSeen:now-60000,quotas:[{label:'5 часов',remainingPercent:99,resetAt:now+60000}]}},{id:'foreign',live:{lastSeen:now}}],targets:[{profileId:'a',projects:[]},{profileId:'b',projects:[{projectId:'p',chats:[{chatId:'c',turnId:'t',status:'working'}]}]}],schedules:[{profileId:'a',trigger:'quota',resetAt:now+3600000,offsetMinutes:5},{profileId:'b',trigger:'timer',dueAt:now+60000}]});
assert.deepEqual(model.lanes.map(x=>x.id),['a','b']);
assert.equal(model.lanes[0].quotas[0].confirmed,true);assert.equal(model.lanes[0].quotas[1].inside,false);assert.equal(model.lanes[0].plan[0].eligibleAt,now+3900000);assert.equal(model.lanes[0].plan[0].projected,true);
assert.equal(model.lanes[1].quotas[0].confirmed,false);assert.equal(model.lanes[1].plan.length,0);assert.equal(model.lanes[1].tasks[0].startedAt,null);
console.log('command-timeline: scope, confirmed and stale reset, future outside range, conditional offset, unknown start PASS');

