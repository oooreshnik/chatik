import test from 'node:test'
import assert from 'node:assert/strict'
import {createLimitTracker,POLL_INTERVAL} from '../renderer/codex-limits.mjs'
import {compactCodexModel} from '../renderer/compact-codex-reset.mjs'
test('partial actual snapshots keep prior observation time and chart samples exact',()=>{
 const t=createLimitTracker(),now=Date.UTC(2026,1,1,12),rows=[{kind:'primary',windowMins:300,percent:20,until:now+3600000,observedAt:now},{kind:'secondary',windowMins:10080,percent:30,until:now+86400000,observedAt:now}]
 assert(t.accept(rows,now,t.token(),'account-read',1))
 const later=now+POLL_INTERVAL+100
 assert(t.accept([{...rows[0],percent:25,observedAt:later},rows[1]],later,t.token(),'provider-event',2))
 assert.equal(t.view(later).history.at(-1).windows.week,undefined)
 const future=now+2*POLL_INTERVAL+1,v=t.view(future)
 assert.equal(v.rows.find(r=>r.key==='week').stale,true);assert.equal(v.rows.find(r=>r.key==='five').stale,false)
 assert.equal(compactCodexModel({signed:true,view:v},future).percent,'75%')
 assert(t.accept([{...rows[0],percent:27,observedAt:later},rows[1]],later,t.token(),'provider-event',3))
 assert.equal(t.view(later).rows.find(r=>r.key==='five').item.remaining,73)
 assert.equal(t.accept(rows,later,t.token(),'account-read',2),false)
 assert.equal(t.fail('old failure',t.token(),later,2),false)
 t.clear();assert.equal(t.accept(rows,later,0,'account-read',4),false)
})
