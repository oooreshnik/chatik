# Chatik 2.9/V10 - next-candidate protected Inbox and unified ACK reservations

Status: independent source slice **after** the eight-file bridge candidate freeze.
Not imported by the frozen bridge CLI/service/EXE, not included in its package
manifest, no release capability change. No real device, sockets, COM, actual
Windows DPAPI, actual user directory or existing Dot storage used in these
tests. Do not start a service or send messages from this source.

## New source files and verified test commands

- devices/chatik-bridge/protected_inbox_store.py
- devices/chatik-bridge/test_protected_inbox_store.py
- devices/chatik-bridge/control_ack_book.py
- devices/chatik-bridge/test_control_ack_book.py

From the repository worktree (source-only):

    python -B -m unittest discover -s devices/chatik-bridge -p test_protected_inbox_store.py -v
    python -B -m unittest discover -s devices/chatik-bridge -p test_control_ack_book.py -v

10 protected-store + 6 shared-ACK synthetic tests passed. Full source unittest
discovery in the current worktree passed 50 (28 frozen bridge, 6 packaging, 16
new). The existing frozen CLI --self-test remains 28 by design. A future
package version must explicitly include these modules/tests and new minimum
count rather than changing the already built executable's claim.

## Protected Inbox store contract

The store implements existing InboxQueue injection (namespace
ChatikDeviceBridge-V10/inbox-v1, binding, load(), replace(old_seq,new_ledger)).
Main owns authorization. Constructor defaults to deny, and explicit
owner_confirmed True is required; newly_paired True may initialize only a
genuinely new unique scoped binding. Normal missing ledger is failure, not
empty history or a duplicate-beep opportunity. A pre-existing ledger must
not be overwritten during fresh initialization.

Native next-candidate path, supplied explicitly by a reviewed physical pairing
provisioner (never scanned/created by this implementation):

    %LOCALAPPDATA%/Chatik/Devices/ChatikDeviceBridge-V10/inbox-v1/<64hex binding>/writer.lock
    %LOCALAPPDATA%/Chatik/Devices/ChatikDeviceBridge-V10/inbox-v1/<64hex binding>/outbox.dpapi

Root and one-byte writer lock must already exist and have current user/
system/admin-only protected ACL; no reparse ancestors, no multi-link ledger/
lock file, stable lstat vs handle identity. Windows-only backend accepts exact
local app-owned root (no UNC, path traversal, ADS, broad search). Holds
exclusive first-byte writer lock until close. Native write: create an
exclusive random temporary file in this checked private binding root,
check inherited ACL and handle identity before writing encrypted bytes,
flush+fsync, re-check old destination/own temp/lease identity, Win32
MoveFileExW WRITE_THROUGH (REPLACE_EXISTING only for existing CAS; no replace
on initialization). Verify resulting file identity and re-read exact
DPAPI-decrypted committed ledger under lock; if any ambiguity/error,
fail closed, do not report a queue/receipt commit. Cleanup is only own
checked temporary file. No ACL or firewall changes, directory creation,
legacy paths/keys, credential migration, broad file operation or real
provider credentials in this layer.

DPAPI CryptProtectData/CryptUnprotectData CurrentUser, UI_FORBIDDEN,
domain/binding SHA-256 optional entropy, no LOCAL_MACHINE and no plaintext
fallback. Strict bounded envelope, UTF-8/JSON rejects duplicate fields and
non-finite constants, existing Inbox ledger validator, compare-and-swap
increasing revision, preserve existing immutable identity and every
attempted/terminal tombstone, reject dropping rows/new delivered/read rows,
no reported success if verification fails. Detect ledger mutation/rollback
during held exclusive lease by content+revision fence. Cross-process restart
rollback of legitimate old encrypted file by same-account administrator
is outside this protection (no trusted external monotonic counter).
Same-user malicious code/admin is outside DPAPI/ACL boundary; native paths
are still guarded and rechecked for tampering, not a general hardened
sandbox. Windows DPAPI/ACL/file-lock/atomic move need explicit real QA in
a separately provisioned isolated test root before deployment.

