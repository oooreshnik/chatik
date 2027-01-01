"""V10 Chatik-only USB configuration. No OS/device access on import.

Trusted owner main confirms one selected CH9102 USB instance and physical
CHATIK_PAIRING window, then invokes inside the verified configure child.
Windows: exclusive non-overlapped handle, 460800 8N1, no DTR/RTS/flow control.
No Dot commands, no port probing, no endpoint switching, no auto retry.
"""
from __future__ import annotations

import ctypes as C
from ctypes import wintypes as W
from dataclasses import dataclass
import ipaddress
import json
import os
import re
import time

MAX_LINE = 8192
MAX_DIAG = 4096
MAX_REPLY_SECONDS = 3.0
CONFIG_PREFIX = b"CONFIG_CHATIK "
STATUS = b"CHATIK_PAIRING\n"
ACK = b"OK CONFIG_CHATIK\n"
EPOCH_MIN = 1704067200
EPOCH_MAX = 2147483647
PORT = re.compile(r"COM[1-9][0-9]{0,2}\Z")
INSTANCE = re.compile(r"USB\\VID_1A86&PID_55D4\\[A-Z0-9&._#-]{1,128}\Z")
TOKEN = re.compile(r"[0-9a-f]{64}\Z")
PEM = re.compile(r"-----BEGIN CERTIFICATE-----\n(?:[A-Za-z0-9+/=]+\n)+-----END CERTIFICATE-----\n\Z")
SAFE_DIAG = re.compile(rb"[A-Za-z][A-Za-z0-9_]*=(?:-?[0-9]+|CHATIK|DOT)\Z")

class UsbPairError(RuntimeError):
    """Only finite public reason codes; never wrap native or data exceptions."""
    CODES = frozenset({
        "not-authorized", "invalid-selection", "identity-mismatch", "port-unavailable",
        "not-pairing", "not-idle", "invalid-config", "timeout", "wrong-reply",
        "uncertain", "already-used", "unsupported-platform",
    })
    def __init__(self, code):
        self.code = code if code in self.CODES else "port-unavailable"
        super().__init__(self.code)

@dataclass(frozen=True)
class USBSelection:
    port: str
    instance_id: str

def parse_selection(value):
    if type(value) is not dict or set(value) != {"port", "instance_id"}:
        raise UsbPairError("invalid-selection")
    port, instance = value["port"], value["instance_id"]
    # Windows normalizes device instance ID case; caller may not supply paths.
    if type(port) is not str or not PORT.fullmatch(port) or type(instance) is not str:
        raise UsbPairError("invalid-selection")
    if len(instance) > 160 or not instance.isascii() or not INSTANCE.fullmatch(instance.upper()):
        raise UsbPairError("invalid-selection")
    return USBSelection(port, instance.upper())

def _allowed(authorize):
    try:
        return callable(authorize) and authorize() is True
    except Exception:
        return False

def _require(authorize):
    if not _allowed(authorize):
        raise UsbPairError("not-authorized")

def _json_unique(pairs):
    out = {}
    for key, value in pairs:
        if key in out:
            raise ValueError("duplicate")
        out[key] = value
    return out

def _wifi_field(value, lo, hi):
    if type(value) is not str:
        return False
    raw = value.encode("utf-8")
    return lo <= len(raw) <= hi and not any(x < 32 or x == 127 for x in raw)

