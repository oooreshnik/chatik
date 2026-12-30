'use strict'
// Linux launcher and pinned provider installers.
exports.installer=String.raw`import os,base64,hashlib,tarfile,ssl,tempfile,urllib.request,shutil
os.makedirs('/opt/nd',exist_ok=True)
os.chdir('/opt/nd')
for filename,url,integrity in [
 ('claude','https://registry.npmjs.org/@anthropic-ai/claude-code-linux-x64-musl/-/claude-code-linux-x64-musl-2.1.358.tgz','4tCEWyxuCRkLzTjMtkGpLcbHZPBKBbZ0Wv/EgXGQEln1CGYOmo1Vv6lJ50dzXUAMryX0qF7YQp/BMDDna7eqxA=='),
 ('codex','https://registry.npmjs.org/@openai/codex/-/codex-0.180.0-linux-x64.tgz','J4NDVus5omTCK+onN+a8KFUcXmP2ddc3FB/FPikrGQfIU5eJyMZ/5gu5bvp49+9pbbvx2YwO6VDMqmT+arcyQg==')]:
 if os.path.isfile(filename) and os.path.exists(filename+'.'+integrity[:10]):continue
 with tempfile.TemporaryFile() as f:
  with urllib.request.urlopen(url,timeout=60) as response:
   shutil.copyfileobj(response,f)
  f.seek(0)
  if hashlib.file_digest(f,'sha512').digest()!=base64.b64decode(integrity):raise ValueError('checksum')
  f.seek(0)
  with tarfile.open(fileobj=f,mode='r:gz') as archive:
   entries=[e for e in archive if e.isfile() and e.name.endswith('/'+filename)]
   if len(entries)!=1:raise ValueError('layout')
   with open(filename+'.new','wb') as out:shutil.copyfileobj(archive.extractfile(entries[0]),out)
  os.chmod(filename+'.new',0o755)
  os.replace(filename+'.new',filename)
  open(filename+'.'+integrity[:10],'w').close()`
