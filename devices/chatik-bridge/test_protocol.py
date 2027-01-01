from __future__ import annotations

import itertools
from pathlib import Path
import unittest
from protocol import (ChatikPairing, DEFAULT_VOICE_PORT, NAMESPACE, new_pairing, config_root,
                      verify_hello, negotiate_channel, accept_tls_channel, usb_auth_command,
                      usb_auth_accepted, QuotaRow, QuotaSnapshot, QuotaTransaction,
                      PCMDecoder, FRAME_BYTES)

NOW = 1798790400
PAIR = ChatikPairing("192.168.10.2", DEFAULT_VOICE_PORT, "a" * 64)
GEN = "0000000000000001"


class FakeChannel:
    """Only deterministic synthetic byte streams; never opens sockets or COM."""
    def __init__(self, incoming=b""):
        self.incoming = incoming
        self.sent = []
        self.timeout = None
    def recv(self,n):
        out,self.incoming = self.incoming[:n],self.incoming[n:]
        return out
    def settimeout(self,n):
        self.timeout=n
    def sendall(self,value):
        self.sent.append(value)


def ack(line,status=0):
    ident = int(line.split()[1],16)
    return b"\xff\xff"+ident.to_bytes(4,"big")+bytes([status])


class CandidateTests(unittest.TestCase):
    def test_distinct_pairing_namespace_port_and_guard(self):
        self.assertIn("Chatik",NAMESPACE)
        self.assertEqual(config_root(Path.cwd()).name,NAMESPACE)
        self.assertEqual(PAIR.control_port,18656)
        self.assertNotIn(PAIR.token,repr(PAIR))
        with self.assertRaises(PermissionError):new_pairing(host=PAIR.host)
        fresh=new_pairing(host=PAIR.host,owner_confirmed=True)
        self.assertNotEqual(fresh.token,PAIR.token)
        for host,port,token in [("0.0.0.0",18655,"a"*64),("127.0.0.1",18655,"a"*64),("8.8.8.8",18655,"a"*64),("192.168.1.1",17655,"a"*64),("192.168.1.1",17654,"a"*64),("192.168.1.1",65535,"a"*64),("192.168.1.1",18655,"x"*64)]:
            with self.assertRaises(ValueError):ChatikPairing(host,port,token)
        with self.assertRaises(ValueError):ChatikPairing(PAIR.host,PAIR.voice_port,PAIR.token,mode="dot")

    def test_domain_separation_exact_auth_never_downgrade(self):
        token=PAIR.token.encode()
        good=b"M5CHATMIC/1 "+token+b"\n"
        self.assertTrue(verify_hello(good,"voice",PAIR))
        for bad in [b"M5MIC/1 "+token+b"\n",b"M5CTRL/1 "+token+b"\n",b"M5CHATCTRL/1 "+token+b"\n",b"M5CHATMIC/2 "+token+b"\n",b"M5CHATMIC/1 "+b"b"*64+b"\n",good[:-1],good+b"x",good.replace(b"CHAT",b"chat")]:
            self.assertFalse(verify_hello(bad,"voice",PAIR))
        self.assertFalse(verify_hello(good,[] ,PAIR))
        chan=FakeChannel(good+b"\x00\x00")
        self.assertTrue(negotiate_channel(chan,"voice",PAIR,owner_mode="chatik",owner_enabled=True,ready=True))
        self.assertEqual(chan.sent,[b"OK\n"])
        self.assertEqual(chan.incoming,b"\x00\x00") # no audio consumed by handshake
        for kwargs in [{"owner_mode":"dot","owner_enabled":True,"ready":True},{"owner_mode":"chatik","owner_enabled":False,"ready":True},{"owner_mode":"chatik","owner_enabled":True,"ready":False}]:
            x=FakeChannel(good)
            self.assertFalse(negotiate_channel(x,"voice",PAIR,**kwargs))
            self.assertEqual(x.sent,[])
        x=FakeChannel(b"M5CHATCTRL/1 "+token+b"\n")
        self.assertTrue(negotiate_channel(x,"control",PAIR,owner_mode="chatik",owner_enabled=True,ready=True))
        x=FakeChannel(good)
        self.assertFalse(accept_tls_channel(x,"voice",PAIR,owner_mode="chatik",owner_enabled=True,ready=True))
        self.assertEqual(x.sent,[]) # live API refuses non-TLS stream

    def test_usb_mode_and_pairing_token_only_after_selected_ready(self):
        self.assertEqual(usb_auth_command(b"CHATIK_READY\n",PAIR,owner_mode="chatik",owner_enabled=True),b"USBCHATMIC/1 "+PAIR.token.encode()+b"\n")
        for status in (b"READY\n",b"PAIRING\n",b"CHATIK_PAIRING\n",b"ERR INIT\n"):
            self.assertIsNone(usb_auth_command(status,PAIR,owner_mode="chatik",owner_enabled=True))
        self.assertIsNone(usb_auth_command(b"CHATIK_READY\n",PAIR,owner_mode="dot",owner_enabled=True))
        self.assertTrue(usb_auth_accepted(b"OK USBCHATMIC/1\n"))
        self.assertFalse(usb_auth_accepted(b"OK USBMIC/1\n"))

    def snapshot(self,*rows):
        return QuotaSnapshot.from_rows(rows,confirmed_at=NOW,generation=GEN)

    def test_quota_five_rows_atomic_ack_sequential_ptt_and_exact_wire(self):
        rows=[QuotaRow(i,NOW,"F",50+i,NOW+3600,100,NOW+60000) for i in range(5)]
        tx=QuotaTransaction(self.snapshot(*rows),next_id=itertools.count(1).__next__)
        self.assertIsNone(tx.offer(authenticated_chatik=True,voice_active=True,now=NOW))
        self.assertIsNone(tx.offer(authenticated_chatik=False,voice_active=False,now=NOW))
        expected=[b"CQBEGIN 00000001 0000000000000001 5\n"]+[f"CQUOTA {i+2:08x} {GEN} {i} {NOW:010d} P{i+1} F {50+i} {NOW+3600} 100 {NOW+60000}\n".encode() for i in range(5)]+[b"CQCOMMIT 00000007 0000000000000001\n"]
        for i,wire in enumerate(expected):
            self.assertEqual(tx.offer(authenticated_chatik=True,voice_active=False,now=NOW),wire)
            self.assertIsNone(tx.offer(authenticated_chatik=True,voice_active=False,now=NOW))
            self.assertEqual(tx.acknowledge(b"\xff\xff\x00\x00\xff\xff\x00"),"ignored")
            self.assertEqual(tx.acknowledge(ack(wire)),"committed" if i==len(expected)-1 else "accepted")
            self.assertEqual(tx.acknowledge(ack(wire)),"ignored")
        self.assertEqual(tx.state,"committed")
        self.assertIsNone(tx.offer(authenticated_chatik=True,voice_active=False,now=NOW))

    def test_quota_clear_busy_retry_timeout_conflict(self):
        tx=QuotaTransaction(self.snapshot(),next_id=itertools.count(1).__next__)
        first=tx.offer(authenticated_chatik=True,voice_active=False,now=NOW)
        self.assertIn(b"CQBEGIN ",first);self.assertTrue(first.endswith(b" 0\n"))
        self.assertEqual(tx.acknowledge(ack(first,1)),"busy")
        self.assertEqual(tx.offer(authenticated_chatik=True,voice_active=False,now=NOW),first)
        self.assertEqual(tx.timeout(),"unconfirmed")
        self.assertEqual(tx.offer(authenticated_chatik=True,voice_active=False,now=NOW),first)
        self.assertEqual(tx.acknowledge(ack(first)),"accepted")
        commit=tx.offer(authenticated_chatik=True,voice_active=False,now=NOW)
        self.assertTrue(commit.startswith(b"CQCOMMIT "))
        self.assertEqual(tx.acknowledge(ack(commit,4)),"conflict")
        self.assertEqual(tx.state,"failed");self.assertIsNone(tx.offer(authenticated_chatik=True,voice_active=False,now=NOW))

    def test_quota_unknown_and_stale_reset_not_fabricated(self):
        tx=QuotaTransaction(self.snapshot(QuotaRow(0,0,"U"),QuotaRow(1,NOW-600,"S",0,NOW-10)),next_id=itertools.count(1).__next__)
        wire=tx.offer(authenticated_chatik=True,voice_active=False,now=NOW);tx.acknowledge(ack(wire))
        wire=tx.offer(authenticated_chatik=True,voice_active=False,now=NOW);self.assertTrue(wire.endswith(b"0 0000000000 P1 U - - - -\n"));tx.acknowledge(ack(wire))
        wire=tx.offer(authenticated_chatik=True,voice_active=False,now=NOW);self.assertTrue(wire.endswith(f"1 {NOW-600} P2 S 0 {NOW-10} - -\n".encode()))
        # No clock-driven restore. Status and zero remain exactly the observation.
        for bad in [QuotaRow(0,NOW-91,"F",10),QuotaRow(0,NOW+1,"F",10),QuotaRow(0,NOW,"F"),QuotaRow(0,NOW,"F",101),QuotaRow(0,NOW,"F",True),QuotaRow(0,0,"U",0),QuotaRow(0,NOW,"U"),QuotaRow(1,NOW,"F",10)]:
            with self.assertRaises(ValueError):self.snapshot(bad)
        with self.assertRaises(ValueError):self.snapshot(*(QuotaRow(i,NOW,"F",10) for i in range(6)))
        with self.assertRaises(ValueError):QuotaSnapshot.from_rows(iter([QuotaRow(0,NOW,"F",10)]),confirmed_at=NOW,generation=GEN)
        stale=QuotaTransaction(self.snapshot(QuotaRow(0,NOW,"F",10)),next_id=itertools.count(1).__next__)
        self.assertIsNone(stale.offer(authenticated_chatik=True,voice_active=False,now=NOW+31));self.assertEqual(stale.state,"failed")
        fresh=QuotaTransaction(self.snapshot(QuotaRow(0,NOW-90,"F",10)),next_id=itertools.count(1).__next__)
        self.assertIsNone(fresh.offer(authenticated_chatik=True,voice_active=False,now=NOW+1))
        with self.assertRaises(ValueError):QuotaTransaction(self.snapshot(),next_id=lambda:1)

    def test_pcm_framing_segmentation_coalescence_release_and_close(self):
        pcm=bytes([0,1])*320
        self.assertEqual(len(pcm),FRAME_BYTES)
        wire=b"\x02\x80"+pcm+b"\x02\x80"+pcm+b"\0\0"
        d=PCMDecoder(max_frames=2);events=[]
        for i in range(0,len(wire),37):events.extend(d.feed(wire[i:i+37]))
        self.assertEqual([e.kind for e in events],["frame","frame","end"])
        self.assertEqual(events[0].frame,pcm);self.assertNotIn(str(pcm),repr(events[0]))
        self.assertTrue(d.finish())
        d=PCMDecoder(max_frames=2)
        self.assertEqual(len(d.feed(wire)),3)
        self.assertEqual(d.feed(b"\0\0"),()) # no phantom utterance
        self.assertTrue(d.finish())

    def test_pcm_reject_bad_length_partial_overflow_without_completion(self):
        for bad in [b"\x02\x81",b"\x00\x01",b"\x02\x80"+b"x"*639]:
            d=PCMDecoder()
            if len(bad)==2:
                with self.assertRaises(ValueError):d.feed(bad)
            else:
                self.assertEqual(d.feed(bad),())
            self.assertFalse(d.finish())
        d=PCMDecoder(max_frames=1);frame=b"\x02\x80"+b"x"*640
        d.feed(frame)
        with self.assertRaises(ValueError):d.feed(frame)
        self.assertFalse(d.finish())
        with self.assertRaises(ValueError):d.feed(frame)
        d=PCMDecoder()
        with self.assertRaises(ValueError):d.feed(b"x"*8193)


if __name__=="__main__":
    unittest.main()
