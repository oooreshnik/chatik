"""Explicit native isolated integrated DEV runtime QA. Local temp ACL fixture,
pinned installed OpenSSL, synthetic USB and real local TLS socketpairs only.
No physical COM, device, configured listeners or production user files.
"""
from __future__ import annotations
import argparse,io,json,os,socket,ssl,threading,unittest
from bridge_dev_runtime import Runtime,VerifyRoles
from dev_crypto_provider import catalog_id
from native_inbox_store_qa import NativeFixture
from pairing_native import NativePairingStore
from protected_inbox_store import open_windows_inbox_store
from test_service import Sink
SCOPE="d"*64
HOST="192.168.10.2"
def request(op,**extra):return {"version":2,"op":op,"mode":"chatik","owner_confirmed":True,"release_version":"synthetic-dev","release_sha256":"a"*64,"scope_binding":SCOPE,**extra}
def stream(*items):return io.BytesIO(b"".join((json.dumps(x)+"\n").encode() for x in items))
def cmd(kind,**extra):return {"kind":kind,"owner_confirmed":True,"scope_binding":SCOPE,**extra}
class SyntheticListener:
    def __init__(self,role,record,cert):
        self.role=role;self.host,self.peer=socket.socketpair();self.accepted=False;self.ok=False
        self.thread=threading.Thread(target=self._client,args=(record,cert),daemon=True);self.thread.start()
    def _client(self,record,cert):
        s=self.peer
        try:
            ctx=ssl.create_default_context(cafile=str(cert));ctx.minimum_version=ssl.TLSVersion.TLSv1_2
            s.settimeout(4);s=ctx.wrap_socket(s,server_hostname=record.host)
            prefix=b"M5CHATCTRL/1 " if self.role=="control" else b"M5CHATMIC/1 "
            s.sendall(prefix+record.token.encode()+b"\n")
            reply=bytearray()
            while len(reply)<3:
                chunk=s.recv(3-len(reply))
                if not chunk:break
                reply.extend(chunk)
            self.ok=reply==b"OK\n"
        except OSError:pass
        finally:s.close()
    def accept(self):
        if self.accepted:raise socket.timeout()
        self.accepted=True;return self.host,("192.168.10.3",12345) # synthetic peer only
    def shutdown(self,*_):pass
    def close(self):
        if not self.accepted:self.host.close()
        self.thread.join(5)
class NativeRuntime(unittest.TestCase):
    def test_pinned_provider_direct_synthetic_usb_both_tls_roles_and_persistence(self):
        with NativeFixture() as fixture:
            output=Sink()
            p=Runtime(request("provision",host=HOST,voice_port=18655,provider_catalog=catalog_id()),output,stream())
            self.assertTrue(p.execute())
            self.assertEqual(output.events[-1][1]["state"],"pending")
            calls=[]
            class FakeUsb:
                def __enter__(self):return self
                def __exit__(self,*_):pass
                def probe(self):return b"CHATIK_PAIRING\n"
                def write_config(self,line):
                    calls.append("one-synthetic-USB")
                    assert all(x<128 for x in line)
                    assert json.loads(line[len(b"CONFIG_CHATIK "):])["ssid"]=="сеть"
                    return b"OK CONFIG_CHATIK\n"
            listeners=[]
            def verify(record,context,**kw):
                def listen(pair,role):
                    s=SyntheticListener(role,record,fixture.app/"ChatikDeviceBridge-V10"/"server-cert.pem")
                    listeners.append(s);return s
                return VerifyRoles(record,context,listen=listen,**kw)
            def resolver(port):
                self.assertEqual(port,"COM5");return {"port":port,"instance_id":"USB\\VID_1A86&PID_55D4\\synthetic"}
            out=Sink()
            usb=cmd("usb-configure",selection={"port":"COM5"},physical_window=True,ssid="сеть",password="synthetic-wifi-pass")
            r=Runtime(request("pairing"),out,stream(usb,cmd("verify")),usb_resolve=resolver,usb_open=lambda *a,**k:FakeUsb(),verifier=verify)
            self.assertTrue(r.execute())
            self.assertEqual(calls,["one-synthetic-USB"])
            self.assertEqual({s.role for s in listeners},{"voice","control"});self.assertTrue(all(s.ok for s in listeners))
            self.assertEqual([x[1]["state"] for x in out.events if x[0]=="pairing-status"],["pending","configured","paired"])
            with NativePairingStore(fixture.app,owner_confirmed=True) as st:
                record=st.load();self.assertEqual(record.state,"paired")
                with open_windows_inbox_store(fixture.app,record.binding,owner_confirmed=True) as inbox:self.assertEqual(inbox.load()["rows"],[])
            safe=Sink();self.assertTrue(Runtime(request("status"),safe,stream()).execute())
            self.assertEqual(safe.events[-1][1]["state"],"paired")
            self.assertNotIn("synthetic-wifi-pass",str(out.events))
def main():
    parser=argparse.ArgumentParser();parser.add_argument("--isolated-fixture",required=True,action="store_true");parser.parse_args()
    if os.name!="nt":return 1
    return 0 if unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(NativeRuntime)).wasSuccessful() else 1
if __name__=="__main__":raise SystemExit(main())
