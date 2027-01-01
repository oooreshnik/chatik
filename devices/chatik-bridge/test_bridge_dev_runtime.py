from dataclasses import replace
import io,json,unittest
from pathlib import Path
from unittest.mock import patch
from bridge_dev_runtime import Runtime,RunController,DevSink,parse_bootstrap,verify_installed_release
from dev_crypto_provider import catalog_id,PinnedDevOpenSSL
from test_pairing_contract import record,PEM,NOW
from test_service import Sink
from test_inbox import FakeProtected
from inbox import empty
SCOPE="d"*64
ROOT=Path.cwd()/"not-a-real-dev-root"
def req(op,**extra):return {"version":2,"op":op,"mode":"chatik","owner_confirmed":True,"release_version":"synthetic-dev","release_sha256":"a"*64,"scope_binding":SCOPE,**extra}
def stream(*rows):return io.BytesIO(b"".join((json.dumps(x)+"\n").encode() for x in rows))
def cmd(kind,**extra):return {"kind":kind,"scope_binding":SCOPE,"owner_confirmed":True,**extra}
class Store:
    def __init__(self,state="pending"):self.r=record(state);self.commits=[]
    def __enter__(self):return self
    def __exit__(self,*_):pass
    def load(self):return self.r
    def ca_pem(self):return PEM
    def tls(self):return object()
    def commit_transition(self,old,new):
        if self.r!=old:return False
        self.commits.append((old.state,new.state));self.r=new;return True
class Inbox(FakeProtected):
    def __init__(self,binding):self.binding=binding;self.data=empty(binding);self.ok=True
    def __enter__(self):return self
    def __exit__(self,*_):pass
    def close(self):pass
