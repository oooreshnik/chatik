# Chatik 2.9 — M5 Devices / independent Chatik Bridge, candidate contract

Status: desktop-only pure projection, PCM window and independent opt-in host candidate implemented; **not wired into workspace,
renderer, real audio flow, live network, COM or device**, not a firmware release. User's
working Dot Bridge and V9 firmware remain untouched. Candidate V10 firmware and
independent Chatik Bridge must be developed/tested separately, then approved by owner.

## Verified audit of 2.8.2 (89d1c50) and V9 / active Bridge v8 source

- Desktop: `main/portable-events.js` validates narrow scoped task/quota/etc state
  envelopes + revisions, but not a transport. `main/chat-activity.js` owns the actual
  main-only running-turn registry, including authoritative scope and stage;
  `main/command-center.js` has an encrypted owner journal and optional **numeric-only**
  foreign-profile summaries, not runnable cross-profile task feeds.
- `main/notifications.js` has encrypted per-profile task/typed quota event journal with
  stable digests; only a previously observed blocked quota episode may issue
  `quota-restored`. Shared aggregate is opt-in and typed; no foreign titles/paths.
  `workspace.js` 351–353/612–643 separates terminal task event,
  confirmed schedule-account quota notifications, and scope-bound quota-refresh
  display events. Never equate a renderer estimate/reset timestamp with recovery.
- `main/portable-events.js` revisions alone do not prove a task artifact exists.
  The new caller must derive confirmed logical completion from the trusted task/
  result contract + journal, not tool stdout, arbitrary renderer/model prose, or
  a single provider turn completed if the durable task remains incomplete.
- User-owned legacy Bridge: `Bridge/display_cli.py --json-stdin` calls
  `bridge/local_ipc.py` AutoRelay using same-user ACL + DPAPI CurrentUser,
  ephemeral capability, HMAC local proof and loopback; no external service.
  `bridge/display.py` allowlists lengths/formats; serializes traffic
  (>=1 s gap), no raw COM command. `bridge/tasks.py` derives wire ID as first 32 bits
  of sha256("task:"+event_id), 3 s ACK deadline, one pending control request;
  `bridge/wifi_control.py` uses private LAN + TLS + pinned pairing and yields
  metadata to active PTT, with ACK correlation. Active Dot Bridge v8 has same
  source command/relay shape; neither source nor executable modified.
- Exact legacy JSON TASK: `{kind:"task",event_id:"<stable ASCII id 1..96>",text:"<1..48 chars, <=96 UTF-8 bytes>",state:"R"|"D"|"E"}`.
  Only ASCII printable/Russian Cyrillic; 4 real physical task slots in
  `ChatikM5Next/Metadata.h`, running becomes STALE after 120 s/no observed
  refresh/disconnect, terminal state can't regress, old expired card is recyclable.
  V9 UI can show progress widget but TASK metadata does not carry numeric progress.
  Never create guessed % or use other schema to express it.
- TASK `accepted` is physical ACK. `busy, timeout, unavailable, full, conflict`
  are distinct, not "delivered". Device has more producers than our adapter, so
  local four-slot reservation is conservative, not a global reservation/sequence.
  A V9 R->D makes a visor event, not an inbox notification. `INBOX/COMPLETE_INBOX`
  use a separate durable encrypted outbox (`bridge/inbox.py`) with stable event IDs:
  `queued` = host saved, `delivered/read` = physical receipts, 128 pending/16
  device inbox entries, retry same immutable event ID/text/type. Full/conflicting
  or storage errors need attention, not duplicate sends. V9 inbox arrival may
  beep; quiet mode/recording suppresses or delays tone. Physical receipt does
  not prove sound was audible. Never use ASK response as execution permission.
- V9 has seven pages incl Tasks, Inbox, YouTube, games, timer, settings; no CODEX
  quota page/verb. DATA/CH1/CH2/SUB1/SUB2 are media/YouTube and subscriber identity
  data with fixed schema, **not** task/profiles/quota channels. Quotas are not
  expressible by legacy TASK or DATA.

