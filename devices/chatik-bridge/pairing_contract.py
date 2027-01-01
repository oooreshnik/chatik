"""Next-candidate independent Chatik-only pairing/USB/TLS bootstrap contract.

No COM access, radio, listener, storage or secret generation on import. Do not
reuse Dot config/key/token. Native provisioning belongs to pairing_native.py.
"""
from __future__ import annotations
from dataclasses import dataclass,field,replace
import hashlib
import json
import re
import secrets
import ssl
import time
from protocol import ChatikPairing,DEFAULT_VOICE_PORT,TOKEN,EPOCH_MIN,EPOCH_MAX,accept_tls_channel

VERSION=1
SCHEMA="chatik-v10/1"
BINDING_DOMAIN="ChatikDeviceBridge-V10/pairing-v1"
STATES=("pending","configured","paired")
PEM=re.compile(r"-----BEGIN CERTIFICATE-----\n(?:[A-Za-z0-9+/=]+\n)+-----END CERTIFICATE-----\n\Z")
HEX64=re.compile(r"[0-9a-f]{64}\Z")
LINE_LIMIT=8192


def binding_for(token):
    if type(token) is not str or not TOKEN.fullmatch(token):raise ValueError("Invalid separate device pairing token")
    return hashlib.sha256((BINDING_DOMAIN+":"+token).encode("ascii")).hexdigest()


def pairing_entropy(binding):
    if type(binding) is not str or not HEX64.fullmatch(binding):raise ValueError("Invalid separate binding")
    return hashlib.sha256((BINDING_DOMAIN+":dpapi:"+binding).encode("ascii")).digest()


def cert_fingerprint(pem):
    """Fingerprint exact unique DER cert, no private keys or PEM bundles.
    Native provider/verification additionally checks X509 CA/SAN/validity.
    """
    if type(pem) is not str or not 128<=len(pem.encode("ascii"))<=4095 or not PEM.fullmatch(pem):
        raise ValueError("One separate CA PEM certificate required")
    der=ssl.PEM_cert_to_DER_cert(pem)
    return hashlib.sha256(der).hexdigest()


@dataclass(frozen=True)
class PairingRecord:
    host:str
    port:int
    token:str=field(repr=False)
    key_password:str=field(repr=False)
    binding:str
    fingerprint:str
    created:int
    state:str="pending"
    version:int=VERSION
    def __post_init__(self):
        ChatikPairing(self.host,self.port,self.token)
        if self.binding!=binding_for(self.token) or type(self.fingerprint) is not str or not HEX64.fullmatch(self.fingerprint) or type(self.key_password) is not str or not 16<=len(self.key_password)<=256 or any(ord(x)<32 or ord(x)>126 for x in self.key_password):
            raise ValueError("Invalid Chatik pairing material")
        if type(self.created) is not int or not EPOCH_MIN<=self.created<=EPOCH_MAX or self.state not in STATES or type(self.version) is not int or self.version!=VERSION:
            raise ValueError("Invalid Chatik pairing record")
    @property
    def pairing(self):return ChatikPairing(self.host,self.port,self.token)
    def public(self):
        return {"version":VERSION,"protocol":SCHEMA,"mode":"chatik","host":self.host,"voice_port":self.port,
                "control_port":self.port+1,"fingerprint":self.fingerprint,"state":self.state}
    def private(self):
        """For protected encryption/authorized private parent transport ONLY."""
        return {"host":self.host,"port":self.port,"token":self.token,"key_password":self.key_password,
                "binding":self.binding,"fingerprint":self.fingerprint,"created":self.created,"state":self.state,"version":self.version}
    def matches_cert(self,ca_pem):
        try:return cert_fingerprint(ca_pem)==self.fingerprint
        except (ValueError,TypeError,UnicodeError):return False
    def private_bootstrap(self,*,owner_confirmed=False,owner_mode="",consumer_ready=False):
        """Existing frozen bridge's exact private inherited-pipe bootstrap.
        Pending/configured states do not launch the live voice/control bridge.
        """
        if self.state!="paired" or owner_confirmed is not True or owner_mode!="chatik" or consumer_ready is not True:
            raise PermissionError("Confirmed paired Chatik owner and ready consumer required")
        return {"version":1,"mode":"chatik","owner_confirmed":True,"consumer_ready":True,
                "host":self.host,"voice_port":self.port,"pairing_token":self.token,"key_password":self.key_password}


@dataclass(frozen=True)
class PairingSeed:
    host:str
    port:int
    token:str=field(repr=False)
    key_password:str=field(repr=False)
    created:int
    @property
    def binding(self):return binding_for(self.token)


