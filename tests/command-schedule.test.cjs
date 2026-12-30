'use strict';
const assert=require('node:assert/strict');
const {createScheduler,snapshotOf}=require('../main/scheduled');
const {createCommandSchedule}=require('../main/command-schedule');
(async()=>{
let now=1700000000000,rows=[],seq=0,busy=true,auth=true,approval=true,stamp='scope1',receipt=true,sends=0,confirmCount=0;
let ws=[{kind:'primary',durationMins:300,percent:100,until:now+120000},{kind:'secondary',durationMins:10080,percent:12,until:now+36000000}];
const snap=()=>snapshotOf({type:'chatgpt',email:'synthetic@example.invalid'},ws,now);
const make=()=>createScheduler({profile:'profile-a',now:()=>now,id:()=>String(++seq),read:()=>rows,write:x=>{rows=structuredClone(x)},eligible:(r,creating)=>busy&&!creating?{status:'waiting-busy'}:{ok:true,stamp},snapshot:async()=>snap(),createSnapshot:async d=>busy?{...snap(),rows:[],bindingOnly:true}:snap(),deliver:async r=>{sends++;return {scheduledId:r.id,profile:r.profile,chatId:r.chatId,status:'completed',verified:receipt,chat:{id:r.chatId,messages:[{role:'assistant',text:'synthetic result'}]}}}});
let scheduler=make();
const adapter=()=>createCommandSchedule({profile:'profile-a',scheduler,now:()=>now,authorized:()=>auth,resolve:r=>({profile:'profile-a',projectId:r.projectId,chatId:r.chatId,access:r.access,model:r.model,effort:r.effort,root:'C:/mock',stamp,profileName:'Local',projectName:'Project',chatTitle:'Chat'}),confirm:async()=>{confirmCount++;return approval},describe:r=>({projectName:'Project',chatTitle:'Chat'})});
let a=adapter();
const draft={targetProfileId:'profile-a',projectId:'project-1',chatId:'chat-1',requestId:'request-1',kind:'start',agent:'codex',prompt:'synthetic task',model:'mock',effort:'high',access:'read',trigger:'queue',missedPolicy:'pause'};
await assert.rejects(a.handle('command-center:schedule-create',{...draft,targetProfileId:'foreign'}));assert.equal(confirmCount,0);
approval=false;assert.equal((await a.handle('command-center:schedule-create',draft)).ok,false);assert.equal(rows.length,0);
approval=true;const created=(await a.handle('command-center:schedule-create',draft)).row;assert.equal(created.trigger,'queue');assert.equal(rows.length,1);assert.equal((await a.handle('command-center:schedule-create',draft)).row.id,created.id);
await scheduler.tick();assert.equal(sends,0);busy=false;now+=60000;await scheduler.tick();assert.equal(sends,0);ws[0].percent=0;ws[1].percent=100;now+=60000;await scheduler.tick();assert.equal(sends,0);
ws[1].percent=12;now+=60000;await scheduler.tick();assert.equal(sends,1);assert.equal(rows[0].status,'completed');now+=60000;await scheduler.tick();assert.equal(sends,1);
ws[0].until=now+120000;const quota=(await a.handle('command-center:schedule-create',{...draft,requestId:'request-2',trigger:'quota',offsetMinutes:3})).row;assert.equal(quota.eligibleAt,now+300000);
now+=120000;ws[0].until=now+18000000;await scheduler.tick();assert.equal(sends,1);now+=180000;receipt=false;await scheduler.tick();assert.equal(sends,2);assert.equal(rows.find(r=>r.id===quota.id).status,'uncertain');
const timer=(await a.handle('command-center:schedule-create',{...draft,requestId:'request-3',trigger:'timer',dueAt:now+120000})).row;
await assert.rejects(a.handle('command-center:schedule-edit',{id:timer.id,revision:'wrong',requestId:'request-4',trigger:'timer',dueAt:now+180000}));
const edited=(await a.handle('command-center:schedule-edit',{id:timer.id,revision:timer.revision,requestId:'request-4',trigger:'timer',dueAt:now+180000})).row;
assert.notEqual(edited.revision,timer.revision);await assert.rejects(a.handle('command-center:schedule-cancel',{id:timer.id,revision:timer.revision}));now+=200000;scheduler=make();a=adapter();scheduler.recover();assert.equal(rows.find(r=>r.id===timer.id).status,'paused');assert.equal((await a.handle('command-center:schedule-cancel',{id:timer.id,revision:edited.revision})).row.status,'cancelled');
auth=false;await assert.rejects(a.handle('command-center:schedule-list'));console.log('command-schedule: synthetic confirmation/scope, durable idempotency, queue, quota+offset, weekly block, unverified receipt, revision, missed pause and cancellation PASS');
})().catch(e=>{console.error(e);process.exitCode=1});