exports.worker=String.raw`import os,sys,resource,subprocess,json,re,base64,socket,ssl,select,threading,urllib.parse,tempfile,ctypes,signal
def relay(a,b):
 try:
  with a,b:
   while True:
    active,_,_=select.select([a,b],[],[],150)
    if not active:return
    for src in active:
     data=src.recv(65536)
     if not data:return
     (b if src==a else a).sendall(data)
 except OSError:pass

def serve(sock,fn):
 slots=threading.BoundedSemaphore(16)
 def worker(conn):
  try:
   with conn:
    conn.settimeout(25)
    fn(conn)
  except Exception:pass
  finally:slots.release()
 while True:
  slots.acquire()
  conn,_=sock.accept()
  threading.Thread(target=worker,args=(conn,),daemon=True).start()

def header(conn):
 data=b''
 while not data.endswith(b'\r\n\r\n'):
  block=conn.recv(1)
  if not block or len(data)>8192:raise ValueError()
  data+=block
 return data.split(b'\r\n',1)[0].decode('ascii')

def gateway(sock,upstream,provider):
 url=urllib.parse.urlsplit(upstream)
 if url.scheme not in ('http','https') or not url.hostname or not url.port:raise ValueError()
 domains={'claude':{'api.anthropic.com','claude.ai','platform.claude.com','console.anthropic.com','claude.com'},
 'codex':{'api.openai.com','auth.openai.com','chatgpt.com','auth0.openai.com'}}[provider]
 def connect(c):
  m=re.fullmatch(r'CONNECT ([A-Za-z0-9.-]+):443 HTTP/1\.[01]',header(c))
  if not m or m[1].lower() not in domains:
   c.sendall(b'HTTP/1.1 403 Forbidden\r\n\r\n');return
  dest=m[1].lower()+':443'
  auth=''
  if url.username:
   secret=urllib.parse.unquote(url.username)+':'+urllib.parse.unquote(url.password or '')
   auth='Proxy-Authorization: Basic '+base64.b64encode(secret.encode()).decode()+'\r\n'
  with socket.create_connection((url.hostname,url.port),15) as remote:
   with (ssl.create_default_context().wrap_socket(remote,server_hostname=url.hostname) if url.scheme=='https' else remote) as upstream:
    upstream.sendall(('CONNECT '+dest+' HTTP/1.1\r\nHost: '+dest+'\r\n'+auth+'\r\n').encode('ascii'))
    if not re.match(r'^HTTP/1\.[01] 200\b',header(upstream)):
     c.sendall(b'HTTP/1.1 502 Bad Gateway\r\n\r\n');return
    c.sendall(b'HTTP/1.1 200 Connection established\r\n\r\n')
    relay(c,upstream)
 threading.Thread(target=serve,args=(sock,connect),daemon=True).start()

def restrict():
 # Applied after namespace creation, before executing any project program.
 lib=ctypes.CDLL('libseccomp.so.2')
 lib.seccomp_init.restype=ctypes.c_void_p
 ctx=ctypes.c_void_p(lib.seccomp_init(0x7fff0000))
 if not ctx:raise RuntimeError()
 class Comparison(ctypes.Structure):
  _fields_=[('arg',ctypes.c_uint),('op',ctypes.c_uint),('a',ctypes.c_uint64),('b',ctypes.c_uint64)]
 for name in ['io_uring_setup','io_uring_enter','io_uring_register','mount','unshare','setns','bpf','keyctl','request_key','add_key','ptrace','process_vm_writev','process_vm_readv','perf_event_open','socket','socketpair']:
  number=lib.seccomp_syscall_resolve_name(name.encode())
  if number<0:raise RuntimeError()
  checks=[None]
  if name.startswith('socket'):
   checks=[Comparison(0,5,11,0),Comparison(0,4,0,0)]
  for check in checks:
   if lib.seccomp_rule_add_array(ctx,0x50001,number,int(check is not None),ctypes.byref(check) if check is not None else None)!=0:raise RuntimeError()
 if lib.seccomp_load(ctx)!=0:raise RuntimeError()
 lib.seccomp_release(ctx)

def inside():
 restrict()
 def forward(c):
  with socket.socket(socket.AF_UNIX) as s:
   s.connect('/run/nd.sock')
   relay(c,s)
 if os.path.exists('/run/nd.sock'):
  sock=socket.socket()
  sock.bind(('127.0.0.1',0))
  sock.listen(16)
  endpoint='http://127.0.0.1:'+str(sock.getsockname()[1])
  for key in ['HTTPS_PROXY','HTTP_PROXY','https_proxy','http_proxy']:os.environ[key]=endpoint
  os.environ['NO_PROXY']=os.environ['no_proxy']='127.0.0.1,localhost'
  threading.Thread(target=serve,args=(sock,forward),daemon=True).start()
  raise SystemExit(subprocess.call(sys.argv[2:]))
 os.execv(sys.argv[2],sys.argv[2:])

def editor():
 data=json.loads(sys.argv[2])
 if data['action']=='list':
  print(json.dumps(sorted(f for f in os.listdir('.') if not f.startswith('.') and os.path.isfile(f) and not os.path.islink(f))[:150]));return
 f=data['file']
 if not re.fullmatch(r'[\w-][\w .-]{0,99}\.(html|css|js|mjs|jsx|tsx|ts|py|md|txt|json|sh|svg)',f):raise ValueError()
 if data['action']=='write':
  if os.path.lexists(f)!=data['existing']:raise ValueError()
  import tempfile
  if os.path.lexists(f) and (os.path.islink(f) or not os.path.isfile(f)):raise ValueError()
  with tempfile.NamedTemporaryFile(dir='.',delete=False) as t:t.write(data['text'].encode())
  os.replace(t.name,f)
  print('true');return
 if not os.path.isfile(f) or os.path.islink(f) or os.stat(f).st_size>96000:raise ValueError()
 print(json.dumps(open(f,'rb').read().decode()))
 
def start():
 # Read one bounded header without consuming the assistant's stdin.
 data=bytearray()
 while len(data)<800000:
  b=os.read(0,1)
  if not b:raise ValueError()
  if b==b'\n':break
  data.extend(b)
 req=json.loads(data)
 project=req['id']
 if not re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',project):raise ValueError()
 kind=req['kind']
 ai=kind in ('claude','codex')
 store='/var/lib/nestdesk/'+project
 def volume(label):
  p=store+'/'+label
  os.makedirs(p,exist_ok=True)
  os.chown(p,1000,1000)
  return p
 work=volume('work')
 home=volume(kind if ai else 'terminal')
 with tempfile.TemporaryDirectory() as scratch:
  command=['/usr/bin/bwrap','--unshare-all','--unshare-user','--disable-userns','--assert-userns-disabled',
   '--new-session','--die-with-parent','--cap-drop','ALL','--uid','1000','--gid','1000',
   '--clearenv','--setenv','HOME','/home/user','--setenv','PATH','/usr/bin:/bin','--setenv','LANG','C.UTF-8',
   '--setenv','USER','user','--setenv','TMPDIR','/tmp','--setenv','TERM','dumb',
   '--ro-bind','/usr','/usr','--ro-bind','/lib','/lib','--ro-bind','/bin','/bin',
   '--ro-bind','/etc/ssl','/etc/ssl','--ro-bind','/opt/nd/worker.py','/worker.py',
   '--proc','/proc','--dev','/dev','--size','134217728','--tmpfs','/tmp',
   '--bind',home,'/home/user','--chdir','/work']
  os.chmod(scratch,0o711)
  for n,s in [('passwd','user:x:1000:1000:User:/home/user:/bin/sh\n'),('group','user:x:1000:\n'),('hosts','127.0.0.1 localhost\n')]:
   f=scratch+'/'+n
   with open(f,'w') as stream:stream.write(s)
   os.chmod(f,0o644)
   command+=['--ro-bind',f,'/etc/'+n]
  if ai:
   # The CLI receives explicitly selected text only. Never load a project's startup files.
   command+=['--tmpfs','/work','--ro-bind','/opt/nd/'+kind,'/agent','--setenv','DISABLE_AUTOUPDATER','1',
    '--setenv','CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC','1','--setenv','BROWSER','/bin/false']
   if req.get('proxy'):
    endpoint=socket.socket(socket.AF_UNIX)
    sock=scratch+'/gateway'
    endpoint.bind(sock)
    os.chmod(sock,0o666)
    endpoint.listen(16)
    gateway(endpoint,req['proxy'],kind)
    command+=['--ro-bind',sock,'/run/nd.sock']
   tool=['/agent']+req['argv']
  else:
   command+=['--bind',work,'/work']
   if kind=='terminal':tool=['/bin/sh','-c',req['text']]
   elif kind=='editor':tool=['/usr/bin/python3','-I','/worker.py','editor',json.dumps(req['request'],ensure_ascii=False)]
   else:raise ValueError()
  command+=['--','/usr/bin/python3','-I','/worker.py','inside']+tool
  resource.setrlimit(resource.RLIMIT_CORE,(0,0))
  resource.setrlimit(resource.RLIMIT_NOFILE,(512,512))
  resource.setrlimit(resource.RLIMIT_NPROC,(180,180))
  resource.setrlimit(resource.RLIMIT_FSIZE,(67108864,67108864))
  seconds=600 if ai else 65
  resource.setrlimit(resource.RLIMIT_CPU,(seconds,seconds))
  proc=subprocess.Popen(command,env={'PATH':'/usr/bin:/bin'},user=1000,group=1000,extra_groups=[],stdin=None if ai else subprocess.DEVNULL)
  try:rc=proc.wait(timeout=seconds)
  except subprocess.TimeoutExpired:
   proc.kill();proc.wait();rc=124
  raise SystemExit(rc)

if __name__=='__main__':
 if len(sys.argv)==1:start()
 elif sys.argv[1]=='inside':inside()
 elif sys.argv[1]=='editor':editor()
`
