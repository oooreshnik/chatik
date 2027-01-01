"""Native isolated TLS + protected Inbox socketpair QA.

Explicit local Git OpenSSL generates a disposable encrypted certificate/key
in the checked native temp fixture. No external traffic or service listener.
Uses real Python TLS over socketpair and synthetic peer only.
"""
from __future__ import annotations
import argparse
import os
from pathlib import Path
import socket
import ssl
import subprocess
import threading
import time
import unittest

from inbox import InboxQueue,Notice
from inbox_service_candidate import ChatikInboxBridge
from native_inbox_store_qa import NativeFixture,BIND,NOW
from private_tls import load_context
from protected_inbox_store import open_windows_inbox_store
from protocol import ChatikPairing,accept_tls_channel
from test_service import Sink

OPENSSL=Path(r"C:\Program Files\Git\usr\bin\openssl.exe")
PASSWORD="synthetic-disposable-tls-fixture-password"
HOSTNAME="chatik-synthetic.local"
PAIR=ChatikPairing("192.168.10.2",18655,"c"*64)


def wait_true(fn,seconds=8):
    limit=time.monotonic()+seconds
    while time.monotonic()<limit:
        if fn():return True
        time.sleep(.025)
    return bool(fn())


def provision_tls(fixture):
    if not OPENSSL.is_file() or OPENSSL.resolve()!=OPENSSL:raise RuntimeError("Approved local OpenSSL unavailable")
    base=fixture.app/"ChatikDeviceBridge-V10"
    cert=base/"server-cert.pem";key=base/"server-key.pem"
    if not base.resolve(strict=True).is_relative_to(fixture.root):raise RuntimeError("Synthetic cert path outside fixture")
    # OpenSSL private password passed via stdin (disposable synthetic value,
    # never provider/user secret); no unencrypted persistent private key.
    result=subprocess.run([str(OPENSSL),"req","-x509","-newkey","rsa:2048","-keyout",str(key),
        "-out",str(cert),"-days","1","-subj",f"/CN={HOSTNAME}",
        "-addext",f"subjectAltName=DNS:{HOSTNAME}","-passout","stdin"],
        input=(PASSWORD+"\n").encode("ascii"),stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20,
        creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    if result.returncode!=0:raise RuntimeError("Synthetic TLS certificate generation failed")
    if not key.read_bytes().startswith(b"-----BEGIN ENCRYPTED PRIVATE KEY-----"):raise RuntimeError("Encrypted synthetic key expected")
    server=load_context(password=PASSWORD,app_private_root=fixture.app)
    client=ssl.create_default_context(cafile=str(cert));client.minimum_version=ssl.TLSVersion.TLSv1_2
    return server,client


class NativeTlsTests(unittest.TestCase):
    def setUp(self):
        self.fixture=NativeFixture();self.addCleanup(self.fixture.close)
        self.fixture.provision(BIND)
        self.server_context,self.client_context=provision_tls(self.fixture)
        self.store=open_windows_inbox_store(self.fixture.app,BIND,owner_confirmed=True,newly_paired=True)
        self.inbox=InboxQueue(self.store,BIND,authorize=lambda n:True,wall=lambda:NOW)
        self.events=[]
        self.bridge=ChatikInboxBridge(PAIR,self.server_context,Sink(),inbox=self.inbox,
            authorized=lambda:True,owner_inbox_authorized=lambda:True,
            notice_status=lambda ident,status:self.events.append((ident,status)),wall=lambda:NOW)
        self.bridge.enable_inbox(owner_confirmed=True,owner_mode="chatik")
        self.addCleanup(lambda:self.bridge.stop(owner_revoked=False))
    def connection(self,hello,*,expect_ok):
        a,b=socket.socketpair();done=threading.Event();status=[]
        client=None
        def server():
            sock=a
            try:
                a.settimeout(4);sock=self.server_context.wrap_socket(a,server_side=True)
                accepted=accept_tls_channel(sock,"control",PAIR,owner_mode="chatik",owner_enabled=True,ready=True,still_allowed=lambda:self.bridge._inbox_allowed())
                status.append(accepted)
                if accepted:self.bridge._control(sock)
            except (OSError,ValueError,EOFError,TimeoutError):pass
            finally:
                done.set()
                try:sock.close()
                except OSError:pass
        thread=threading.Thread(target=server,daemon=True);thread.start()
        try:
            b.settimeout(4);client=self.client_context.wrap_socket(b,server_hostname=HOSTNAME)
            self.assertIn(client.version(),("TLSv1.2","TLSv1.3"))
            client.sendall(hello)
            reply=bytearray()
            while len(reply)<3:
                part=client.recv(3-len(reply))
                if not part:break
                reply.extend(part)
            if expect_ok:self.assertEqual(reply,b"OK\n")
            else:self.assertEqual(reply,b"")
            return client,thread,done,status
        except BaseException:
            try:(client or b).close()
            except OSError:pass
            thread.join(5)
            raise
    def test_native_tls_accepts_only_auth_chatk_token_and_commits_read(self):
        note=Notice("m5-task:"+"a"*64,"task-completed",0,NOW,NOW+3600)
        self.assertEqual(self.bridge.enqueue_notice(note,owner_confirmed=True).result(4),"queued")
        # Actual TLS with pinned synthetic cert but incorrect token, no control:
        bad,thread,done,status=self.connection(b"M5CHATCTRL/1 "+b"d"*64+b"\n",expect_ok=False)
        bad.close();thread.join(5)
        self.assertEqual(status,[False]);self.assertEqual(self.store.load()["rows"][0]["state"],"queued")
        # Actual TLS with correct synthetic role/token. No production host bind.
        good,thread,done,status=self.connection(b"M5CHATCTRL/1 "+PAIR.token.encode("ascii")+b"\n",expect_ok=True)
        verbs=[];buf=bytearray();limit=time.monotonic()+9
        try:
            good.settimeout(.3)
            while time.monotonic()<limit and (note.event_id,"read") not in self.events:
                try:raw=good.recv(512)
                except socket.timeout:continue
                if not raw:break
                buf.extend(raw)
                while b"\n" in buf:
                    i=buf.index(b"\n");line=bytes(buf[:i]);del buf[:i+1]
                    fields=line.split();verb=fields[0];verbs.append(verb)
                    ident=0 if verb==b"PING" else int(fields[1],16)
                    marker=0xfc if verb==b"PING" else 0xff
                    packet=bytes((255,marker))+ident.to_bytes(4,"big")+b"\0"
                    if verb==b"COMPLETE_INBOX":packet+=b"\xff\xfe"+ident.to_bytes(4,"big")+b"\0"
                    good.sendall(packet)
            self.assertEqual(status,[True])
            self.assertIn(b"COMPLETE_INBOX",verbs)
            self.assertIn((note.event_id,"delivered"),self.events)
            self.assertIn((note.event_id,"read"),self.events)
            self.assertEqual(self.store.load()["rows"][0]["state"],"read")
        finally:
            good.close();thread.join(5)
        self.bridge.stop(owner_revoked=False)
        with open_windows_inbox_store(self.fixture.app,BIND,owner_confirmed=True) as reopened:
            self.assertEqual(reopened.load()["rows"][0]["state"],"read")


def main(argv=None):
    parser=argparse.ArgumentParser()
    parser.add_argument("--isolated-fixture",required=True,action="store_true")
    parser.parse_args(argv)
    if os.name!="nt":return 1
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(NativeTlsTests)
    return 0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1

if __name__=="__main__":raise SystemExit(main())
