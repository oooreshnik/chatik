# Chatik 2.9/V10 - next-candidate native Inbox QA and isolated control integration

This supplements M5-NEXT-CANDIDATE-INBOX.md. The prior eight-file bridge
candidate and its package are frozen; no source in that package was changed.
No install, live service activation, actual M5, radio, COM, active Dot Bridge,
existing accounts, real pairing secrets or live Chatik directories touched.

## Native isolated Windows protected-store QA: 7/7 passed, exit 0

Explicit command (not part of default packaged self-test):

    python -B devices/chatik-bridge/native_inbox_store_qa.py --isolated-fixture

Each case creates a new uniquely named tempfile.mkdtemp direct child of the
canonical resolved TEMP directory; verifies absolute path/direct parent/no
reparse before any ACL or cleanup. Sets ACL only on this new fixture root to
current user/System/Administrators (protected inheritance and inheritable
grants), then uses process-local LOCALAPPDATA override to its private synthetic
Chatik/Devices root. No actual user Chatik/Dot directory or key/token file
read. All notices and binding hashes are deterministic test fixtures, no real
message/credential/PCM. Native DPAPI CurrentUser UI_FORBIDDEN exercised only
with synthetic bytes and domain/binding entropy. Temporary fixture cleanup
checks exact root and children for reparse before recursive deletion.

Verified real Windows primitives and cases:
- CurrentUser DPAPI roundtrip; wrong entropy fails decrypt.
- Native encrypted atomic create/read/reopen; durable attempted flag before
  COMPLETE_INBOX; restart retries same wire ID silently; physical already-read
  receipt committed as read in next reopen. Missing normal ledger fails and
  fresh initialization cannot overwrite existing.
- Exclusive writer lock tested from separate child Python process using only
  synthetic inherited fixture env.
- Copy encrypted blob to different synthetic pairing binding rejected.
- Native hardlink and broad Everyone allow ACL rejected; removal restores
  healthy fixture (only synthetic ciphertext).
- Win32 file sharing blocker forbids rename of synthetic ledger; MoveFileExW
  failure is unconfirmed/failed, prior ciphertext unchanged, no orphan temp.
- Valid older encrypted content written in fixture under held lease triggers
  in-lease revision/content fence instead of accepting rollback.

Remaining native scope: provisioner must create real *new* binding root/key/cert
under explicit owner physical pairing with independently reviewed ACL,
credential/DPAPI lifetime; no auto-create from a normal app launch. Tests
don't prove defense against malicious code/admin running under same Windows
user (not an OS trust boundary), nor anti-rollback across separate processes
without trusted monotonic counter.

## Next-candidate service, separate from existing packaged entrypoint

New source files inbox_service_candidate.py and test_inbox_service_candidate.py;
native test file native_inbox_store_qa.py. ChatikInboxBridge extends the frozen
ChatikBridge authenticated TLS host but is not imported by the frozen --serve
CLI, cannot be discovered/auto-launched by existing package, and has no default
listener on import. Requires injected InboxQueue with ProtectedInboxStore,
actual current owner authorize callbacks, current quota source+revision
callback and explicit owner-confirmed Chatik Inbox opt-in at enable/start.
No Dot imports or paths. Former app/Bridge remains reference.

The service creates one bounded storage executor (8 outstanding tasks, one
worker) for protected DPAPI/CAS enqueue, prepare, receipt, roster commit,
disconnect/revoke. The control PING and voice threads never synchronously run
protected-store work. One ordered shutdown finalizer closes its own protected
store even if native work took time; stop waits boundedly and disables health
if finalization remains unresolved. Production child lifecycle must terminate
a hung process and treat receipt/commit as unconfirmed, not auto-send again.
Lost connection preserves queued/attempted history; explicit owner/mode
revocation invalidates it. No promise of erasing content already delivered
on firmware screen.

Control session is opened only after existing Chatik-only TLS negotiation in
parent _serve; uses shared AckBook + actual authenticated PING and wire ACK.
Reserve retained full Inbox IDs and prior stable task IDs before allocating
quota frame IDs. Refuse cross-domain collisions and new fixed ID overlapping
other reservations, never change event identity. Serialize one outstanding
task/quota/inbox message; exact current epoch/offer/marker/id ACK. Actual
READ belongs only to currently offered/acknowledged Inbox ID in current
authenticated session. Stable-ID repeated command after uncertain ACK forces
old control socket close and actual new connection; no accepting old offer.
TASK uses pending object, no synthetic accepted; quota transactions are
atomic CQBEGIN/rows/CQCOMMIT, allocation via AckBook. Inbox physical ACK0/3
committed via protected store (queued != delivered != read), errors/timeouts
unconfirmed. Before labelled quota Inbox write, require exact latest quota
source generation physically committed and exact current roster revision,
current consent, expiry and authorizing owner callback; if scope/generation
changed while preparing, no wire. Re-check immediately before actual write.
Only first protected attempted claim uses COMPLETE_INBOX; all retries silent
same immutable identity. No promise notification was audibly heard.