def validate_config_line(line):
    """Reject injection/malformed/foreign config before any serial write.
    Bytes remain exact; no rewrite, no raw error or data returned.
    """
    try:
        if type(line) is not bytes or not line.startswith(CONFIG_PREFIX):
            raise ValueError()
        if not len(CONFIG_PREFIX) < len(line) <= MAX_LINE or line[-1:] != b"\n":
            raise ValueError()
        if any(c < 32 or c > 126 for c in line[:-1]):
            raise ValueError()
        obj = json.loads(line[len(CONFIG_PREFIX):-1].decode("ascii"),
                         object_pairs_hook=_json_unique)
        if type(obj) is not dict or set(obj) != {"ssid","password","host","port","token","ca_pem","time"}:
            raise ValueError()
        if not _wifi_field(obj["ssid"], 1, 32) or not _wifi_field(obj["password"], 8, 64):
            raise ValueError()
        if len(obj["password"].encode("utf-8")) == 64 and not re.fullmatch(r"[a-fA-F0-9]{64}", obj["password"]):
            raise ValueError()
        ip = ipaddress.IPv4Address(obj["host"])
        if type(obj["host"]) is not str or str(ip) != obj["host"] or not any(
            ip in ipaddress.IPv4Network(x) for x in ("10.0.0.0/8","172.16.0.0/12","192.168.0.0/16")
        ):
            raise ValueError()
        if type(obj["port"]) is not int or not 1 <= obj["port"] < 65535:
            raise ValueError()
        if type(obj["token"]) is not str or not TOKEN.fullmatch(obj["token"]):
            raise ValueError()
        if type(obj["ca_pem"]) is not str or not 128 <= len(obj["ca_pem"]) <= 4095 or not PEM.fullmatch(obj["ca_pem"]):
            raise ValueError()
        if type(obj["time"]) is not int or not EPOCH_MIN <= obj["time"] <= EPOCH_MAX:
            raise ValueError()
    except Exception:
        raise UsbPairError("invalid-config") from None

def _parse_diag(line):
    """DIAG V10.0-candidate only; healthy validates Plus2 in firmware setup."""
    if not line.startswith(b"V10.0-candidate ") or not line.endswith(b"\n"):
        return False
    keys = {}
    for part in line[:-1].split(b" ")[1:]:
        if not SAFE_DIAG.fullmatch(part):
            return False
        key, val = part.split(b"=", 1)
        if key in keys:
            return False
        keys[key] = val
    # Pairing explicitly closes USB/audio paths, no game/bench/armed voice.
    required = {b"endpoint": b"CHATIK", b"healthy": b"1", b"switching": b"0",
                b"usb": b"0", b"busy": b"0", b"test": b"0", b"live": b"0",
                b"game": b"0"}
    return all(keys.get(k) == v for k, v in required.items())

# Fixed-size Windows ABI declarations, kept local and inert until explicit use.
class _DCB(C.Structure):
    _fields_ = [
        ("DCBlength", W.DWORD), ("BaudRate", W.DWORD), ("Flags", W.DWORD),
        ("wReserved", W.WORD), ("XonLim", W.WORD), ("XoffLim", W.WORD),
        ("ByteSize", W.BYTE), ("Parity", W.BYTE), ("StopBits", W.BYTE),
        ("XonChar", C.c_char), ("XoffChar", C.c_char), ("ErrorChar", C.c_char),
        ("EofChar", C.c_char), ("EvtChar", C.c_char), ("wReserved1", W.WORD),
    ]

class _Timeouts(C.Structure):
    _fields_ = [(name, W.DWORD) for name in (
        "ReadIntervalTimeout", "ReadTotalTimeoutMultiplier", "ReadTotalTimeoutConstant",
        "WriteTotalTimeoutMultiplier", "WriteTotalTimeoutConstant",
    )]

class _Win32:
    """Lazily bind only the Win32 calls needed for selected read/write handle."""
    def __init__(self):
        if os.name != "nt":
            raise UsbPairError("unsupported-platform")
        if C.sizeof(_DCB) != 28 or C.sizeof(_Timeouts) != 20:
            raise UsbPairError("unsupported-platform")
        kernel = C.WinDLL("kernel32", use_last_error=True)
        cfg = C.WinDLL("cfgmgr32", use_last_error=True)
        def bind(lib, name, args, restype):
            fn = getattr(lib, name)
            fn.argtypes = args
            fn.restype = restype
            setattr(self, name, fn)
        bind(cfg,"CM_Locate_DevNodeW",[C.POINTER(W.DWORD),W.LPWSTR,W.ULONG],W.ULONG)
        bind(cfg,"CM_Get_DevNode_Status",[C.POINTER(W.ULONG),C.POINTER(W.ULONG),W.DWORD,W.ULONG],W.ULONG)
        bind(cfg,"CM_Get_Device_IDW",[W.DWORD,W.LPWSTR,W.ULONG,W.ULONG],W.ULONG)
        bind(kernel,"QueryDosDeviceW",[W.LPCWSTR,W.LPWSTR,W.DWORD],W.DWORD)
        bind(kernel,"CreateFileW",[W.LPCWSTR,W.DWORD,W.DWORD,C.c_void_p,W.DWORD,W.DWORD,W.HANDLE],W.HANDLE)
        bind(kernel,"CloseHandle",[W.HANDLE],W.BOOL)
        bind(kernel,"GetCommState",[W.HANDLE,C.POINTER(_DCB)],W.BOOL)
        bind(kernel,"SetCommState",[W.HANDLE,C.POINTER(_DCB)],W.BOOL)
        bind(kernel,"SetCommTimeouts",[W.HANDLE,C.POINTER(_Timeouts)],W.BOOL)
        bind(kernel,"ReadFile",[W.HANDLE,C.c_void_p,W.DWORD,C.POINTER(W.DWORD),C.c_void_p],W.BOOL)
        bind(kernel,"WriteFile",[W.HANDLE,C.c_void_p,W.DWORD,C.POINTER(W.DWORD),C.c_void_p],W.BOOL)

