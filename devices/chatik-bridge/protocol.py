"""Chatik-only V10 host protocol candidate. Import has no I/O side effects.

No listeners/startup, no legacy Bridge import, no config/key file reads, and no
account authentication. A reviewed Devices worker must supply a fresh Chatik
pairing, an already established TLS server channel and an actual ready sink.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import hmac
import ipaddress
import re
import secrets
import ssl
import time
from pathlib import Path

NAMESPACE = "ChatikDeviceBridge-V10"
DEFAULT_VOICE_PORT = 18655
LEGACY_DEFAULT_PORTS = {17655, 17656}
MAX_PROFILES = 5
EPOCH_MIN, EPOCH_MAX = 1704067200, 2147483647
FRESH_SECONDS = 90
TOKEN = re.compile(r"[0-9a-f]{64}\Z")
GENERATION = re.compile(r"[0-9a-f]{16}\Z")
PRIVATE = tuple(ipaddress.IPv4Network(x) for x in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
PREFIX = {"voice": b"M5CHATMIC/1 ", "control": b"M5CHATCTRL/1 "}


def config_root(app_private_root: Path) -> Path:
    """Namespace only, never creates/reads any directory. Caller secures ACL/DPAPI."""
    if not isinstance(app_private_root, Path) or not app_private_root.is_absolute():
        raise ValueError("An explicit private Devices data root is required")
    return app_private_root / NAMESPACE


@dataclass(frozen=True)
class ChatikPairing:
    host: str
    voice_port: int
    token: str = field(repr=False)
    mode: str = "chatik"
    version: int = 1

    def __post_init__(self):
        try:
            ip = ipaddress.IPv4Address(self.host)
        except (ValueError, TypeError):
            raise ValueError("An explicit RFC1918 IPv4 address is required") from None
        if type(self.host) is not str or str(ip) != self.host or not any(ip in block for block in PRIVATE):
            raise ValueError("An explicit RFC1918 IPv4 address is required")
        if type(self.voice_port) is not int or not 1024 <= self.voice_port < 65535 or {self.voice_port, self.voice_port + 1} & LEGACY_DEFAULT_PORTS:
            raise ValueError("Use a separate private Chatik voice/control port pair")
        if type(self.token) is not str or not TOKEN.fullmatch(self.token):
            raise ValueError("Invalid Chatik device pairing")
        if self.mode != "chatik" or type(self.version) is not int or self.version != 1:
            raise ValueError("Invalid Chatik-only protocol mode")

    @property
    def control_port(self):
        return self.voice_port + 1


def new_pairing(*, host, voice_port=DEFAULT_VOICE_PORT, owner_confirmed=False):
    """Memory-only fresh device pairing identity; no copy/migration from Dot."""
    if owner_confirmed is not True:
        raise PermissionError("Physical Chatik pairing approval required")
    return ChatikPairing(host, voice_port, secrets.token_hex(32))


def _enabled(owner_mode, owner_enabled, ready):
    return owner_mode == "chatik" and owner_enabled is True and ready is True


def verify_hello(line, role, pairing):
    """Exact, role/domain-separated token comparison; never log wire bytes."""
    if type(line) is not bytes or type(role) is not str or role not in PREFIX or not isinstance(pairing, ChatikPairing):
        return False
    expected = PREFIX[role] + pairing.token.encode("ascii") + b"\n"
    return hmac.compare_digest(line, expected)


def usb_auth_command(status, pairing, *, owner_mode, owner_enabled):
    """Prepare but never send USB negotiation. Reject legacy READY/PAIRING."""
    if not isinstance(pairing, ChatikPairing) or not _enabled(owner_mode, owner_enabled, status == b"CHATIK_READY\n"):
        return None
    return b"USBCHATMIC/1 " + pairing.token.encode("ascii") + b"\n"


def usb_auth_accepted(response):
    return type(response) is bytes and response == b"OK USBCHATMIC/1\n"


def _receive_hello(channel, n, deadline, monotonic):
    # Read only exact handshake line; never consume following binary PCM.
    data = bytearray()
    while len(data) < n and monotonic() < deadline:
        channel.settimeout(max(.001, min(.25, deadline - monotonic())))
        try:
            part = channel.recv(1)
        except TimeoutError:
            continue
        if not part or len(part) != 1:
            return bytes(data)
        data.extend(part)
        if part == b"\n":
            break
    return bytes(data)


def negotiate_channel(channel, role, pairing, *, owner_mode, owner_enabled=False, ready=False, monotonic=time.monotonic, still_allowed=lambda:True):
    """Core negotiation after surrounding transport authentication.

    Unit tests use fake streams. Live caller MUST use accept_tls_channel, not
    this helper, with a new per-mode TLS server certificate and validated
    pairing. 'ready' must only mean a genuine ready audio/control consumer.
    """
    if not _enabled(owner_mode, owner_enabled, ready) or type(role) is not str or role not in PREFIX or not isinstance(pairing, ChatikPairing):
        return False
    try:
        # Fixed length and timeout; no public errors or logging raw auth.
        line = _receive_hello(channel, len(PREFIX[role]) + 65, monotonic() + 3.0, monotonic)
        if not verify_hello(line, role, pairing) or still_allowed() is not True:
            return False
        channel.sendall(b"OK\n")
        return True
    except (OSError, EOFError, TimeoutError, ValueError):
        return False


def accept_tls_channel(channel, role, pairing, *, owner_mode, owner_enabled=False, ready=False, still_allowed=lambda:True):
    """Explicit live endpoint primitive, used only after owner-approved service start.

    The caller owns a real TLS server socket, context/cert validation and
    close on False. This guard never opens a listener or downgrades to plain
    TCP. Pairing discovery/storage/physical provisioning are separate work.
    """
    try:
        if not isinstance(channel, ssl.SSLSocket) or channel.version() not in ("TLSv1.2", "TLSv1.3"):
            return False
    except (OSError,ValueError):
        return False
    return negotiate_channel(channel, role, pairing, owner_mode=owner_mode, owner_enabled=owner_enabled, ready=ready, still_allowed=still_allowed)


@dataclass(frozen=True)
class QuotaRow:
    slot: int
    observed_at: int
    status: str
    five_remaining: int | None = None
    five_reset: int | None = None
    week_remaining: int | None = None
    week_reset: int | None = None

    def validate(self, now):
        if type(self.slot) is not int or not 0 <= self.slot < MAX_PROFILES or self.status not in ("F", "S", "U"):
            raise ValueError("Invalid quota slot/status")
        if self.status == "U":
            if type(self.observed_at) is not int or self.observed_at != 0 or any(x is not None for x in (self.five_remaining, self.five_reset, self.week_remaining, self.week_reset)):
                raise ValueError("Unavailable quota must not pretend to contain data")
        elif type(self.observed_at) is not int or not EPOCH_MIN <= self.observed_at <= min(EPOCH_MAX, now):
            raise ValueError("Invalid actual observation time")
        if self.status == "F" and now - self.observed_at > FRESH_SECONDS:
            raise ValueError("Old observation not fresh")
        for remaining in (self.five_remaining, self.week_remaining):
            if remaining is not None and (type(remaining) is not int or not 0 <= remaining <= 100):
                raise ValueError("Invalid quota percentage")
        for reset in (self.five_reset, self.week_reset):
            if reset is not None and (type(reset) is not int or not EPOCH_MIN <= reset <= EPOCH_MAX):
                raise ValueError("Invalid quota reset timestamp")
        if self.status == "F" and self.five_remaining is None and self.week_remaining is None:
            raise ValueError("No current quota reading")
        # A reset time may be in the past: never manufacture replenishment.
        # Windows are normalized by desktop from actual provider observations.
        return self

    def fields(self):
        def val(x):
            return "-" if x is None else str(x)
        return (str(self.slot), f"{self.observed_at:010d}", f"P{self.slot+1}", self.status,
                val(self.five_remaining), val(self.five_reset), val(self.week_remaining), val(self.week_reset))


@dataclass(frozen=True)
class QuotaSnapshot:
    generation: str
    rows: tuple[QuotaRow, ...]
    confirmed_at: int

    def __post_init__(self):
        if type(self.generation) is not str or not GENERATION.fullmatch(self.generation) or self.generation == "0" * 16:
            raise ValueError("Invalid opaque snapshot generation")
        if type(self.confirmed_at) is not int or not EPOCH_MIN <= self.confirmed_at <= EPOCH_MAX:
            raise ValueError("Invalid snapshot clock")
        if type(self.rows) is not tuple or len(self.rows) > MAX_PROFILES:
            raise ValueError("Invalid full quota roster")
        for slot, row in enumerate(self.rows):
            if not isinstance(row, QuotaRow) or row.slot != slot:
                raise ValueError("Quota roster must have contiguous ordered slots")
            row.validate(self.confirmed_at)

    @classmethod
    def from_rows(cls, rows, *, confirmed_at, generation=None):
        if not isinstance(rows,(list,tuple)) or len(rows)>MAX_PROFILES:
            raise ValueError('Invalid bounded quota roster')
        value = generation if generation is not None else f"{(secrets.randbits(64) or 1):016x}"
        return cls(value, tuple(rows), confirmed_at)


@dataclass(frozen=True)
class Command:
    ack_id: int
    wire: bytes


class QuotaTransaction:
    """Single immutable roster, sequential ACKs; caller serializes control I/O.

    No automatic socket/clock-timer sends, no inbox notifications. A fully
    authenticated Chatik control session and a true fresh snapshot are
    required; no representation or downgrade to legacy DATA/TASK.
    """

    def __init__(self, snapshot, *, next_id=lambda: secrets.randbits(32) or 1):
        if not isinstance(snapshot, QuotaSnapshot):
            raise ValueError("Invalid quota transaction")
        self.snapshot = snapshot
        self._commands = []
        used = set()

        def append(op, fields):
            ident = next_id()
            if type(ident) is not int or not 1 <= ident <= 0xffffffff or ident in used:
                raise ValueError("Duplicate or invalid control ACK ID")
            used.add(ident)
            wire = " ".join((op, f"{ident:08x}", snapshot.generation, *fields)).encode("ascii") + b"\n"
            if len(wire) > 256 or len(wire.split()) > 16:
                raise ValueError("Quota frame exceeds firmware bounds")
            self._commands.append(Command(ident, wire))

        append("CQBEGIN", (str(len(snapshot.rows)),))
        for row in snapshot.rows:
            append("CQUOTA", row.fields())
        append("CQCOMMIT", ())
        self._commands = tuple(self._commands)
        self._index = 0
        self._pending = False
        self._failed = False

    @property
    def state(self):
        if self._failed:
            return "failed"
        if self._index == len(self._commands):
            return "committed"
        return "waiting-ack" if self._pending else "ready"

    def offer(self, *, authenticated_chatik=False, voice_active=True, now=None):
        # Metadata must yield to PTT; check auth/mode in enclosing worker too.
        if self.state != "ready" or authenticated_chatik is not True or voice_active is not False:
            return None
        if type(now) is not int or not self.snapshot.confirmed_at <= now <= EPOCH_MAX:
            return None
        # A transaction cannot outlive the firmware's 30-second staging TTL;
        # start a fresh snapshot after transport epoch changes or delay.
        if now - self.snapshot.confirmed_at > 30:
            self._failed = True
            return None
        if any(row.status == "F" and now - row.observed_at > FRESH_SECONDS for row in self.snapshot.rows):
            self._failed = True
            return None
        self._pending = True
        return self._commands[self._index].wire

    def acknowledge(self, packet):
        if not self._pending or self.state != "waiting-ack" or type(packet) is not bytes or len(packet) != 7 or packet[:2] != b"\xff\xff":
            return "ignored"
        ident = int.from_bytes(packet[2:6], "big")
        if ident != self._commands[self._index].ack_id:
            return "ignored"
        status = packet[-1]
        self._pending = False
        if status == 0:
            self._index += 1
            return "committed" if self.state == "committed" else "accepted"
        if status == 1:
            return "busy"  # same immutable frame may be offered later
        self._failed = True
        return "full" if status == 2 else "conflict" if status == 4 else "invalid"

    def timeout(self):
        if self._pending:
            self._pending = False
            return "unconfirmed"
        return "ignored"


FRAME_BYTES = 640  # 16 kHz, mono, signed int16 little-endian, 20 ms
MAX_FEED = 8192
MAX_UTTERANCE_FRAMES = 30000  # 10 minutes, matches max Live session cap


@dataclass(frozen=True)
class PCMEvent:
    kind: str
    frame: bytes | None = field(default=None, repr=False)


class PCMDecoder:
    """Bounded stream decoder, no storage, no playback and no provider calls.

    Only attach after exact approved Chatik audio authentication. Consumer
    attaches the already scoped audio path. Each packet has uint16 BE length
    640, PCM16LE payload, or zero-length release. Reject partial/invalid data.
    """

    def __init__(self, max_frames=4500):
        if type(max_frames) is not int or not 1 <= max_frames <= MAX_UTTERANCE_FRAMES:
            raise ValueError("Invalid bounded audio window")
        self.max_frames = max_frames
        self._buffer = bytearray()
        self._count = 0
        self._closed = False

    def abort(self):
        for i in range(len(self._buffer)):
            self._buffer[i] = 0
        self._buffer.clear()
        self._count = 0
        self._closed = True

    def feed(self, data):
        if self._closed or type(data) is not bytes or len(data) > MAX_FEED:
            self.abort()
            raise ValueError("Invalid audio input")
        self._buffer.extend(data)
        offset = 0
        out = []
        try:
            while len(self._buffer) - offset >= 2:
                length = int.from_bytes(self._buffer[offset:offset+2], "big")
                if length not in (0, FRAME_BYTES):
                    raise ValueError("Invalid audio frame")
                if len(self._buffer) - offset < length + 2:
                    break
                if length == 0:
                    if self._count:
                        out.append(PCMEvent("end"))
                    self._count = 0
                else:
                    if self._count >= self.max_frames:
                        raise ValueError("Audio window exceeded")
                    self._count += 1
                    out.append(PCMEvent("frame", bytes(self._buffer[offset+2:offset+length+2])))
                offset += length + 2
            # At most 641 bytes retained between bounded feeds.
            for i in range(offset):
                self._buffer[i] = 0
            del self._buffer[:offset]
            return tuple(out)
        except Exception:
            self.abort()
            raise

    def finish(self):
        """Transport loss before release is not a complete utterance."""
        complete = not self._closed and not self._buffer and self._count == 0
        self.abort()
        return complete