## New desktop task projection (implemented, unit tests on fake transport only)

`main/m5-task-projection.js` exports `createM5TaskProjection({authorizeScope,
profileSlot, now, freshnessMs, refreshMs, maxRecords})`, default deny. Main must
supply owner-authorized scope callback and stable numeric pseudonym P1..P5;
never grant a renderer or a model access to this dispatch channel. Input is exact
`portable-events` v1 `task.status` scope/profile/project/chat/task id tuple,
timestamp and increasing revision; optional typed `stage` enum and Boolean
`confirmed` for actual completed logical task. No raw text, titles, prompts,
user/account identifiers, workspace paths, tokens, arbitrary stage strings,
quota records or renderer authorizations. Output fixed ASCII label e.g.
`P1 #A1B2C3D4 TESTING`, stable opaque task hash incl per-profile scope.
The main scope check repeats immediately before every offer.

`ingest(event)` validates, coalesces, fences stale/out-of-order and terminal.
`next()` only offers one bounded immutable request with attempt/revision; it
**does not send anything**. A future host worker sends that exact request using
the agreed Chatik-only connection. `ack(attempt,result)` correlates exactly one
physical ACK, handles retryable failures with bounded backoff, preserves latest
observed revision through in-flight update. Queued/read/delivered inbox results
are not TASK ACK. `status()` gives numeric session diagnostics, `clear()` removes
pending metadata on opt-out/rebind. Do not clear then resend old tasks during
same connection; permanent completion/authorization lives upstream. No repeat
terminal notification or generated heartbeat from old cached metadata. Refresh
requires an actual newer main-owned snapshot. Waiting/queued/unknown/cancelled
have no truthful R/D/E representation: don't synthesize R/D/E; stale legacy
card may remain until device expiry. Failed is E, completed with confirmed
evidence D, actually running R. New candidate uses no task card as quota report.

`node --test tests/m5-task-projection.test.cjs` uses only synthetic events,
in-memory fake transport, injected clock and permissions. No live IPC commands,
profile files or app launch. Tests cover strict schemas/UTF-8, stable hash,
multi-scope and stage updates, no fake progress or heartbeat, terminal fence,
capacity, ACK separation/backoff/out-of-order, permission and bounded ledger.
No release packaging yet. Later add exact allowlisted package manifest entry
only when feature integration is explicitly reviewed.

## V10 separate mode and pairing contract (coordinated with firmware worker)

New downloadable module may be called **Chatik Bridge**, in desktop Devices.
Its executable/resources, config directory, certificate/private key (fresh
separate pairing CA), per-mode endpoint, local relay/outbox/READ tombstones and
writer lock must all be distinct from Dot Bridge. Never migrate, inspect, overwrite
or discover legacy Dot secrets/ports; never stop Dot process or broad-open
firewall. Choose distinct port pair explicitly, bind one RFC1918 host and not
0.0.0.0. Fail on port conflict, private path tampering, auth or unsupported mode;
no fallback to insecure transport/another account. Pair selected physical mode
on device, confirm actual pairing window and clear only the selected binding on
owner-authorized unpair. Don't switch mode during voice or active metadata;
quiesce current transport, then select new mode. In firmware keep separate
NVS `chatik10/config` for Chatik, legacy `m5mic/config` untouched. No simultaneous
audio stream, no auto-connect to another mode. Dot legacy command grammar and
cert/token remain exactly unchanged. Authorize new Chatik sessions independently;
account credentials, subscription key, provider access/refresh tokens never
leave desktop or enter pairing/wire. Only device-specific opaque pairing token
and CA needed for physical device association.