def _physical_mapping(api, selection):
    """Targeted PnP lookup; no scanning, no COM open, no credential data."""
    try:
        import winreg
        node = W.DWORD()
        # CM_LOCATE_DEVNODE_NORMAL = 0 excludes absent/phantom devices.
        if api.CM_Locate_DevNodeW(C.byref(node), selection.instance_id, 0) != 0:
            raise ValueError()
        status, problem = W.ULONG(), W.ULONG()
        if api.CM_Get_DevNode_Status(C.byref(status), C.byref(problem), node, 0) != 0:
            raise ValueError()
        if not status.value & 0x8 or status.value & 0x400 or problem.value != 0:
            raise ValueError()  # DN_STARTED, no DN_HAS_PROBLEM
        actual = C.create_unicode_buffer(256)
        if api.CM_Get_Device_IDW(node, actual, len(actual), 0) != 0 or actual.value.upper() != selection.instance_id:
            raise ValueError()
        path = r"SYSTEM\CurrentControlSet\Enum" + "\\" + selection.instance_id + r"\Device Parameters"
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, path, 0, winreg.KEY_READ) as key:
            port, kind = winreg.QueryValueEx(key, "PortName")
        if kind != winreg.REG_SZ or port != selection.port:
            raise ValueError()
        target = C.create_unicode_buffer(4096)
        if not api.QueryDosDeviceW(selection.port, target, len(target)) or not target.value.startswith("\\Device\\"):
            raise ValueError()
        # QueryDosDevice returns an ordered multi-SZ; first is current mapping.
        return target.value
    except Exception:
        raise UsbPairError("identity-mismatch") from None

