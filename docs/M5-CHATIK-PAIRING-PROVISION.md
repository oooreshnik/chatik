# Chatik 2.9/V10 - independent secure first-pairing provisioning candidate

New source modules only: pairing_contract.py, pairing_native.py,
test_pairing_contract.py and native_pairing_provision_qa.py. Separate from
frozen 508fa87 package and current old bridge; no COM controller, actual
device write, local production key creation, actual listener or installation.
Host package currently deliberately omits Inbox/real integration claim;
provisioner not wired into app/main or package. User's Dot Bridge and selected
Dot NVS stay untouched.

## Exact paths / ownership

Trusted desktop-main chooses two distinct roots. The runtime Chatik-only
secrets/configuration root is fixed (already used by existing bridge CLI
and private_tls.load_context):

    %LOCALAPPDATA%/Chatik/Devices/ChatikDeviceBridge-V10/
        server-cert.pem
        server-key.pem
        pairing.dpapi
        pairing.lock
        inbox-v1/<opaque-binding>/writer.lock
        inbox-v1/<opaque-binding>/outbox.dpapi   [initialize later, fresh verified pairing only]

The independent executable/module package root must NOT be the above
Devices root. The installer worker confirmed exact canonical package planner
base is the user LocalAppData root; package path is:

    %LOCALAPPDATA%/ChatikDeviceBridge-V10/packages/chatik-bridge/<version>/

No package update may read, overwrite, move or remove pairing/Inbox root.
No pairing process may read package secret data/old Dot folders or write
package paths. Native pairing accepts exact %LOCALAPPDATA%/Chatik/Devices
only, requires existing private trusted root, refuses an already existing
ChatikDeviceBridge-V10 namespace (whether file, package directory or old
pairing); no implicit re-pair, overwrite, migration, deletion, or reset.

New pair provisioning creates random private staging directory direct child of
verified Devices root, current-user/System/Admin ACL only, rejects reparse
ancestors, verifies regular unique-link files and stable identities,
private encrypted PKCS#8 key/cert and encrypted DPAPI pairing record, own
writer lock and preprovisioned binding Inbox lock. Installs only new namespace
atomically through same-root MoveFileExW write-through without REPLACE_EXISTING.
Re-read exact record after commit and verify TLS key/cert match. No default
certificate generator in source: approved native local pinned certificate
provider injected by trusted parent; no renderer executable/path or PATH
probe. Native QA uses known local Git OpenSSL executable only with synthetic
disposable fixture, password via stdin, no network fetch. For production
review/ship a trusted pinned provider, do not invoke arbitrary user commands.
Failed precommit stage cleanup only verified own stage under explicit parent,
no recursive delete of existing namespace. Uncertain postcommit leaves the
private pending record (never automatic retry/overwrite).

Fresh pairing token 64 lowercase hex from CSPRNG, encrypted TLS key password
from independent CSPRNG, separate from legacy Dot. CurrentUser DPAPI
UI_FORBIDDEN + separate domain/binding entropy; pairing.dpapi encrypted-only
body with nonsecret opaque binding hash header. Host binding hash derived
from new token in own domain (firmware uses its selected-mode separate token
binding internally). No provider subscription/session/access key, no account
credentials. No Wi-Fi SSID/password stored; sent only once, privately when
explicit authorized owner provides or selects Wi-Fi. Fingerprint public
SHA256 of exact DER CA (not private key, not pairing token).
CA profile: one certificate PEM <=4095 bytes, immediate BEGIN CERTIFICATE,
CA basicConstraints true, exact single private IPv4 SAN matching host,
valid UTC interval with current time and bounded expiration (native fixture
provider creates RSA2048 SHA256 self-signed CA/server cert with 730-day
validity). Encrypted PKCS#8 TLS key verified native loading matches cert.
Exact RFC1918 canonical host and port pair distinct from default legacy
17655/17656 (new default 18655/18656); no endpoint discovery/wildcard/public
IP, no reading old Dot pairing to choose/replicate. Firmware itself further
rejects token/CA/overlapping same-host port duplicate from separate old Dot
NVS, no fallback.

## USB pairing and verified TLS promotion, trusted main only

State machine: pending -> configured -> paired. Owner confirmed fresh Chatik
mode and separately selected physical Chatik on device. Existing Dot transport
must be quiesced on device side before mode switch; no simultaneous stream,
old Dot bridge stays installed and its NVS/config untouched. No host automatic
mode switching or probing COM: later dedicated authorized USB worker must
verify physical serial owner/device identity, selected mode/status and actual
120s physical pairing window, no active voice, exact current authorization;
only a trusted owner-bound private handle sees following line. The contract
does not send bytes on its own.