Chatik V10 physical pairing: `STATUS` returns `CHATIK_READY` or
`CHATIK_PAIRING` only when Chatik selected. In a physical pairing window,
`CONFIG_CHATIK <validated JSON, same field schema as legacy CONFIG>`, success
`OK CONFIG_CHATIK`; Chatik Wi-Fi selection `CHATIK_WIFI` / `OK CHATIK_WIFI`.
For USB `USBCHATMIC/1 <64hex Chatik pairing token>` / `OK USBCHATMIC/1` after
physical pairing, separate auth. Wi-Fi v1 Chatik handshakes
`M5CHATMIC/1 <64hex Chatik token>\n`, `M5CHATCTRL/1 <token>\n`, `OK\n`
upon authenticated TLS (same framed PCM and control ACK after negotiation).
Exact match only, no legacy downgrade. Chatik-only protocols cannot be accepted
in Dot mode; firmware selection is ground truth. Treat unsupported mode/version
as unavailable, not connected. Separate new Chatik local endpoint must not
reuse `local-relay-v7`; choose the same security posture (same-user ACL/DPAPI,
HMAC proof, bounds, no direct COM from app, no autostart). V10 scope to implement
with separate sources and real tests after read-only/fake stage.

## V10 CODEX quota snapshot wire (agreed with firmware worker)

Dedicated Chatik control metadata, not Dot/M5 V9. Five available profile slots
0..4, pseudonyms P1..P5, no profile names/emails/account IDs. All ASCII tokens,
one bounded line per row, CRC/ACK semantics of current control (8hex ACK ID,
strict correlation), 256 byte line and 16-field limit. Use a full roster
transaction with stable opaque 16hex generation, immutable retry. Exact grammar:

    CQBEGIN <ack8hex> <generation16hex> <count 0..5>
    CQUOTA <ack8hex> <generation16hex> <slot0..4> <observedAt UTC10digits|0000000000> <label=P1..P5> <F|S|U> <5h remaining|-> <5h reset epoch|-> <week remaining|-> <week reset epoch|->
    CQCOMMIT <ack8hex> <generation16hex>

F=fresh observed provider source, S=stale, U=unavailable (U/zero timestamp,
unknown metrics `-`). Remaining integer percent 0..100 from normalized
provider data, only when actual window duration matches; reset epoch UTC seconds
or unknown (not inferred). Generation identifies immutable snapshot, not an
account or secret. Contiguous slot/label agreement; overlapping/partial/malformed
/stale or conflicting generation never publishes. Stage timeout 30 s; accept
only complete count/slots then atomically replace roster. Count 0 empties roster
on confirmed opt-out. Reconnect clears staging, last values show stale/offline
until fresh host commit; mode switch revokes old mode's visible quota/tasks.
Same-generation immutable replay only; no new generation until current
transaction resolved or safely abandoned, latest-wins coalescing. If reset time
passes, display countdown/unknown awaiting recheck, never fire restore by clock
alone. Real confirmed per-profile quota transition comes from desktop journal
(`quota-restored` event), emitted once to Chatik inbox with stable event ID
and immutable short pseudonymous text; durable ACK semantics.

Host bridge worker must serialize this with all control messages, postpone
during PTT, not block audio/GUI on metadata. Future desktop quota module must
explicitly aggregate separately authorized profiles from app-server snapshots,
not read their private files or invent quota. Device screen is display-only, no
commands to switch accounts or restart jobs, no credentials. Distinct Chatik
pairings retain Dot Bridge functionality independent of metadata.

## Remaining acceptance

- Synthetic authenticated fake transport and device model tests first: mode
  mismatch, incorrect token, no downgrade, pair only selected physically,
  malformed transaction/partial staging, old generation, changed roster/clear,
  stale/reset/unknown, duplicate/out-of-order ACK, PTT suspend + reconnect, 5
  profile rows, full inbox, opt-out and no credential/log leak.
- Separate module packaging/config ACL/DPAPI, no startup until user opts in,
  signed manifest/checksum, explicit consent and service lifecycle; port conflict
  must not stop or alter Dot. No simultaneous stream. Verify actual PCB model and
  compile memory budget before flashing; real firmware/USB/WiFi/60+ s PCM and
  mode switch only after approved testing. Device limits/status not claimed ready
  based on pure unit tests or synthetic protocol fixtures.


