'use strict'
const {spawnSync}=require('node:child_process'),fs=require('node:fs')
fs.mkdirSync('qa31',{recursive:true})
fs.mkdirSync('qa',{recursive:true})
const node='voice-dispatcher.test assistant-live assistant-fallback assistant-m5-live-29.test command-schedule.test voice-harness.test voice-auto-confirm profile-command-broker.test working-profiles.test working-profiles-entitlement.test scheduled-composer-30.test scheduled-composer-30.test.mjs working-profiles-electron release-upgrade-26.test qa-26-package.test codex-live-events.test codex-questions.test planner.test local-planner-run-29.test orchestrator-planner-preview-29.test live-work-renderer.test.mjs live-work.test routes-22.test voice31.test voice31-continuity.test codex-native-settle.test voice31-receipts.test'.split(' ')
const electron='assistant-ui voice-dispatcher-workspace voice-shared-approval-electron voice-auto-confirm-workspace voice-harness-ui-electron command-center30-ui-electron message-details30-electron workspace-cards-30p2-electron activity-status-21-electron voice31-electron voice31-entry'.split(' ')
const filter=process.argv.slice(2)
for(const name of (filter.length?filter:[...node,...electron])){
 if(!/^[a-zA-Z0-9._-]+$/.test(name))throw Error('Invalid test name')
 const file='tests/'+name+(name.endsWith('.mjs')?'':'.cjs')
 if(!fs.existsSync(file))throw Error(file)
 const p=spawnSync(electron.includes(name)||['qa-26-packed-profile-locks','voice31-entry'].includes(name)?require('electron'):process.execPath,[file,...(name==='voice-harness-ui-electron'?['--stage-only']:[])],{encoding:'utf8',timeout:85000,windowsHide:true})
 const out=(p.stdout||'')+(p.stderr||'')+(p.error?.message||'')
 fs.writeFileSync('qa31/after-'+name+'.log',out)
 console.log(name,p.status,out.match(/# pass .+/)?.[0]||'',p.status?out.slice(-500):'')
 if(p.status!==0)process.exitCode=1
}