Read STATUS via dedicated session: require exact CHATIK_PAIRING response
and physical selected Chatik mode/window, reject Dot PAIRING/READY,
Chatik READY without physical window. Prepare one immutable private attempt:

    CONFIG_CHATIK {"ssid":"...","password":"...","host":"192.168.x.y","port":18655,"token":"<fresh 64 lowerhex>","ca_pem":"<one new CA PEM>","time":<sane UTC epoch>}\n

Exact firmware fields: SSID 1..32 UTF-8 bytes printable; Wi-Fi password 8..63
bytes or exact 64 ASCII hex, no NUL/control; private IPv4 <=15; port <=65534
and app nonprivileged distinct pair; token 64 lowercase hex; CA <=4095 bytes;
time 1704067200..2147483647; complete newline framed line <=8192 bytes.
Data not printed/logged or passed renderer/store. No Dot CONFIG writes.
Only exact same owning physical USB session actual OK CONFIG_CHATIK newline
advances that exact Attempt to configured (and persist DPAPI state CAS);
error, stale attempt, timeout, owner/mode change or disconnected wrong
session invalidates pending attempt. Device status alone does not prove binding.
If physical ACK lost, leave host pending; do not pretend configured, replace
token/cert or overwrite another mode. Reopen explicit fresh physical window
under owner intent and verify exact same pairing binding; re-pair workflow
not automated here.

Configured is not working service. Start a reviewed *verification-only*
trusted host control endpoint for the newly provisioned certificate/port
and exact record, no voice, task, quota or Inbox until verified. Load
NativePairingStore.tls() (private cert/key+password, record matches fingerprint)
and require actual SSLContext object on SSLSocket. Firmware authenticates
correct Chatik role/token on selected mode, with newly pinned CA. Exact
M5CHATCTRL/1 <token>\n over actual TLS >=1.2, role-separated (not Dot,
not microphone, wrong token denied), accepted OK only upon actual authorization.
PairingGate.verify_configured_tls performs actual SSL negotiation check on
already-established trusted SSLContext/socket; no listener opens here. Only
after this actual control handshake, same current owner/mode and record,
commit configured -> paired via native protected CAS. Late/incorrect token,
status, fake boolean or plain stream cannot promote. If durable commit failed,
stop verification connection and treat host not paired (even if device
received OK). Real M5 local Wi-Fi/USB ownership and NVS pairing not tested
by synthetic fixtures.

Only verified paired + explicit current owner mode Chatik + actual ready
consumer may produce existing bridge CLI inherited private bootstrap object
(version=1, mode=chatik, owner_confirmed=true, consumer_ready=true, host,
voice_port, pairing_token, key_password). Never log or expose to renderer.
Native file API is trusted parent only; commit_transition is not a public
arbitrary record-mutating command; parent must use exact gate result.
Explicit native first fresh Inbox provision can initialize preprovisioned
binding root/lock only after verified pairing under owner confirmation; no
duplicate ledger initialization on normal startup. Existing package launcher
must still be pinned/scope-bound/consent-owned, never automatically connect
to Dot or use legacy virtual mic. Root secret namespace separate from package
pin root, no migrations.

## Actual verification

    python -B -m unittest discover -s devices/chatik-bridge -p test_pairing_contract.py -v

4/4 synthetic pure contract checks: explicit owner fresh seed, distinct
IP/port, private/public redaction/bootstrap states, exact firmware Wi-Fi
bounds, wrong status/ACK/revocation/expiry reject stale attempt, configured
fake socket can't promote.

    python -B devices/chatik-bridge/native_pairing_provision_qa.py --isolated-fixture

3/3 native Windows tests: unique verified TEMP ACL fixture only, process-local
LOCALAPPDATA override, actual private staged namespace + encrypted key,
real native DPAPI write/read/atomic CAS, actual CA:true/exact IPv4 SAN and
validity/fingerprint, synthetically constructed exact USB command + synthetic
physical ACK (not real physical test), actual pinned TLS socketpair wrong
token rejected then correct Chatik role/token -> paired committed, existing
CLI bootstrap parses exact private data. Wrong SAN rejected before namespace
commit; denied owner never invokes crypto provider; sibling synthetic package
sentinel unchanged; existing namespace refused overwrite. No configured
network listener (socketpair ephemeral local only), real USB/COM or user
production files and secrets. Fixture cleanup checked exact root.

## Remaining real preview gates

Trusted desktop installer/base root ACL and pinned provider review, dedicated
physical USB pairing worker + exact current owner/device identity and
mode/voice guard, verification-only real selected Chatik host connection,
main child launch/private pipe and no Dot fallback, explicit owner consent,
actual profile/task/quota/Inbox projection bindings, fresh source after
reconnect, physical M5 Wi-Fi/USB/voice/PTT, actual read and notification,
separate physical Dot fallback verified first. Native synthetic tests are
not proof that current user's M5, Dot Bridge, or real Chatik pairing is
already configured. Do not start production --serve or flash/pair in this
source task.