def new_seed(host,*,port=DEFAULT_VOICE_PORT,owner_confirmed=False,owner_mode="",new_pairing=False,wall=time.time):
    if owner_confirmed is not True or owner_mode!="chatik" or new_pairing is not True:
        raise PermissionError("Explicit fresh independent Chatik pairing required")
    token=secrets.token_hex(32)
    pair=ChatikPairing(host,port,token)
    created=int(wall())
    if not EPOCH_MIN<=created<=EPOCH_MAX:raise ValueError("Sane UTC pairing clock required")
    return PairingSeed(pair.host,pair.voice_port,token,secrets.token_urlsafe(32),created)


def _wifi_field(value,minimum,maximum):
    if type(value) is not str:raise ValueError("Explicit Wi-Fi pairing fields required")
    raw=value.encode("utf-8")
    if not minimum<=len(raw)<=maximum or any(x<32 or x==127 for x in raw):raise ValueError("Invalid Wi-Fi field")
    return raw


def config_line(record,ca_pem,ssid,password,epoch):
    if not isinstance(record,PairingRecord) or record.state!="pending" or not record.matches_cert(ca_pem):raise PermissionError("Pending matching Chatik pairing only")
    _wifi_field(ssid,1,32)
    raw=_wifi_field(password,8,64)
    if len(raw)==64 and not re.fullmatch(rb"[A-Fa-f0-9]{64}",raw):raise ValueError("Invalid Wi-Fi key")
    if type(epoch) is not int or not EPOCH_MIN<=epoch<=EPOCH_MAX:raise ValueError("Invalid pairing clock")
    obj={"ssid":ssid,"password":password,"host":record.host,"port":record.port,"token":record.token,"ca_pem":ca_pem,"time":epoch}
    out=b"CONFIG_CHATIK "+json.dumps(obj,ensure_ascii=False,separators=(",",":")).encode("utf-8")+b"\n"
    if len(out)>LINE_LIMIT or b"\n" in out[:-1]:raise ValueError("Pairing line exceeds firmware limit")
    return out


@dataclass(frozen=True)
class USBAttempt:
    pairing_binding:str=field(repr=False)
    sequence:int
    line:bytes=field(repr=False)


class PairingGate:
    """Trusted dedicated USB session contract, no actual COM writes.

    A real parent verifies selected Chatik STATUS CHATIK_PAIRING, physical
    pairing window, exact owning local device identity, no voice/legacy stream
    and explicit owner approval. It supplies live authorization callback.
    No token/cert/password logging. A status alone never proves binding;
    an exact physical OK only advances pending->configured. Promoting to
    paired additionally requires freshly authenticated selected Chatik TLS
    control evidence from verification-only endpoint; no live voice yet.
    Records persisted by protected native CAS after each transition.
    """
    def __init__(self,record,ca_pem,*,authorize=lambda:False,wall=time.time):
        if not isinstance(record,PairingRecord) or not record.matches_cert(ca_pem) or not callable(authorize):raise ValueError("Protected matching pairing required")
        self.record=record;self.ca=ca_pem;self.authorize=authorize;self.wall=wall
        self.seq=0;self.attempt=None;self.deadline=0
    def _allowed(self):
        try:return self.authorize() is True
        except Exception:return False
    def prepare(self,ssid,password,*,owner_confirmed=False,owner_mode="",physical_window=False,usb_status=b"",voice_idle=False):
        if self.attempt is not None or not self._allowed() or owner_confirmed is not True or owner_mode!="chatik" or physical_window is not True or voice_idle is not True or usb_status!=b"CHATIK_PAIRING\n" or self.record.state!="pending":
            return None
        now=int(self.wall());wire=config_line(self.record,self.ca,ssid,password,now)
        self.seq+=1;self.deadline=now+120
        self.attempt=USBAttempt(self.record.binding,self.seq,wire)
        return self.attempt
    def acknowledge(self,attempt,response,*,same_usb_session=False):
        if self.attempt is not attempt or attempt is None:return None
        if same_usb_session is not True or not self._allowed() or int(self.wall())>self.deadline or response!=b"OK CONFIG_CHATIK\n":
            self.invalidate();return None
        self.attempt=None
        return replace(self.record,state="configured")
    def invalidate(self):
        self.attempt=None;self.deadline=0
    def verify_configured_tls(self,channel,expected_context,*,owner_confirmed=False,owner_mode=""):
        """Verification-only actual Chatik control TLS handshake. Require exact
        trusted native-loaded SSLContext identity and role-separated token.
        Caller already holds independently provisioned pinned certificate for
        this record; no socket/listener opens here. No live audio yet.
        """
        if not self._allowed() or self.record.state!="configured" or owner_confirmed is not True or owner_mode!="chatik" or not isinstance(expected_context,ssl.SSLContext) or not isinstance(channel,ssl.SSLSocket) or channel.context is not expected_context:
            return None
        if not accept_tls_channel(channel,"control",self.record.pairing,owner_mode="chatik",owner_enabled=True,ready=True,still_allowed=self._allowed):
            return None
        return replace(self.record,state="paired")
