"""Explicit native Chatik-only first-pairing QA in disposable ACL TEMP fixture.
No COM/real USB, radio, actual host listener or production secrets.
"""
from __future__ import annotations
import argparse
from dataclasses import replace
import io
import json
import os
from pathlib import Path
import socket
import ssl
import subprocess
import threading
import time
import unittest
from bridge_cli import bootstrap
from native_inbox_store_qa import NativeFixture
from pairing_contract import PairingGate,cert_fingerprint
from pairing_native import NativePairingStore,PairingStorageError,provision_new_pairing,verify_ca_profile,NS,RECORD_FILE

OPENSSL=Path(r"C:\Program Files\Git\usr\bin\openssl.exe")
HOST="192.168.10.2"
PORT=18655


def provider(stage,host,password,*,wrong=False):
    if not OPENSSL.is_file() or OPENSSL.resolve()!=OPENSSL:raise RuntimeError("Approved local OpenSSL unavailable")
    # Local-only trust root; private RSA key encrypted PKCS#8, password via
    # stdin not argv. Native fixture root protects newly created files.
    san="192.168.10.3" if wrong else host
    result=subprocess.run([str(OPENSSL),"req","-x509","-newkey","rsa:2048","-sha256",
        "-keyout",str(stage/"server-key.pem"),"-out",str(stage/"server-cert.pem"),"-days","730",
        "-subj",f"/CN={host}","-addext","basicConstraints=critical,CA:TRUE",
        "-addext","keyUsage=critical,digitalSignature,keyEncipherment,keyCertSign,cRLSign",
        "-addext","extendedKeyUsage=serverAuth","-addext",f"subjectAltName=IP:{san}","-passout","stdin"],
        input=(password+"\n").encode("ascii"),stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20,
        creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    if result.returncode!=0:raise RuntimeError("Synthetic TLS certificate generation failed")


class PairingNativeTests(unittest.TestCase):
    def setUp(self):
        self.fixture=NativeFixture();self.addCleanup(self.fixture.close)
    def provision(self,cert_provider=provider):
        return provision_new_pairing(self.fixture.app,HOST,port=PORT,certificate_provider=cert_provider,
                                    owner_confirmed=True,owner_mode="chatik",new_pairing=True)
    def tls_verify(self,gate,context,record,*,wrong=False):
        a,b=socket.socketpair();results=[]
        def server():
            sock=a
            try:
                a.settimeout(4);sock=context.wrap_socket(a,server_side=True)
                results.append(gate.verify_configured_tls(sock,context,owner_confirmed=True,owner_mode="chatik"))
            except (OSError,ValueError,EOFError,TimeoutError):results.append(None)
            finally:sock.close()
        thread=threading.Thread(target=server,daemon=True);thread.start()
        ctl=None
        try:
            ca=self.fixture.app/NS/"server-cert.pem"
            client=ssl.create_default_context(cafile=str(ca));client.minimum_version=ssl.TLSVersion.TLSv1_2
            b.settimeout(4);ctl=client.wrap_socket(b,server_hostname=record.host)
            self.assertIn(ctl.version(),("TLSv1.2","TLSv1.3"))
            tok="z"*64 if wrong else record.token
            ctl.sendall(b"M5CHATCTRL/1 "+tok.encode("ascii")+b"\n")
            reply=bytearray()
            while len(reply)<3:
                chunk=ctl.recv(3-len(reply))
                if not chunk:break
                reply.extend(chunk)
            self.assertEqual(reply,b"" if wrong else b"OK\n")
        finally:
            (ctl or b).close();thread.join(6)
        self.assertEqual(len(results),1)
        return results[0]
    def test_native_first_pair_and_verified_private_bootstrap(self):
        # Synthetic package path sibling stays independent of Devices root.
        package=self.fixture.root/NS/"packages"/"chatik-bridge"/"synthetic"
        package.mkdir(parents=True);sentinel=package/"manifest.synthetic"
        sentinel.write_bytes(b"synthetic-package")
        view=self.provision()
        self.assertEqual(view["state"],"pending")
        self.assertEqual(view["protocol"],"chatik-v10/1")
        self.assertEqual(view["control_port"],PORT+1)
        self.assertNotIn("token",view);self.assertNotIn("key_password",view)
        with NativePairingStore(self.fixture.app,owner_confirmed=True) as st:
            record=st.load();pem=st.ca_pem()
            self.assertEqual(cert_fingerprint(pem),view["fingerprint"])
            self.assertEqual(verify_ca_profile(pem,record.host,record.created),record.fingerprint)
            raw=(self.fixture.app/NS/RECORD_FILE).read_bytes()
            self.assertNotIn(record.token.encode(),raw);self.assertNotIn(record.key_password.encode(),raw)
            self.assertNotIn(record.token,repr(record));self.assertNotIn(record.key_password,repr(record))
            self.assertFalse(st.commit_transition(record,replace(record,state="paired")))
            gate=PairingGate(record,pem,authorize=lambda:True)
            self.assertIsNone(gate.prepare("fixture","synthetic-pass",owner_confirmed=True,owner_mode="dot",physical_window=True,usb_status=b"PAIRING\n",voice_idle=True))
            # Exact physical USB command syntax built with synthetic Wi-Fi only.
            # No COM, no write, no actual hardware acknowledgment is claimed.
            offer=gate.prepare("synthetic-wifi","synthetic-wifi-password",owner_confirmed=True,owner_mode="chatik",physical_window=True,usb_status=b"CHATIK_PAIRING\n",voice_idle=True)
            self.assertIsNotNone(offer);self.assertTrue(offer.line.startswith(b"CONFIG_CHATIK "))
            config=json.loads(offer.line[len(b"CONFIG_CHATIK "):])
            self.assertEqual(set(config),{"ssid","password","host","port","token","ca_pem","time"})
            self.assertFalse("PRIVATE KEY" in config["ca_pem"])
            self.assertEqual(config["token"],record.token)
            self.assertNotIn(record.key_password.encode(),offer.line)
            configured=gate.acknowledge(offer,b"OK CONFIG_CHATIK\n",same_usb_session=True)
            self.assertTrue(st.commit_transition(record,configured))
            self.assertNotIn(b"synthetic-wifi", (self.fixture.app/NS/RECORD_FILE).read_bytes())
            with self.assertRaises(PermissionError):configured.private_bootstrap(owner_confirmed=True,owner_mode="chatik",consumer_ready=True)
        with NativePairingStore(self.fixture.app,owner_confirmed=True) as st:
            configured=st.load();self.assertEqual(configured.state,"configured")
            tls=st.tls();gate=PairingGate(configured,st.ca_pem(),authorize=lambda:True)
            self.assertIsNone(self.tls_verify(gate,tls,configured,wrong=True))
            self.assertEqual(st.load().state,"configured")
            verified=self.tls_verify(gate,tls,configured)
            self.assertEqual(verified.state,"paired")
            self.assertTrue(st.commit_transition(configured,verified))
        with NativePairingStore(self.fixture.app,owner_confirmed=True) as st:
            paired=st.load();self.assertEqual(paired.state,"paired")
            raw=paired.private_bootstrap(owner_confirmed=True,owner_mode="chatik",consumer_ready=True)
            pair,password=bootstrap(io.BytesIO((json.dumps(raw)+"\n").encode()))
            self.assertEqual(pair.token,paired.token);self.assertEqual(password,paired.key_password)
            self.assertTrue((self.fixture.app/NS/"inbox-v1"/paired.binding/"writer.lock").is_file())
            self.assertNotIn("ssid",paired.private())
        self.assertEqual(sentinel.read_bytes(),b"synthetic-package")
        old=(self.fixture.app/NS/RECORD_FILE).read_bytes()
        with self.assertRaises(PairingStorageError):self.provision()
        self.assertEqual((self.fixture.app/NS/RECORD_FILE).read_bytes(),old)
    def test_native_wrong_san_fails_before_active_namespace(self):
        with self.assertRaises(ValueError):self.provision(lambda stage,host,password:provider(stage,host,password,wrong=True))
        self.assertFalse((self.fixture.app/NS).exists())
        self.assertEqual(list(self.fixture.app.glob(".chatik-pair-*")),[])
    def test_denied_owner_never_invokes_certificate_provider(self):
        def denied(*args):self.fail("provider must not run")
        for mode,confirm in (("dot",True),("chatik",False)):
            with self.assertRaises(PermissionError):
                provision_new_pairing(self.fixture.app,HOST,certificate_provider=denied,owner_confirmed=confirm,owner_mode=mode,new_pairing=True)
        self.assertFalse((self.fixture.app/NS).exists())


def main(argv=None):
    parser=argparse.ArgumentParser()
    parser.add_argument("--isolated-fixture",required=True,action="store_true")
    parser.parse_args(argv)
    if os.name!="nt":return 1
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(PairingNativeTests)
    return 0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1

if __name__=="__main__":raise SystemExit(main())