class RuntimeTests(unittest.TestCase):
    def test_strict_bootstrap_and_source_refusal(self):
        p=req("provision",host="192.168.10.2",voice_port=18655,provider_catalog=catalog_id())
        self.assertEqual(parse_bootstrap(p),p)
        for change in ({"mode":"dot"},{"owner_confirmed":False},{"release_version":".."},{"host":"127.0.0.1"},{"voice_port":17655},{"provider_catalog":"f"*64},{"extra":1}):
            self.assertIsNone(parse_bootstrap({**p,**change}))
        self.assertFalse(verify_installed_release(p))
        self.assertIsNone(parse_bootstrap(req("run",consumer_ready=False)))
        with patch("dev_crypto_provider.inspect_local_imports",return_value={}):
            with self.assertRaises(OSError):PinnedDevOpenSSL(catalog_id())
    def test_provision_public_only(self):
        sink=Sink()
        def provision(root,host,**kw):
            self.assertEqual(root,ROOT);self.assertEqual(host,"192.168.10.2")
            self.assertTrue(kw["still_authorized"]());return record().public()
        r=Runtime(req("provision",host="192.168.10.2",voice_port=18655,provider_catalog=catalog_id()),sink,stream(),
            root_factory=lambda:ROOT,root_prepare=lambda root:root,provider_factory=lambda pin:object(),provision=provision)
        self.assertTrue(r.execute());self.assertEqual(sink.events,[("pairing-status",record().public())])
    def test_selected_usb_and_explicit_verification(self):
        st=Store();sink=Sink();calls=[]
        class USB:
            def __enter__(self):return self
            def __exit__(self,*_):pass
            def probe(self):calls.append("probe");return b"CHATIK_PAIRING\n"
            def write_config(self,line):
                calls.append("one-write");assert all(x<128 for x in line)
                assert json.loads(line[len(b"CONFIG_CHATIK "):])["ssid"]=="сеть"
                return b"OK CONFIG_CHATIK\n"
        def resolve(port):
            self.assertEqual(port,"COM5");calls.append("resolve")
            return {"port":port,"instance_id":"USB\\VID_1A86&PID_55D4\\synthetic"}
        def open_usb(sel,**kw):
            self.assertEqual(sel["port"],"COM5");self.assertTrue(kw["authorize"]());calls.append("open");return USB()
        class Verify:
            def __init__(self,r,ctx,**kwargs):self.r=r;self.kw=kwargs
            def run(self):
                calls.append("verify-only");self.kw["status"]("control");self.kw["status"]("voice")
                return replace(self.r,state="paired") # injected synthetic proof fixture
        usb=cmd("usb-configure",selection={"port":"COM5"},physical_window=True,ssid="сеть",password="synthetic-wifi-pass")
        r=Runtime(req("pairing"),sink,stream(usb,cmd("verify")),root_factory=lambda:ROOT,pairing_store=lambda *a,**k:st,
            inbox_store=lambda root,binding,**kw:Inbox(binding),usb_open=open_usb,usb_resolve=resolve,verifier=Verify)
        self.assertTrue(r.execute());self.assertEqual(calls,["resolve","open","probe","one-write","verify-only"])
        self.assertEqual(st.commits,[("pending","configured"),("configured","paired")])
        self.assertNotIn("synthetic-wifi-pass",str(sink.events))
    def test_wrong_scope_and_pending_run_refused(self):
        st=Store();wrong={**cmd("usb-configure",selection={"port":"COM5"},physical_window=True,ssid="a",password="synthetic-pass"),"scope_binding":"f"*64}
        r=Runtime(req("pairing"),Sink(),stream(wrong),root_factory=lambda:ROOT,pairing_store=lambda *a,**k:st,
            usb_open=lambda *a,**k:self.fail("No USB"),usb_resolve=lambda x:self.fail("No resolver"))
        self.assertFalse(r.execute());self.assertEqual(st.commits,[])
        launch=Runtime(req("run",consumer_ready=True),Sink(),stream(),root_factory=lambda:ROOT,pairing_store=lambda *a,**k:st,bridge_factory=lambda *a,**k:self.fail("No pending run"))
        self.assertFalse(launch.execute())
    def test_resumed_configured_verify_only_failure(self):
        st=Store("configured");sink=Sink()
        class Verify:
            def __init__(self,*a,**k):pass
            def run(self):return None
        r=Runtime(req("pairing"),sink,stream(cmd("verify")),root_factory=lambda:ROOT,pairing_store=lambda *a,**k:st,
            verifier=Verify,inbox_store=lambda *a,**k:self.fail("No unverified Inbox init"),usb_resolve=lambda x:self.fail("No reconfigure"))
        self.assertFalse(r.execute());self.assertEqual(st.commits,[]);self.assertEqual(sink.events[-1],("runtime-error",{"code":"verification-timeout"}))
    def test_notice_consent_current_roster_and_disconnect(self):
        sink=Sink();c=RunController(sink)
        class Bridge:
            notice=None;refresh=0
            def enqueue_notice(self,notice,**kw):self.notice=notice;return object()
            def _finish_task(self,result):pass
            def refresh_notice_authorization(self):self.refresh+=1;return True
        b=Bridge();c.channel("control","connected")
        q={"kind":"quota","roster_revision":1,"confirmed_at":NOW,"rows":[{"slot":0,"observed_at":NOW,"status":"F","five_remaining":25,"five_reset":NOW+1,"week_remaining":None,"week_reset":None}]}
        c.consume(q,b,now=NOW);snap=c.quota();self.assertIs(c.quota(),snap);self.assertEqual(c.quota_revision(snap),1)
        n={"kind":"notice","event_id":"m5-quota:"+"a"*64,"notice_type":"quota-restored","slot":0,"at":NOW,"expires":NOW+60,"roster_revision":1}
        c.consume(n,b,now=NOW);self.assertEqual(sink.events[-1][1]["result"],"denied")
        c.quota_result(snap,"committed");c.consume(n,b,now=NOW);self.assertIsNone(b.notice)
        c.consume({"kind":"notice-consent","tasks":False,"quota":True},b)
        c.consume(n,b,now=NOW);self.assertTrue(c.authorized_notice(b.notice))
        c.channel("control","disconnected",bridge=b);self.assertFalse(c.authorized_notice(b.notice));self.assertIsNone(c.quota())
        c.channel("control","connected",bridge=b);c.consume(n,b,now=NOW);self.assertEqual(sink.events[-1][1]["result"],"denied")
        c.consume({"kind":"notice-consent","tasks":False,"quota":False},b);self.assertFalse(c.notice_quota);self.assertGreaterEqual(b.refresh,3)
    def test_run_ordered_start_and_scope_revoked_shutdown(self):
        st=Store("paired");sink=Sink();called=[]
        class Bridge:
            def __init__(self,*a,**kw):self.kw=kw
            def start(self,**kw):
                called.append("start");assert kw["before_workers"]()
                self.kw["channel_status"]("control","connected")
            def submit_task(self,command,report):report("accepted");return "pending"
            def stop(self,**kw):called.append("stop");assert kw["owner_revoked"] is True
        task={"kind":"task","attempt_id":1,"event_id":"m5-task:"+"a"*64,"text":"P1 #AAAAAAAA TESTING","state":"R"}
        r=Runtime(req("run",consumer_ready=True),sink,stream(task,{"kind":"stop"}),root_factory=lambda:ROOT,pairing_store=lambda *a,**k:st,
                  inbox_store=lambda root,binding,**kw:Inbox(binding),bridge_factory=Bridge)
        self.assertTrue(r.execute());self.assertEqual(called,["start","stop"])
        self.assertEqual(sink.events[0],("listening",{}));self.assertEqual(sink.events[1],("channel",{"role":"control","state":"connected"}))
        self.assertEqual(sink.events[-1],("task-result",{"attempt_id":1,"result":"accepted"}));self.assertFalse(r.allowed())
    def test_sink_public_status_allowlist(self):
        out=io.BytesIO();sink=DevSink(out)
        self.assertTrue(sink.status("pairing-status",**record().public()))
        self.assertTrue(sink.status("pairing-role",role="voice",state="verified"))
        self.assertTrue(sink.status("notice-result",event_id="m5-task:"+"a"*64,result="read"))
        self.assertFalse(sink.status("pairing-status",**{**record().public(),"token":"secret"}))
        sink.close();self.assertNotIn(b"secret",out.getvalue())
if __name__=="__main__":unittest.main()
