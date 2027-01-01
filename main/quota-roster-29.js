'use strict'
// Main-only, allowlisted quota roster projection for Chatik 2.9. No peer
// discovery, runtime acquisition, file IO, transport, account selection or
// dispatch. The caller supplies the complete trusted owner roster on *each*
// publication; absence/revocation removes that owner's rows and event proof.
const {quotaObservationView,verifiedQuotaRestoration}=require('./provider-quota')
const MAX_PROFILES=5, FRESH_SECONDS=90, EPOCH_MIN=1704067200, EPOCH_MAX=2147483647
const MAX_EVENTS=1024
const profileOK=v=>v==='primary'||typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v)
const epochOK=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)
const seconds=ms=>Number.isSafeInteger(ms)&&ms>=EPOCH_MIN*1000&&ms<(EPOCH_MAX+1)*1000?Math.floor(ms/1000):null
const resetSeconds=ms=>ms===null||ms%1000!==0?null:seconds(ms)
const knownState=v=>v==='available'||v==='blocked'
const absentRow=slot=>({slot,observed_at:0,status:'U',five_remaining:null,five_reset:null,week_remaining:null,week_reset:null})
// Only an exact, unique window duration identifies a 5h or weekly quota.
// Not every reported primary/secondary window is a standard Codex window.
function windowFields(rows,mins){
 const selected=rows.filter(w=>w.durationMins===mins)
 if(selected.length!==1)return [null,null]
 const w=selected[0]
 if(!Number.isInteger(w.remainingPercent)||w.remainingPercent<0||w.remainingPercent>100)return [null,null]
 return [w.remainingPercent,resetSeconds(w.resetAt)]
}
function observationCopy(o){
 // Only internal normalized data required for validation and restoration.
 // Do not retain arbitrary extra properties (e.g. diagnostic payloads).
 if(!o||!Array.isArray(o.rows)||o.rows.length>2)return null
 return {version:o.version,source:o.source,profileId:o.profileId,epoch:o.epoch,identity:o.identity,checkedAt:o.checkedAt,permission:o.permission,bucketId:o.bucketId,windowsValid:o.windowsValid,blockedEvidence:o.blockedEvidence,
  rows:o.rows.map(r=>({kind:r?.kind,durationMins:r?.durationMins,usedPercent:r?.usedPercent,resetAt:r?.resetAt}))}
}
function validOwner(o){return !!o&&profileOK(o.profileId)&&epochOK(o.epoch)&&o.authorized===true&&o.shareQuota===true}
function viewOwner(owner,slot,now){
 const o=observationCopy(owner.observation),view=quotaObservationView(o,now)
 const offline=owner.online!==true
 const unavailable=(state='unknown')=>({row:absentRow(slot),state:offline?'offline':state,proof:null,confirmed:false})
 if(!['current','stale'].includes(owner.observationState)||!o||o.profileId!==owner.profileId||o.epoch!==owner.epoch||view.profileId!==owner.profileId)return unavailable()
 if(view.state==='unverified')return unavailable('unverified')
 // Historical numbers are shown only if the original observation itself
 // was a meaningful verified observation with valid windows; a once-unknown
 // or contradictory read must not acquire numeric values merely by aging.
 const historical=quotaObservationView(o,o.checkedAt)
 if(!knownState(historical.state)||!o.windowsValid||!o.identity)return unavailable()
 const observed=seconds(o.checkedAt),current=seconds(now)
 if(observed===null||current===null||o.checkedAt>now)return unavailable()
 const [five_remaining,five_reset]=windowFields(view.windows,300)
 const [week_remaining,week_reset]=windowFields(view.windows,10080)
 if(five_remaining===null&&week_remaining===null)return unavailable()
 // The bridge is deliberately more conservative (90s) than the owner's
 // local projection (120s). An expired reset remains historical, not zero
 // usage; even no currently reachable profile can show explicit stale history.
 const fresh=!offline&&owner.observationState==='current'&&knownState(view.state)&&now-o.checkedAt<=FRESH_SECONDS*1000
 const state=offline?'offline':fresh?view.state:'stale'
 return {row:{slot,observed_at:observed,status:fresh?'F':'S',five_remaining,five_reset,week_remaining,week_reset},state,proof:o,confirmed:fresh}
}
function createQuotaRoster29({now=Date.now}={}){
 if(typeof now!=='function')throw Error('Invalid quota roster clock')
 const history=new Map(),announced=new Set(),consents=new Map()
 let lastClock=null,mapping=null,revision=0
 // Ephemeral mapping fence for this adapter lifetime, NOT a durable owner ID.
 // P1..P5 are local to a single authorized mapping; the bridge binds each
 // revision to its own committed generation. Drop profile-labelled alerts if
 // that generation/revision is no longer current, or on adapter restart.
 function mapRevision(key){
  if(mapping!==key){mapping=key;revision++}
  return revision
 }
 // Track consent transitions privately, with bounded memory. After re-opt-in,
 // require a new observation, not an earlier cached deny acquired before
 // consent. Saturation disables new owners' alert history, not their rows.
 function reconcileConsent(active,t){
  const wanted=new Set(active.filter(o=>o.notifyQuotaRestored===true).map(o=>o.profileId))
  for(const [key,c] of consents){
   const enabled=wanted.has(key)
   if(c.enabled!==enabled){c.enabled=enabled;c.after=t}
  }
  for(const owner of active)if(!consents.has(owner.profileId)&&consents.size<MAX_EVENTS){
   const enabled=owner.notifyQuotaRestored===true
   consents.set(owner.profileId,{enabled,after:enabled?null:t})
  }
 }
 // Stable logical events are only candidates for the owner-side persistent
 // journal/outbox. This in-memory set avoids repeated candidates in one
 // adapter lifetime, does not mark a device delivery, and never starts work.
 function publish(owners){
  const t=now(),confirmed_at=seconds(t)
  if(confirmed_at===null){clear();return null}
  if(lastClock!==null&&t<lastClock)clear()
  lastClock=t
  const empty=()=>({confirmed_at,roster_revision:mapRevision('[]'),rows:[],profiles:[],notifications:[]})
  // Treat impossible/conflicting roster shape as revoked, rather than choosing
  // a truncated owner or accidentally retaining a previous account's data.
  if(!Array.isArray(owners)||owners.length>MAX_PROFILES||owners.some(o=>!o||!profileOK(o.profileId))||new Set(owners.map(o=>o.profileId)).size!==owners.length){history.clear();reconcileConsent([],t);return empty()}
  const active=owners.filter(validOwner)
  reconcileConsent(active,t)
  const ids=new Set(active.map(o=>o.profileId))
  for(const key of history.keys())if(!ids.has(key))history.delete(key)
  const rows=[],profiles=[],notifications=[]
  const values=active.map((owner,slot)=>viewOwner(owner,slot,t))
  const conflicts=active.map((owner,i)=>{
   const prior=history.get(owner.profileId),proof=values[i].proof
   return !!(prior?.epoch===owner.epoch&&proof&&(proof.checkedAt<prior.checkedAt||proof.checkedAt===prior.checkedAt&&JSON.stringify(proof)!==prior.signature))
  })
  const roster_revision=mapRevision(JSON.stringify(active.map((owner,i)=>[owner.profileId,owner.epoch,owner.notifyQuotaRestored===true,conflicts[i]?null:values[i].proof?.identity??null])))
  for(const owner of active){
   const slot=rows.length,label='P'+(slot+1),key=owner.profileId
   let prior=history.get(key)
   if(prior?.epoch!==owner.epoch){history.delete(key);prior=null}
   let value=values[slot]
   // Replay or conflicting same-time read cannot overwrite the currently
   // published owner state or be used as evidence for a new alert.
   const proof=value.proof
   const signature=proof?JSON.stringify(proof):null
   const conflict=conflicts[slot]
   if(conflict){
    value={row:absentRow(slot),state:owner.online===true?'unknown':'offline',proof:null,confirmed:false}
    prior.denied=null
   }else if(!proof){
    // No suitable verified identity/observation now. Remove any older denied
    // proof, but keep the private timestamp fence for this same epoch.
    if(prior)prior.denied=null
   }else{
    if(!prior||prior.identity!==proof.identity){
     prior={epoch:owner.epoch,identity:proof.identity,checkedAt:proof.checkedAt,signature,denied:null}
    }else if(proof.checkedAt>prior.checkedAt){
     prior.checkedAt=proof.checkedAt;prior.signature=signature
    }
    // Both earlier deny and later restored read must have been observed while
    // sharing & notifications were opted-in. No catch-up beeps after opt-out.
    const consent=consents.get(key)
    const notify=owner.notifyQuotaRestored===true&&consent?.enabled===true&&(consent.after===null||proof.checkedAt>consent.after)
    if(!notify)prior.denied=null
    else if(value.confirmed){
     const exhausted=proof.rows.filter(w=>w.usedPercent===100)
     const knownExhausted=exhausted.length>0&&exhausted.every(w=>[300,10080].includes(w.durationMins)&&w.resetAt!==null&&w.resetAt>proof.checkedAt&&proof.rows.filter(r=>r.durationMins===w.durationMins).length===1)
     if(value.state==='blocked'&&proof.permission===false&&knownExhausted){
      prior.denied=proof
     }else{
      const event=prior.denied?verifiedQuotaRestoration(prior.denied,proof,t):null
      prior.denied=null
      if(event&&value.state==='available'&&!announced.has(event.eventId)&&announced.size<MAX_EVENTS){
       announced.add(event.eventId)
       notifications.push({event_id:'m5-quota:'+event.eventId,slot,roster_revision,type:'quota-restored',at:seconds(event.at)})
      }
     }
    }
    history.set(key,prior)
   }
   rows.push(value.row)
   // Desktop may distinguish a currently offline authorized owner from a
   // stale result on a connected owner. Wire remains F/S/U (no extra fields).
   profiles.push({slot,label,state:value.state})
  }
  return {confirmed_at,roster_revision,rows,profiles,notifications}
 }
 // Owner revoke/rebind drops proof. Dedup stays for the adapter lifetime.
 function clear(){history.clear();for(const consent of consents.values()){consent.enabled=false;consent.after=null}lastClock=null;mapRevision(null)}
 return Object.freeze({publish,clear})
}
module.exports={createQuotaRoster29,MAX_PROFILES,FRESH_SECONDS,EPOCH_MIN,EPOCH_MAX}