Tests inject deterministic synthetic protection/lock/files, never invoke native
DPAPI, file ACL, actual user directory or disk operations from the store.
Tests cover explicit pairing, missing/tampered file, cross-binding copy,
exclusive writer, CAS and immutable tombstones, atomic failed/uncertain
commit, fake crypto failure, attempted flag persisted before COMPLETE_INBOX,
restart silent retry and physical receipt, raw stat guard cases.

## Shared reservation book contract

AckBook is pure main/bridge-session state; caller proves authenticated actual
Chatik control connection and supplies the returned identity Session object.
open() only explicit authenticated_chatik=True, owner_mode=chatik; reconnect
revokes prior objects and reservations. Max 8192 reserved IDs per session
(no eviction or reuse by another domain/identity). Reserve preexisting stable
TASK and INBOX full logical IDs via reserve_fixed (exact known nonzero wire ID,
validated upstream domain DTO). Distinct full event/domain collision rejects,
never manufacture a new stable ID. Register all known persisted active and
retained Inbox IDs when creating a session; register stable task IDs before
allocating any quota IDs. Future fixed collision with an already reserved
quota ID must wait for actual new session, not silently override. Quota
reserve_quota atomically allocates distinct IDs for whole generation
(CQBEGIN+0..5 rows+CQCOMMIT), bounded random retries, never uses zero or a
fixed/saturated ID. Same immutable generation frame retries only, order
advances on correct actual ACK. PING zero reserved only with marker ff fc.

begin(session,reservation,wire,voice_active=False) allows one pending immutable
offer (correct wire verb, ID and domain; exact known generation+index).
Only actual authenticated physical seven-byte ACK marker+ID and same Pending
identity accepts; wrong marker/id, stale offer, old session or cross-domain
receipt ignored. No inferred task progress, quota restore or Inbox delivered
when queued. INBOX first audible wire not repeated and later exact payload
silent retry; caller's protected queue persists attempt before begin().
READ ff fe only for actual offered/ACKed INBOX reservation of current session,
same ID, valid unread<=16; never interprets unrelated task/quota or old
connection's read as delivery. Any uncertain ACK/transport/PTT interruption
calls uncertain() revoking the whole session; **caller must close actual
transport before another send**. Reserve again only after new authenticated
connection. Stable task updated after previous confirmed ACK on reliable
ordered TLS stream by same ID; existing physical protocol does not carry
per-update sequence/checksum, so cannot prove malicious or duplicated same-ID
ACK distinct from previous update absent a new firmware protocol. Do not
reuse same-ID command after uncertain send on same control channel.

Synthetic tests use existing TaskCommand, QuotaTransaction and InboxQueue
wire fixtures end-to-end to the book; forced collisions/capacity/exact
ACK+READ/old identity/connection epoch and silent retry, no actual sockets.

## Next integration sequence (not done)

1. Protected native pairing provisioner creates independent Chatik-only key/
   cert, DPAPI pairing secret and one new ACL-protected Inbox binding root+lock
   under owner consent; test with synthetic and independently isolated native
   QA, no old Dot files. Bind pending notices to real current owner journal
   evidence; ephemeral quota roster revisions must not survive restart as
   identity proof; dedup stable event source on confirmed restoration only.
2. Review native DPAPI/ACL/atomic write implementation in isolated real test
   location, including file/ACL/reparse/path swap failures, lock contention
   and crash recovery. No claims of native verification until that occurs.
3. Integrate AckBook in a *new* bridge candidate, one control writer and
   actual socket/session close on timeout or interrupt; reserve all existing
   active/tombstone Inbox wire IDs and current stable task reservation IDs
   before quota allocations (fail closed on any domain conflict). Use a
   bounded storage executor separate from voice/control so durable CAS/FS
   latency can't block audio. Recheck owner/consent/freshness before send;
   mode switch revokes pending, no claim of erasing a delivered display.
4. Only then add strict typed main consent+notification controller (no raw
   texts/tokens, roster revision ACK-gated), test actual IPC pipe lifecycle,
   mode switch, full/read, repeated PTT, reconnect, lost ACK and beep once
   with firmware on isolated physical M5. Candidate stays disabled and
   manifest omits Inbox until reviewed, tested and explicitly installed.
5. Current frozen module/active Dot Bridge/V9 remain untouched. Repackage with
   new exact source pins/version only after integration+QA; don't modify old
   package manifest or publish a candidate as working.