class _NativePort:
    def __init__(self, selection, authorize):
        self._selection = selection
        self._authorize = authorize
        self._api = _Win32()
        self._handle = None
        _require(authorize)
        self._mapping = _physical_mapping(self._api, selection)
        _require(authorize)
        try:
            # GENERIC_READ|GENERIC_WRITE, share=0, OPEN_EXISTING, synchronous.
            handle = self._api.CreateFileW("\\\\.\\" + selection.port, 0xC0000000, 0, None, 3, 0, None)
            if handle is None or handle == C.c_void_p(-1).value:
                raise UsbPairError("port-unavailable")
            self._handle = handle
            self.verify_present()
            self._set_line()
        except UsbPairError:
            self.close()
            raise
        except Exception:
            self.close()
            raise UsbPairError("port-unavailable") from None

    def _set_line(self):
        # Windows can assert modem lines on initial driver open before the
        # first DCB; the caller must warn of possible reset and recheck STATUS.
        dcb = _DCB()
        dcb.DCBlength = C.sizeof(dcb)
        if not self._api.GetCommState(self._handle, C.byref(dcb)):
            raise UsbPairError("port-unavailable")
        dcb.BaudRate = 460800
        dcb.Flags = 1  # fBinary only; parity, RTS, DTR and flow controls disabled
        dcb.ByteSize, dcb.Parity, dcb.StopBits = 8, 0, 0
        if not self._api.SetCommState(self._handle, C.byref(dcb)):
            raise UsbPairError("port-unavailable")
        check = _DCB()
        check.DCBlength = C.sizeof(check)
        if not self._api.GetCommState(self._handle, C.byref(check)):
            raise UsbPairError("port-unavailable")
        if (check.BaudRate, check.ByteSize, check.Parity, check.StopBits) != (460800, 8, 0, 0) or (check.Flags & 0x7F7F) != 1:
            raise UsbPairError("port-unavailable")
        timeouts = _Timeouts(0xFFFFFFFF, 0, 80, 0, 1500)
        if not self._api.SetCommTimeouts(self._handle, C.byref(timeouts)):
            raise UsbPairError("port-unavailable")

    def verify_present(self):
        _require(self._authorize)
        if self._handle is None or _physical_mapping(self._api, self._selection) != self._mapping:
            raise UsbPairError("identity-mismatch")
        return True

    def read(self, size):
        if self._handle is None or type(size) is not int or not 1 <= size <= 4096:
            raise UsbPairError("port-unavailable")
        _require(self._authorize)
        buf = C.create_string_buffer(size)
        got = W.DWORD()
        try:
            if not self._api.ReadFile(self._handle, buf, size, C.byref(got), None) or got.value > size:
                raise UsbPairError("port-unavailable")
            return bytes(buf.raw[:got.value])
        finally:
            C.memset(buf, 0, size)

    def write(self, data):
        if self._handle is None or type(data) is not bytes or not 1 <= len(data) <= MAX_LINE:
            raise UsbPairError("port-unavailable")
        _require(self._authorize)
        buf = C.create_string_buffer(data, len(data))
        count = W.DWORD()
        try:
            if not self._api.WriteFile(self._handle, buf, len(data), C.byref(count), None):
                raise UsbPairError("port-unavailable")
            return count.value
        finally:
            C.memset(buf, 0, len(data))

    def close(self):
        if self._handle is not None:
            handle, self._handle = self._handle, None
            self._api.CloseHandle(handle)

class USBPairSession:
    def __init__(self, selection, *, authorize, native_factory, monotonic):
        self._selection = selection
        self._authorize = authorize
        self._factory = native_factory
        self._now = monotonic
        self._port = None
        self._spent = False
        self._probed = False

    def __enter__(self):
        _require(self._authorize)
        if self._port is not None or self._spent:
            raise UsbPairError("already-used")
        try:
            self._port = self._factory(self._selection, self._authorize)
        except UsbPairError:
            raise
        except Exception:
            raise UsbPairError("port-unavailable") from None
        try:
            self._verify()
            # Do not purge incoming traffic. Unsolicited/binary data could
            # indicate PCM/boot/reset or wrong device. Fail closed instead.
            if self._read(1):
                raise UsbPairError("wrong-reply")
            return self
        except Exception:
            self.close()
            raise

    def __exit__(self, *_):
        self.close()

    def close(self):
        port, self._port = self._port, None
        self._spent = True
        if port is not None:
            try:
                port.close()
            except Exception:
                pass

    def _verify(self):
        _require(self._authorize)
        try:
            if self._port is None or self._port.verify_present() is not True:
                raise UsbPairError("identity-mismatch")
        except UsbPairError:
            raise
        except Exception:
            raise UsbPairError("identity-mismatch") from None

    def _read(self, size):
        _require(self._authorize)
        try:
            data = self._port.read(size)
        except UsbPairError:
            raise
        except Exception:
            raise UsbPairError("port-unavailable") from None
        if type(data) is not bytes or len(data) > size:
            raise UsbPairError("wrong-reply")
        return data

    def _write(self, data):
        _require(self._authorize)
        try:
            if self._port.write(data) != len(data):
                raise UsbPairError("port-unavailable")
        except UsbPairError:
            raise
        except Exception:
            raise UsbPairError("port-unavailable") from None

    def _line(self, limit):
        buf = bytearray()
        deadline = self._now() + MAX_REPLY_SECONDS
        try:
            while self._now() < deadline:
                value = self._read(1)
                if not value:
                    continue
                buf.extend(value)
                if len(buf) > limit:
                    raise UsbPairError("wrong-reply")
                if value == b"\n":
                    # Exact Arduino Serial.println CRLF, or canonical LF.
                    body = bytes(buf[:-1])
                    if body.endswith(b"\r"):
                        body = body[:-1]
                    if any(c < 32 or c > 126 for c in body):
                        raise UsbPairError("wrong-reply")
                    return body + b"\n"
                if value != b"\r" and not 32 <= value[0] <= 126:
                    raise UsbPairError("wrong-reply")
            raise UsbPairError("timeout")
        finally:
            for i in range(len(buf)):
                buf[i] = 0

    def probe(self):
        _require(self._authorize)
        if self._spent:
            raise UsbPairError("already-used")
        self._probed = False
        self._verify()
        self._write(b"STATUS\n")
        if self._line(64) != STATUS:
            raise UsbPairError("not-pairing")
        self._write(b"DIAG\n")
        if not _parse_diag(self._line(MAX_DIAG)):
            raise UsbPairError("not-idle")
        self._write(b"STATUS\n")
        if self._line(64) != STATUS:
            raise UsbPairError("not-pairing")
        self._verify()
        self._probed = True
        return STATUS

    def write_config(self, line):
        if self._spent or not self._probed:
            raise UsbPairError("already-used")
        validate_config_line(line)
        # Recheck just before sensitive write: identities, physical pairing
        # window, idle mode. Never retry even if acknowledgement is lost.
        self.probe()
        self._spent = True
        try:
            self._verify()
            self._write(line)
            reply = self._line(64)
            if reply != ACK:
                raise UsbPairError("uncertain")
            self._verify()
            return ACK
        except Exception:
            raise UsbPairError("uncertain") from None
        finally:
            self.close()

