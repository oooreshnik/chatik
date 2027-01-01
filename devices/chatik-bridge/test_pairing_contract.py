from __future__ import annotations
import base64
from dataclasses import replace
import json
import unittest
from pairing_contract import PairingRecord,PairingGate,binding_for,pairing_entropy,cert_fingerprint,new_seed,config_line

NOW=1798790400
# Synthetic PEM-shaped bytes only for non-native contract tests; actual X509
# CA/SAN/validity and key verified by explicit native provisioning QA.
PEM="-----BEGIN CERTIFICATE-----\n"+base64.b64encode(bytes(range(128))).decode()+"\n-----END CERTIFICATE-----\n"

def record(state="pending"):
    token="a"*64
    return PairingRecord("192.168.10.2",18655,token,"fixture-key-password-only",binding_for(token),cert_fingerprint(PEM),NOW,state)

class PairingContractTests(unittest.TestCase):
    def test_explicit_new_seed_no_legacy_or_duplicate(self):
        for mode,confirmed,fresh in (("dot",True,True),("chatik",False,True),("chatik",True,False)):
            with self.assertRaises(PermissionError):new_seed("192.168.10.2",owner_mode=mode,owner_confirmed=confirmed,new_pairing=fresh)
        a=new_seed("192.168.10.2",owner_mode="chatik",owner_confirmed=True,new_pairing=True,wall=lambda:NOW)
        b=new_seed("192.168.10.2",owner_mode="chatik",owner_confirmed=True,new_pairing=True,wall=lambda:NOW)
        self.assertNotEqual(a.token,b.token)
        self.assertNotEqual(a.key_password,b.key_password)
        self.assertNotEqual(pairing_entropy(a.binding),pairing_entropy(b.binding))
        self.assertNotIn(a.token,repr(a));self.assertNotIn(a.key_password,repr(a))
        for host,port in (("127.0.0.1",18655),("192.168.10.2",17655),("8.8.8.8",18655)):
            with self.assertRaises(ValueError):new_seed(host,port=port,owner_mode="chatik",owner_confirmed=True,new_pairing=True,wall=lambda:NOW)

    def test_public_view_and_private_bootstrap_only_paired(self):
        pending=record()
        self.assertNotIn("token",pending.public())
        self.assertNotIn("key_password",pending.public())
        self.assertEqual(pending.public()["protocol"],"chatik-v10/1")
        self.assertNotIn(pending.token,repr(pending));self.assertNotIn(pending.key_password,repr(pending))
        for state in ("pending","configured"):
            with self.assertRaises(PermissionError):record(state).private_bootstrap(owner_confirmed=True,owner_mode="chatik",consumer_ready=True)
        paired=record("paired")
        for confirm,mode,ready in ((False,"chatik",True),(True,"dot",True),(True,"chatik",False)):
            with self.assertRaises(PermissionError):paired.private_bootstrap(owner_confirmed=confirm,owner_mode=mode,consumer_ready=ready)
        self.assertEqual(paired.private_bootstrap(owner_confirmed=True,owner_mode="chatik",consumer_ready=True)["pairing_token"],paired.token)

    def test_exact_firmware_wifi_bounds_usb_wire(self):
        r=record()
        line=config_line(r,PEM,"сеть","synthetic-password",NOW)
        self.assertTrue(line.startswith(b"CONFIG_CHATIK "))
        self.assertEqual(line.count(b"\n"),1);self.assertTrue(all(x<128 for x in line))
        obj=json.loads(line[len(b"CONFIG_CHATIK "):])
        self.assertEqual(set(obj),{"ssid","password","host","port","token","ca_pem","time"})
        self.assertEqual(obj["token"],r.token)
        self.assertNotIn(r.key_password.encode(),line)
        for ssid,pwd in (("","valid-pass"),("я"*17,"valid-pass"),("test\n","valid-pass"),("ok","short"),("ok","z"*64),("ok","x"*65),("ok","a\0abcdefgh")):
            with self.assertRaises(ValueError):config_line(r,PEM,ssid,pwd,NOW)
        self.assertTrue(config_line(r,PEM,"x"*32,"a"*64,NOW).startswith(b"CONFIG_CHATIK "))
        with self.assertRaises(PermissionError):config_line(record("paired"),PEM,"ok","valid-pass",NOW)
        with self.assertRaises(PermissionError):config_line(r,PEM.replace("AAEC","BAEC",1),"ok","valid-pass",NOW)

    def test_physical_status_and_exact_ack_binding_no_stale_attempt(self):
        r=record();allowed=True;clock=NOW
        gate=PairingGate(r,PEM,authorize=lambda:allowed,wall=lambda:clock)
        opts={"owner_confirmed":True,"owner_mode":"chatik","physical_window":True,"usb_status":b"CHATIK_PAIRING\n","voice_idle":True}
        for change in ({"owner_confirmed":False},{"owner_mode":"dot"},{"physical_window":False},{"usb_status":b"CHATIK_READY\n"},{"usb_status":b"PAIRING\n"},{"voice_idle":False}):
            self.assertIsNone(gate.prepare("fixture","synthetic-password",**{**opts,**change}))
        first=gate.prepare("fixture","synthetic-password",**opts)
        self.assertIsNotNone(first)
        self.assertIsNone(gate.acknowledge(first,b"OK CONFIG\n",same_usb_session=True))
        self.assertIsNone(gate.acknowledge(first,b"OK CONFIG_CHATIK\n",same_usb_session=True))
        second=gate.prepare("fixture","synthetic-password",**opts)
        self.assertIsNone(gate.acknowledge(first,b"OK CONFIG_CHATIK\n",same_usb_session=True))
        clock+=121
        self.assertIsNone(gate.acknowledge(second,b"OK CONFIG_CHATIK\n",same_usb_session=True))
        third=gate.prepare("fixture","synthetic-password",**opts)
        allowed=False
        self.assertIsNone(gate.acknowledge(third,b"OK CONFIG_CHATIK\n",same_usb_session=True))
        allowed=True
        fourth=gate.prepare("fixture","synthetic-password",**opts)
        configured=gate.acknowledge(fourth,b"OK CONFIG_CHATIK\n",same_usb_session=True)
        self.assertEqual(configured.state,"configured")
        self.assertIsNone(gate.acknowledge(fourth,b"OK CONFIG_CHATIK\n",same_usb_session=True))
        # Configured status alone/fake channel cannot promote to paired.
        self.assertIsNone(PairingGate(configured,PEM,authorize=lambda:True).verify_configured_tls(object(),object(),owner_confirmed=True,owner_mode="chatik"))

if __name__=="__main__":unittest.main()
