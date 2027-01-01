from __future__ import annotations
import ctypes
import json
import os
import unittest

from usb_pair_native import (open_chatik_pairing, resolve_chatik_port, parse_selection,
                             UsbPairError, validate_config_line, _parse_diag,
                             _DCB, _Timeouts, _Win32, STATUS, ACK)

CHOICE = {"port":"COM5","instance_id":r"USB\VID_1A86&PID_55D4\FIXTURE-ONLY"}
DIAG = (
    b"V10.0-candidate uptime=1234 id=7 flash=8388608 psram=0 healthy=1 paired=0 rtc=1 "
    b"wifi=0 link=0 ctrl=0 usb=0 busy=0 test=0 free=0 live=0 err=0 cycles=0 "
    b"endpoint=CHATIK switching=0 game=0 rssi=-50 page=0\n"
)
def config(**overrides):
    obj = {"ssid":"fixture","password":"fixture-password","host":"192.168.22.1",
           "port":18750,"token":"a"*64,"ca_pem":"-----BEGIN CERTIFICATE-----\n"+"A"*100+"\n-----END CERTIFICATE-----\n",
           "time":1798894724}
    obj.update(overrides)
    return b"CONFIG_CHATIK "+json.dumps(obj,ensure_ascii=True,separators=(",",":")).encode("ascii")+b"\n"

class FakePort:
    def __init__(self, selection, authorize):
        self.selection=selection
        self.authorize=authorize
        self.writes=[]
        self.buf=bytearray()
        self.status=b"CHATIK_PAIRING\r\n"
        self.diag=DIAG.replace(b"\n",b"\r\n")
        self.ack=b"OK CONFIG_CHATIK\r\n"
        self.closed=0
        self.present=True
        self.short_write=False
        self.before_config=None
        self.on_config=None
    def verify_present(self): return self.present
    def read(self,n):
        out=bytes(self.buf[:n])
        del self.buf[:n]
        return out
    def write(self,data):
        self.writes.append(data)
        if data==b"STATUS\n": self.buf.extend(self.status)
        if data==b"DIAG\n": self.buf.extend(self.diag)
        if data.startswith(b"CONFIG_CHATIK "):
            if self.on_config: self.on_config()
            self.buf.extend(self.ack)
            if self.short_write: return len(data)-1
        return len(data)
    def close(self): self.closed+=1

class Clock:
    def __init__(self): self.t=0
    def __call__(self): self.t+=.002; return self.t