## Independent Chatik Bridge host slice (implemented in this worktree only)

Source module ID **chatik-bridge**, protocol compatibility ID **chatik-v10/1**.
`devices/chatik-bridge` contains these eight Python stdlib-only candidate files:
`bridge_cli.py`, `service.py`, `protocol.py`, `private_tls.py`,
`test_protocol.py`, `test_service.py`, `inbox.py`, `test_inbox.py`. No dependency on Dot runtime. No
listener, migration, discovery, storage or audio worker on import. The only
approved verification command at this stage is:

    python -B devices/chatik-bridge/bridge_cli.py --self-test

28 deterministic synthetic tests pass; explicit allowlisted unittest imports
also require at least 28 test cases, preventing empty frozen-executable
discovery. 20 independent Node tests pass in `tests/m5-task-projection.test.cjs`
and `tests/m5-pcm-ingress.test.cjs`. No real ports opened, no real device
connected, and no existing profile secrets, old Bridge runtime, or device PCM
were accessed. No EXE packaging/installed module claim; packaging/verified
pins remain a separate task.

### Internal child-process contract, not public IPC

`--serve` is an explicit trusted desktop-main child process candidate, not an
interactive command or an auto-start service. It refuses regular files/terminal
stdin/stdout and requires a private inherited pipe, strictly versioned
JSON bootstrap (keys: `version:1`, `mode:"chatik"`, `owner_confirmed:true`,
`consumer_ready:true`, `host`, `voice_port`, `pairing_token`, `key_password`).
Private RFC1918 host and distinct port pair (default 18655/18656) only; rejects
legacy default pair overlap; no fallback/discovery/wide bind. Credentials are
transport-specific, supplied by trusted main only, never provider account
credentials, never command-line args, disk logs or renderer DTO. **No persistent
credential provisioning or physical pairing is implemented by the CLI.**
Require independently provisioned encrypted PKCS#8 private key and cert at
`%LOCALAPPDATA%/Chatik/Devices/ChatikDeviceBridge-V10/server-key.pem` and
`server-cert.pem` (non-reparse, unique hard-link, current-owner/system/admin
guard and protected private ACL, no old paths). TLS 1.2+, role-separated exact
token; reject plaintext/unsupported protocol. Native ACL/real TLS provisioning
still requires real QA; synthetic tests do not attest the configured PC.

Desktop main owns the child process, explicit owner consent, current profile
and device session, subprocess path/pin validation, private pipe handles and
lifetime. No shell/stdout forwarding, no renderer direct filesystem/IPC/process
access. Same-user child process is not a general authentication endpoint; do not
expose inherited handles to another process. A production module needs signed
reviewed provisioning, short-lived capability/DPAPI storage for pairing token
and password, exact handle inheritance, and stop+rebind on owner/mode change.
Both listeners reserve before workers start; conflict closes its own opened
listener, never touches any other program's ports. One authenticated stream per
role. Unexpected transport/sink failures fail closed. No open proxy, firewall
rule change, network telemetry or transfer of credentials to device.

Main→bridge sends one JSON line <=4096 bytes, no repeated keys/non-finite
numbers, exact schemas. Bootstrap once, then:
- `{kind:"task",attempt_id,event_id,text,state}`; attempt_id increasing int,
  exact projection pseudonym/hash/stage, R/D/E, only one pending until physical
  TASK ACK or unconfirmed timeout; no synthetic accepted or automatic retry.
- `{kind:"quota",roster_revision,confirmed_at,rows}`; increasing revision,
  actual recent confirmed source <=5 seconds old. Rows exactly
  `slot,observed_at,status,five_remaining,five_reset,week_remaining,week_reset`.
  Only latest source snapshot, generated fresh immutable wire generation; no
  raw account/profile IDs, revision freshness not inferred from device clock.
  Full CQBEGIN/CQUOTA/CQCOMMIT transaction, actual returned ACK correlated.
  No queued==committed. PTT suspends control; do not reuse old generation after
  an interrupted session. Desktop should request an actual fresh source update
  after authenticated reconnect (not synthesize percentage or restore).
