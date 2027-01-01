# Chatik 2.9 DEV integrated bridge runtime 0.2.0 candidate

Source-only + independent synthetic/native fixtures verified; candidate package
builder uses explicit 22-file source closure, 76-test packed self-test.
Physical M5 Chatik mode, actual user Wi-Fi pairing and running live bridge
not verified by this work. Working Dot Bridge/V10 Dot mode were not touched.
No real COM access, production listener or package installation.

## Native DEV executable / paths / trust

New entrypoint bridge_dev_runtime.py, packaged as ChatikBridge.exe in exact
canonical LocalAppData package root:

    %LOCALAPPDATA%/ChatikDeviceBridge-V10/packages/chatik-bridge/<release_version>/ChatikBridge.exe

Parent verifies reviewed EXE/archive pins and installed ACL+native package
staging before launch; child verifies its own packaged exe hash and canonical
path, no reparse/foreign file identity/single-link mismatch. Source
--dev-session refuses actual native activation. Entry accepts only explicit
--dev-session with inherited private stdin/stdout pipes, or --self-test
(76 source/packed synthetic checks, no actual device). No command-line
credentials or arbitrary user executable/URL/download. DEV same-account
trust boundary: not a defense against authorized same-user/admin running
foreign code. Parent must restrict process/profile/device scope, close
pipe/terminate on revocation and own actual consumer lifecycle.

Separate private pairing data remains:

    %LOCALAPPDATA%/Chatik/Devices/ChatikDeviceBridge-V10/

Explicit provisioning may create NEW private Chatik/Devices directories only
via protected current-user/System/Admin security descriptor; no changes to
existing ACL/legacy paths; refuse if existing broad/reparse. First pairing
provisions separate new whole namespace atomically and refuses overwrite.
DPAPI CurrentUser pairing secret and key password only; encrypted PKCS#8 key
and CA cert, private binding Inbox lock. No Wi-Fi credentials persisted.
Package install/update path and final pairing/Inbox root are separate.

Explicit local DEV crypto dependency (no provider download or package DLLs):
fixed C:\Program Files\Git\usr\bin\openssl.exe and full adjacent PE import
closure: msys-2.0.dll, msys-crypto-3.dll, msys-ssl-3.dll. Exact checked-in
SHA256 pins in dev_crypto_provider.py, verify actual PE direct+transitive
imports and hashes, path/foreign-write ACL before/after, no PATH scan,
minimal fixed empty-local config/modules environment, password via stdin.
Catalog ID (app-pinned separately):

    c9b205786ef250bfa2029d88e0a70acd1953fd2b1e0916d51b1daecf5f679be8

This installed Git dependency is consciously local DEV pinned, not a portable
general release claim; missing/changed dependency fails honestly. No automatic
downloads. Native synthetic provisioning with this exact provider and
protected temp root passed.

## Private inherited parent protocol

Initial newline JSON (exact keys, <=4096 bytes; no unknown keys):

    {version:2,op:"status"|"provision"|"pairing"|"run",mode:"chatik",
     owner_confirmed:true,release_version:"0.2.0-candidate",
     release_sha256:"<reviewed executable 64 lowerhex>",
     scope_binding:"<main-owned current owner/device scope SHA256>"}

Only provision adds host, voice_port, provider_catalog; only run adds
consumer_ready:true. Parent exact bound scope is authority, not a standalone
hash credential. This is inherited private owner-controlled child protocol,
not renderer IPC or a public network API. Parent must retain its stdin writer
through one-shot provision/status/pairing verification until child exit;
pipe loss is explicit authorization revocation. During normal run main owns
read loop and stops child on scope EOF/revocation. All one-shot output uses J
tag + BE uint16 length + <=1024 ASCII JSON. Public statuses only, no token,
SSID, key password or raw USB wire.

- status missing namespace: {kind:"runtime-state",state:"unpaired"}.
- provision/status/pairing public record:
  {kind:"pairing-status",version:1,protocol:"chatik-v10/1",mode:"chatik",host,
   voice_port,control_port,fingerprint:"<CA DER sha256>",state:"pending"|"configured"|"paired"}.
- runtime-state verifying only after explicit verification command.
- pairing-role {kind:"pairing-role",role:"voice"|"control",state:"verified"}
  only after actual accepted TLS role/token. Both required before paired.
- runtime-error finite codes unavailable, provider-unavailable,
  usb-uncertain, verification-timeout, protected-store-failed (plus guarded
  refusal/failure enum), exit failure. No automatic retry of uncertain USB
  write, no actual pairing inferred from error/disconnected.

Provision explicit owner native consent, fresh namespace, no existing overwrite.

Pairing separate explicit UI after Dot voice is stopped/selected Chatik on
device and physical pairing window. If pending, child waits exact command:

    {kind:"usb-configure",scope_binding:"<same>",owner_confirmed:true,
     selection:{port:"COM<n>"},physical_window:true,ssid:"...",password:"..."}