class USBTests(unittest.TestCase):
    def session(self, valid=lambda:True, **kwargs):
        self.fake=None
        def factory(selection,authorize):
            self.fake=FakePort(selection,authorize)
            return self.fake
        return open_chatik_pairing(CHOICE, authorize=valid, owner_confirmed=True,
                                    physical_window=True, native_factory=factory,
                                    monotonic=Clock(), **kwargs)
    def assert_code(self, code, func):
        with self.assertRaises(UsbPairError) as e:
            func()
        self.assertEqual(e.exception.code,code)
        self.assertEqual(str(e.exception),code)
    def test_explicit_consent_before_any_io(self):
        def forbidden(*_): self.fail("unexpected native factory")
        self.assert_code("not-authorized",lambda:open_chatik_pairing(CHOICE,authorize=lambda:True,native_factory=forbidden))
        self.assert_code("not-authorized",lambda:open_chatik_pairing(CHOICE,authorize=lambda:False,owner_confirmed=True,physical_window=True,native_factory=forbidden))
        allow=[True]
        s=open_chatik_pairing(CHOICE,authorize=lambda:allow[0],owner_confirmed=True,physical_window=True,native_factory=forbidden)
        allow[0]=False
        self.assert_code("not-authorized",s.__enter__)
    def test_exact_port_identity(self):
        self.assertEqual(parse_selection(CHOICE).port,"COM5")
        for p in (r"\\.\COM5","COM0","COM05","COM5\\evil","COM5\n","com5"):
            self.assert_code("invalid-selection",lambda:parse_selection({**CHOICE,"port":p}))
        for inst in (r"USB\VID_1A86&PID_55D3\A",r"USB\VID_1A86&PID_55D4\..\A", "BTH\\A"):
            self.assert_code("invalid-selection",lambda:parse_selection({**CHOICE,"instance_id":inst}))
        self.assertEqual(resolve_chatik_port("COM5",native_resolver=lambda _: [CHOICE]),CHOICE)
        self.assert_code("identity-mismatch",lambda:resolve_chatik_port("COM5",native_resolver=lambda _: [CHOICE,CHOICE]))
        self.assert_code("identity-mismatch",lambda:resolve_chatik_port("COM6",native_resolver=lambda _: [CHOICE]))
        self.assert_code("identity-mismatch",lambda:resolve_chatik_port("COM5",native_resolver=lambda _: []))
    def test_full_success_crlf_normalized_exact_bytes(self):
        wire=config(ssid="fixture-Ж")
        with self.session() as usb:
            self.assertEqual(usb.probe(), STATUS)
            self.assertEqual(usb.write_config(wire), ACK)
        self.assertEqual(self.fake.writes,[b"STATUS\n",b"DIAG\n",b"STATUS\n"]*2+[wire])
        self.assertEqual(self.fake.closed,1)
    def test_dot_or_wrong_window_not_touched(self):
        for status in (b"PAIRING\r\n",b"READY\r\n",b"CHATIK_READY\r\n",b"xCHATIK_PAIRING\r\n"):
            with self.session() as usb:
                self.fake.status=status
                self.assert_code("not-pairing",usb.probe)
                self.assertEqual(self.fake.writes,[b"STATUS\n"])
    def test_strict_idle_diag_fields(self):
        self.assertTrue(_parse_diag(DIAG))
        for line in (DIAG.replace(b"busy=0",b"busy=1"),DIAG.replace(b"endpoint=CHATIK",b"endpoint=DOT"),
                     DIAG.replace(b"healthy=1",b"healthy=0"),DIAG.replace(b"test=0",b"test=1"),
                     DIAG.replace(b"usb=0",b"usb=1"),DIAG.replace(b"game=0",b"game=1"),
                     DIAG.replace(b" switching=0",b""),DIAG.replace(b"busy=0",b"busy=0 busy=0")):
            with self.session() as usb:
                self.fake.diag=line
                self.assert_code("not-idle",usb.probe)
                self.assertEqual(self.fake.writes,[b"STATUS\n",b"DIAG\n"])
    def test_recheck_present_and_idle_before_config(self):
        with self.session() as usb:
            usb.probe()
            self.fake.present=False
            self.assert_code("identity-mismatch",lambda:usb.write_config(config()))
        self.assertEqual(self.fake.writes,[b"STATUS\n",b"DIAG\n",b"STATUS\n"])
        with self.session() as usb:
            usb.probe()
            self.fake.status=b"CHATIK_READY\r\n"
            self.assert_code("not-pairing",lambda:usb.write_config(config()))
        self.assertTrue(all(not w.startswith(b"CONFIG") for w in self.fake.writes))
    def test_revocation_before_write_never_config(self):
        allow=[True]
        with self.session(lambda:allow[0]) as usb:
            usb.probe()
            allow[0]=False
            self.assert_code("not-authorized",lambda:usb.write_config(config()))
        self.assertTrue(all(not w.startswith(b"CONFIG") for w in self.fake.writes))
    def test_partial_or_wrong_ack_is_uncertain_and_never_resends(self):
        for variant in ("short","wrong","timeout","revoke"):
            allow=[True]
            wire=config()
            with self.session(lambda:allow[0]) as usb:
                usb.probe()
                if variant=="short": self.fake.short_write=True
                if variant=="wrong": self.fake.ack=b"OK CONFIG\r\n"
                if variant=="timeout": self.fake.ack=b""
                if variant=="revoke": self.fake.on_config=lambda:allow.__setitem__(0,False)
                self.assert_code("uncertain",lambda:usb.write_config(wire))
                self.assert_code("already-used",lambda:usb.write_config(wire))
            self.assertEqual(self.fake.writes.count(wire),1)
            self.assertEqual(self.fake.closed,1)
    def test_config_parser_injection_utf8_and_shape(self):
        valid=config(ssid="fixture-Ж")
        validate_config_line(valid)
        cases=(valid.replace(b"CONFIG_CHATIK",b"CONFIG"),valid[:-1],valid+b"\n",valid.replace(b"\\u0416","Ж".encode()),
               config(host="8.8.8.8"),config(port=65535),config(password="x"),config(bogus="value"),
               config(token="A"*64),valid.replace(b'"time":',b'"time":1798894724,"time":'),
               config(ssid="a\nb"),config(ca_pem="-----BEGIN PRIVATE KEY-----"))
        for bad in cases:
            self.assert_code("invalid-config",lambda:validate_config_line(bad))
        with self.session() as usb:
            usb.probe()
            self.assert_code("invalid-config",lambda:usb.write_config(cases[0]))
        self.assertTrue(all(not w.startswith(b"CONFIG") for w in self.fake.writes))
    def test_unsolicited_traffic_no_commands(self):
        def factory(selection,authorize):
            self.fake=FakePort(selection,authorize)
            self.fake.buf.extend(b"\x00")
            return self.fake
        s=open_chatik_pairing(CHOICE,authorize=lambda:True,owner_confirmed=True,physical_window=True,native_factory=factory)
        self.assert_code("wrong-reply",s.__enter__)
        self.assertEqual(self.fake.writes,[])
        self.assertEqual(self.fake.closed,1)
    def test_native_abi_and_symbol_bindings_only(self):
        if os.name!="nt": self.skipTest("Windows native ABI only")
        self.assertEqual(ctypes.sizeof(_DCB),28)
        self.assertEqual(ctypes.sizeof(_Timeouts),20)
        api=_Win32()
        self.assertTrue(callable(api.CreateFileW))
        self.assertTrue(callable(api.CM_Locate_DevNodeW))
        # Deliberately no native PnP query, COM open, call or driver changes.
if __name__=="__main__":
    unittest.main()