- `{"kind":"stop"}` or EOF revokes child lifecycle. Parent must terminate and
  drop all unfinished recording on source scope loss or failed pipe.

Bridge→main private stdout binary frames: one ASCII tag + uint16 BE length +
body. B=begin/0, F=PCM640, E=physical release/0, A=abort/0, J=bounded sanitized
JSON status (<=1024 ASCII bytes): listening, channel(role voice/control, state
connected/disconnected), task-result(attempt_id,result typed), quota-result
(roster_revision,result committed/failed/unconfirmed). Backpressure bounded
64 packets aborts/clears readiness, EOF discards unfinished stream. No terminal
output or persistent PCM. Parent must incrementally parse exact bounds and
associate task offer object/roster revision with specific child lifecycle;
late ACK cannot authorize an old profile or mark a new task accepted. Quota
notification candidates may become labelled alerts only if still authorized
and exact current roster revision physically ACK-committed; persistent journal
and independent Inbox outbox must dedup by stable event ID. This is not yet a
live notification implementation. Legacy task display remains four cards and
cannot immediately invalidate R on queued/waiting/cancelled; a future explicit
V10 task roster/clear capability is required for whole-pool display. Until then
R expires with no fake updates, no honest claim of entire queue live on M5.

### Direct audio, no Dot virtual mic

Candidate PCM input is 640-byte 16 kHz mono PCM16LE (20 ms), BE frame-length
wire, zero-length real PTT release, bounded 4500 frames/90 seconds default,
strict malformed/partial/no-release/overflow/rate/authorization abort. Python
`service.py` can only forward the authenticated PCM to a ready sink. New
`main/m5-pcm-ingress.js` `createM5DictationWindow({authorized,maxFrames})`
requires default-deny main-owned consent; bounded non-persistent conversion
to Float32Array, minimum 5 frames, exact physical release, output compatible
with actual existing `main/voice.js` validator, fails closed when scope lost.
Do not start a transcription provider, command, upload, recording or hidden
mic merely because a bridge is plugged in.

Production wiring must bind Devices consent to the authorized current
profile/db/route/project/chat/liveSessionId; revoke on scope change, child EOF,
unpair/mode change, voice stop/mute. Do not silently bypass
`main/voice-permission.js` Chromium `voice:arm` / `assistant:arm` gates; explicit
separate main-owned physical Devices authorization is required. One producer
per live session; never simultaneous browser mic, legacy Dot virtual mic and
Chatik PTT. For direct live audio, route F to the existing protected
`main/assistant-live.js` `assistant:audio` flow (only ready unmuted owned
session, signed16 byte payload, bounded 2..16000 bytes, ~32k B/s limiter).
E must signal proper authorized stream release/end state after physical PTT,
not silently toggle user mute or inject model commands; A must discard
unfinished utterance and stop. For dictation choose local bounded M5 PCM
window, finish only confirmed release, then use permitted existing
`voice:transcribe` / TinyASR validator. Lite voice has separate scope and must
not silently reuse Pro. Real audio integration and parent pipe parser are
**not wired yet**. No speaker/PCM playback claim for PLUS2's buzzer, no tested
StickS3 support.

Remaining before candidate installation/physical deployment: secure
independent certificate generation + DPAPI token/password provision and
physical pairing, separate reviewed serial USB service if desired, native
ACL/TLS QA, authenticated main Devices owner consent/lifecycle, bounded private
pipe parser and protected voice integration, real read-only task/quota
projection sources, persistent Chatik-only Inbox/outbox with receipts, signed
package/version/hash pin and manifest review. Only after owner approves
hardware test and independently verifies V10 USB/Wi-Fi boot, switch, sustained
voice and silent metadata/quotas/notifications, may label it usable. Working
Dot Bridge and V9 are unchanged and remain the rollback reference.

### Inbox candidate, added after host slice