Actual current COM<n> selected by owner only; child native USB helper resolves
known CH9102 instance internally, verifies present current identity, exact
selected port, firmware status/strict diagnostic idle/no Dot/recheck physical
window, opens exclusive native handle, sends single exact CONFIG_CHATIK wire
and normalizes one CRLF terminator. No raw PnP ID/USB wire/token/password output
to parent, no scan of unrelated COM devices, no auto retry. JSON uses
ensure_ascii=True escape for Unicode Wi-Fi field values (firmware raw serial
only ASCII; decoded UTF-8 bytes must meet size/control bounds). Strict actual
same session OK CONFIG_CHATIK -> protected state configured only. Fake USB
fixture verifies this syntax, real hardware not invoked. If actual post-write
uncertain, leave pending, fail closed, do not overwrite token or Dot slot.

Then owner explicit separate verify:

    {kind:"verify",scope_binding:"<same>",owner_confirmed:true}

Resumed configured pairing op accepts verify directly, never reconfigure.
Verification-only phase reserves configured private Chatik host+voice/control
port pair, bounded <=120sec, both role-separated actual TLS handshakes/token,
no PCM receive/forward, no tasks/quotas/INBOX. It closes each role immediately
after authenticated hello, no fallback to Dot. User needs a brief physical
PTT press at deliberate verification step to exercise voice-role handshake;
no voice content captured during this phase. Both roles+current parent consent
required; initialize independent binding Inbox store and persist paired state
after both. Normal run refuses pending/configured; status paired is protected
record, not evidence that device is currently connected. Synthetic tests use
real TLS over local socketpair, not production listeners.

## Run process

After verified paired record and actual parent-ready consumer, run starts
independent ChatikInboxBridge with explicit consent and protected store. First
J {kind:"listening"} only after both own listeners bound, before any channel
or PCM packet. Existing parent J/B/F/E/A task/quota contract exactly. Channel
connected/disconnected actual authenticated status only. PTT physical release
validated by parent; no audio on invalid/incomplete/disconnected/revoked
utterance. Control disconnect clears unsent/inflight roster, reports
unconfirmed before disconnected; late receipts do not make current work
complete. Fresh exact current source only after reconnect. Existing Dot
runtime untouched, no simultaneous stream.

Additional main-only notice input:
    {kind:"notice-consent",tasks:boolean,quota:boolean}
    {kind:"notice",event_id:"m5-task:<64hex>"|"m5-quota:<64hex>",
     notice_type:"task-completed"|"quota-restored",slot:0..4,at:UTCsec,
     expires:UTCsec,roster_revision:null|current committed transport revision}

Consent defaults false both domains on restart; no new J for consent itself.
Actual trusted logical task result/journal only and true per-domain consent
plus active authenticated control. Quota notice only actual confirmed prior
blocked/fresh restored parent journal evidence and matching current physical
CQCOMMIT revision; never clock-inferred. Parent must map current roster
identity to strictly increasing per-wire transport revision (not reuse raw
profile labels). Opt-out clears authorizations and asynchronously durable
revokes pending; disconnect clears both domains' current notice
authorizations and revokes unsent entries via ordered worker. Reconnect fresh
authorization needed; old pending not silently replayed or new beep
invented. Protected queue CAS persists attempted before COMPLETE_INBOX,
silent retry same ID. J {kind:"notice-result",event_id,result} finite
queued/delivered/read/unconfirmed/expired/revoked/conflict/full/busy/denied/
invalid/storage_error/ignored. Actual ACK/READ only and current scope
recheck. Device delivery doesn't prove user heard audio. Old validated
package manifest deliberately only ptt-pcm/task-status/codex-quotas until
actual physical Chatik mode test and reviewed capability upgrade; no
unsupported Inbox advertising.

## Verification

    python -B devices/chatik-bridge/bridge_dev_runtime.py --self-test
    python -B devices/chatik-bridge/native_dev_runtime_qa.py --isolated-fixture

76/76 source self-test passed (includes explicit owner scope/USB selection
resolver injected, default denied consent/current roster/disconnect,
configured verify only, run ordered startup, native ABI symbol test only,
bounded synthetic socketpair service, protected store/ACK book, firmware
wire). The second command 1/1 PASS in unique checked ACL TEMP fixture,
actual pinned installed OpenSSL+foreign-write ACL/import pins, native
DPAPI and atomic new provisioning, synthetic selected USB success only,
BOTH real TLS role/token handshakes via local socketpairs, persisted paired
and isolated empty Inbox, public status. No actual user secret, PnP/COM
action, production listener, package installation or M5 flash. Packaged
--self-test must independently repeat all 76 before app pin. Final
physical Chatik switch/pairing later deliberately when owner ready and not
using Dot voice; test physical fallback to Dot first.