Trusted main still must bind Notice to actual logical task-completed or
quota-restored journal event, profile/owner/pairing/consent. A transient roster
revision cannot prove a persisted owner's identity across adapter restart:
drop old unproven labelled candidates; stable journal event ID dedups. Actual
source runtime/controller integration and protected pairing credential
provisioning remains a release gate.

## Synthetic socket integration QA: 6/6 PASS

    python -B -m unittest discover -s devices/chatik-bridge -p test_inbox_service_candidate.py -v

These tests use Python socket.socketpair() local ephemeral test endpoints only
and synthetic board responding to exact PING/TASK/CQ/INBOX frame grammar. The
test directly calls already-authenticated-control method on a fixture, bypasses
only outer physical TLS negotiation for test; does not call service.start,
--serve, real ports/TLS/radio, physical M5, firewall or COM. Protected store
backend in these tests is deterministic injected mock (native store separately
tested above).

- Explicit opt-in; actual task ACK; complete quota transaction then matching
  quota restored Inbox; physical delivered+READ persist, no early alert.
- Physical ACK dropped by synthetic board; reconnect retries identical ID/text
  with silent INBOX instead of additional COMPLETE_INBOX, READ confirmed.
- Storage worker intentionally delayed; control PING remains responsive,
  revocation before send prevents notification.
- PTT pause stops old control connection, queued task notice sent only after
  synthetic new control epoch and successful READ.
- Stale roster source generation changed between prepared offer and write:
  never send old labelled quota notification, both genuine quota commits observed.
- Forced stable 32-bit task vs retained Inbox collision: fail closed before
  any task/Inbox wire (only synthetic ping).

Native isolated 7/7, this socketpair 6/6 and prior 16 synthetic protected store
and shared ACK tests are verified. No claim of live mode or actual delivery
from these fixtures.

## Additional actual TLS + native protected Inbox fixture: 1/1 PASS

    python -B devices/chatik-bridge/native_inbox_tls_qa.py --isolated-fixture

Explicit local installed Git OpenSSL executable generates a disposable
encrypted PKCS#8 private key and self-signed cert only inside the verified
unique private TEMP ACL fixture, synthetic password via stdin; never an
actual pairing password/key or network fetch. Existing private_tls.load_context
native file and ACL guards loaded the synthetic cert/key; actual Python TLS
1.2/1.3 over Windows local socketpair with client pinned cert. First connection
with wrong Chatik token rejected without OK and no queued notice changed.
Second correct synthetic role/token handshake accepted; actual authenticated
control method sent COMPLETE_INBOX to synthetic peer; real ACK/READ packet
received, committed in native DPAPI storage, and read state persisted on
new exclusive reopen. No configured host listener/start or actual M5,
no physical radio or real user directories. Temp fixture cleaned under
verified root. This verifies real TLS negotiation plus native storage path,
not the production listener or device certificate pairing.

New source slice cumulative verified: 7 isolated native store + 6 synthetic
service + 1 native TLS/Inbox = 14 tests, plus prior 16 pure protected store
and shared ACK tests (30 next-candidate checks).

## Pending to integrate next package and deploy

- Fresh independent physical Chatik pairing and trusted main controller: secure
  cert+DPAPI pairing/password, private inherited child pipe, explicit Devices
  scope/authorization, actual task/quotas/inbox events, direct voice flow as
  previously documented. Implement trusted next CLI/child lifecycle rather
  than exposing raw privileged transport.
- Review/QA next service launcher and production authenticated endpoint (isolated
  real TLS socketpair passed), shutdown/rescope/adapter restart and queue state. Add explicit
  candidate version, include new source/tests in frozen package allowlist,
  build new manifest/pins only after review; no mutation of known-good frozen
  prior artifact.
- Native isolated verification has now passed, but live V10 physical Wi-Fi,
  dual mode ownership, real PTT, 5-profile quota, one audible alert/read,
  actual device reconnect/restore and old Dot unchanged still must pass.
  Do not advertise Inbox in current frozen manifest or switch hardware now.