def open_chatik_pairing(selection, *, authorize, owner_confirmed=False,
                        physical_window=False, native_factory=None,
                        monotonic=time.monotonic):
    """Explicit trusted local owner operation; no I/O until context entry.
    The physical owner must choose CHATIK and open USB pairing on the M5.
    """
    if owner_confirmed is not True or physical_window is not True:
        raise UsbPairError("not-authorized")
    _require(authorize)
    selected = parse_selection(selection)
    return USBPairSession(selected, authorize=authorize,
                          native_factory=native_factory or _NativePort,
                          monotonic=monotonic)

def resolve_chatik_port(port, *, native_resolver=None):
    """Trusted main explicitly selects a COM name; inspect only known CH9102
    PnP VID/PID subtree, return unique present exact match. No port opens.
    """
    if type(port) is not str or not PORT.fullmatch(port):
        raise UsbPairError("invalid-selection")
    if native_resolver is not None:
        try:
            rows = native_resolver(port)
        except Exception:
            raise UsbPairError("identity-mismatch") from None
        if type(rows) is not list or len(rows) != 1:
            raise UsbPairError("identity-mismatch")
        value = parse_selection(rows[0])
        if value.port != port:
            raise UsbPairError("identity-mismatch")
        return {"port": value.port, "instance_id": value.instance_id}
    if os.name != "nt":
        raise UsbPairError("unsupported-platform")
    try:
        import winreg
        api = _Win32()
        root = r"SYSTEM\CurrentControlSet\Enum\USB\VID_1A86&PID_55D4"
        matches = []
        # Bound known-VID/PID stored history. No other devices, no COM probe.
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, root, 0, winreg.KEY_READ) as key:
            count = winreg.QueryInfoKey(key)[0]
            if count > 128:
                raise UsbPairError("identity-mismatch")
            for index in range(count):
                leaf = winreg.EnumKey(key, index)
                try:
                    value = parse_selection({"port":port, "instance_id":"USB\\VID_1A86&PID_55D4\\"+leaf})
                    _physical_mapping(api, value)
                    matches.append(value)
                    if len(matches) > 1:
                        raise UsbPairError("identity-mismatch")
                except UsbPairError:
                    # Any ambiguous result remains a failure after iteration.
                    if len(matches)>1:
                        raise
        if len(matches) != 1:
            raise UsbPairError("identity-mismatch")
        value = matches[0]
        return {"port": value.port, "instance_id": value.instance_id}
    except UsbPairError:
        raise
    except Exception:
        raise UsbPairError("identity-mismatch") from None