Two additional Python files, inbox.py and test_inbox.py, implement isolated
Chatik-only notification staging, not active service delivery. The host now
has 28 deterministic fake-only tests passing (including eight Inbox tests)
and 20 Node tests. Static CLI self-test imports all three suites and refuses a
frozen runtime with fewer than 28 tests. Service hardening includes irreversible
stopped-instance lifecycle, 4500-frame cap and five-frame minimum physical
release, and bounded 4096-entry TASK wire-ID collision fence (same full event
only; a distinct full event hashing to the same 32-bit wire ID is rejected).
TASK reservation is not a permanent firmware/device ledger across process
restart.

InboxQueue requires explicit per-pairing scope binding hash and independently
protected store injected by trusted owner/main (namespace
ChatikDeviceBridge-V10/inbox-v1, binding, load(), replace(old_seq,new_ledger)).
replace() must be an exclusive writer, atomic encrypted CAS, returning True
only after committed durable persistence. No default store, no plaintext,
no installed DPAPI key, no test store in real runtime, no real filesystem
or legacy secrets used. Reject corruption/collision/capacity/storage errors.
At most 128 active notices / 4096 total ledger identities; read/revoked/expired/
conflict are tombstones, never auto-reopen/evict to permit duplicate beeps.
Event IDs come from owner journal (m5-task: or m5-quota: plus opaque SHA);
only fixed label P1..P5 and TASK DONE or CODEX LIMITS RESTORED. Maximum notice
lifetime 24h, expiry enforced on enqueue and offer. No account IDs, titles,
user text or provider/session credentials. Strict authorized Notice, not model
text or raw event input.

Queue outcome queued only means local store commit. A first offer persists
attempted=true BEFORE formatting COMPLETE_INBOX <8hex id> <base64 text>.
Retry after lost ACK, reconnect or restart uses exactly same wire ID and
immutable text with silent INBOX verb, never a new audible completion. Worker
must serialize one offer at a time, yield to active PTT, and pass the exact
offer object + actual authenticated matching physical 7-byte ACK (ff ff idBE
status0 delivered, status3 already-read, 2 full, 4 conflict, others invalid
or busy). Physical READ ff fe idBE unread0..16 affects only current authenticated
session's known offered/confirmed immutable identity. Neither ACK nor READ is
evidence that a person heard the tone. Delivery, read, queued, timeout and
storage_error are never conflated. Actual owner callback rechecked before
offer and receipt. Explicit mode switch/revocation invalidates active pending
events and old ACKs, with no false claim of erasing content already on screen.
The firmware worker confirmed V10 Chatik-only read tombstones under chatik10/read
bound to association hash and runtime metadata clear on completed mode
switch; Dot chatik8/read remains unchanged. No physical send tested.

Quota-restored notice additionally requires exact current committed roster
revision, evidence only from actual physical CQCOMMIT accepted (new fresh
generation after reconnect). Owner consent/mapping/identity must be rechecked
on every use. The roster revision is transient; after adapter process restart,
drop unproven labelled candidates rather than treating an equal integer revision
as identity proof. Stable event ID remains the journal dedup key. No clock-based
notification, snapshot acceptance does not prove a device ACK, and task-completed
must be the trusted durable logical-result event, not a provider turn status.

Before adding inbox capability or exposing any serve/controller endpoint:
provide the reviewed protected store implementation with ACL/DPAPI and
exclusive writer, bind consent/expiry to actual owner journal/projection,
implement asynchronous protected-store work so audio/control remain responsive,
and reserve collision-free 32-bit ACK-ID namespace across TASK, CQ and INBOX
(including retained IDs and delayed ACKs). The current queue takes occupied_ids
and exposes reserved_ids(), but cross-domain transport integration is not yet
implemented. Require explicit physical Chatik mode, actual receipts, and test
mode switch/PTT/reconnect/expiry/full/duplicate/uncertain ACK on hardware.
Inbox is deliberately **not connected to --serve, not enabled, and must not
be advertised in candidate capability manifest**. This gives verified queue
and wire semantics without claiming durable runtime storage or device alert
delivery.
