'use strict'
// Provider-only, bounded WebSocket transport through the existing authenticated CONNECT route.
const http=require('node:http'),https=require('node:https'),tls=require('node:tls'),crypto=require('node:crypto')
const {EventEmitter}=require('node:events')
const HOST='generativelanguage.googleapis.com', MAX=4*1024*1024
function frame(op,data){
 data=Buffer.from(data);const n=data.length,ext=n<126?0:n<=65535?2:8
 const b=Buffer.alloc(6+ext+n);b[0]=0x80|op;b[1]=0x80|(ext===0?n:ext===2?126:127)
 if(ext===2)b.writeUInt16BE(n,2);if(ext===8)b.writeBigUInt64BE(BigInt(n),2)
 const mask=crypto.randomBytes(4);mask.copy(b,2+ext)
 for(let i=0;i<n;i++)b[6+ext+i]=data[i]^mask[i%4]
 return b
}
class Decoder{
 constructor(onFrame){this.onFrame=onFrame;this.buf=Buffer.alloc(0);this.parts=[];this.size=0;this.op=0}
 push(data){
  if(this.buf.length+data.length>MAX+14)throw Error('oversize')
  this.buf=Buffer.concat([this.buf,data])
  while(this.buf.length>=2){
   const f=this.buf,a=f[0],b=f[1],op=a&15,fin=!!(a&128)
   if((a&112)||(b&128)||![0,1,2,8,9,10].includes(op))throw Error('invalid frame')
   let n=b&127,h=2
   if(n===126){if(f.length<4)return;n=f.readUInt16BE(2);h=4;if(n<126)throw Error('length')}
   if(n===127){if(f.length<10)return;const big=f.readBigUInt64BE(2);if(big>BigInt(MAX)||big<65536n)throw Error('length');n=Number(big);h=10}
   if(n>MAX||(op>=8&&(!fin||n>125)))throw Error('invalid length')
   if(f.length<h+n)return
   const payload=f.subarray(h,h+n);this.buf=f.subarray(h+n)
   if(op>=8){this.onFrame(op,payload);continue}
   if(op===0&&!this.op||op!==0&&this.op)throw Error('sequence')
   if(op!==0)this.op=op
   this.size+=payload.length;if(this.size>MAX)throw Error('oversize message')
   this.parts.push(payload)
   if(fin){const completed=this.op,body=Buffer.concat(this.parts,this.size);this.parts=[];this.size=0;this.op=0;this.onFrame(completed,body)}
  }
 }
}
function connect(proxy,key){
 proxy=require('./route').check(proxy)
 const ws=new EventEmitter();let pending,socket,secure,upgrade,settled=false,opened=false
 const cleanup=()=>{clearTimeout(timer);pending?.destroy();upgrade?.destroy();secure?.destroy();socket?.destroy()}
 const finish=(reason)=>{if(settled)return;settled=true;cleanup();queueMicrotask(()=>ws.emit('closed',reason))}
 const timer=setTimeout(()=>finish('Не удалось установить защищённое соединение с Google.'),15000);timer.unref?.()
 ws.close=()=>{if(opened&&secure&&!secure.destroyed){try{secure.write(frame(8,Buffer.from([3,232])))}catch{}}finish('Разговор завершён.')}
 ws.send=value=>{
  if(!opened||settled||!secure||secure.destroyed)return false
  const body=Buffer.from(JSON.stringify(value));if(body.length>MAX||secure.writableLength>MAX){finish('Соединение перегружено.');return false}
  secure.write(frame(1,body));return true
 }
 const auth=proxy.login?'Basic '+Buffer.from(proxy.login+':'+(proxy.password||'')).toString('base64'):null
 const h={Host:HOST+':443'};if(auth)h['Proxy-Authorization']=auth
 const transport=proxy.type==='https'?https:http
 const fail=()=>finish('Google Live недоступен через текущий маршрут.')
 pending=transport.request({host:proxy.host,port:Number(proxy.port),method:'CONNECT',path:HOST+':443',headers:h,agent:false})
 pending.on('error',fail).on('response',fail)
 pending.once('connect',(r,s,head)=>{
  if(settled||r.statusCode!==200||head.length){s.destroy();fail();return}
  socket=s;socket.on('error',fail);socket.setTimeout(0)
  secure=tls.connect({socket,servername:HOST,rejectUnauthorized:true})
  secure.on('error',fail)
  secure.once('secureConnect',()=>{
   if(settled)return
   const challenge=crypto.randomBytes(16).toString('base64'),accept=crypto.createHash('sha1').update(challenge+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
   // The URL contains the credential; do not log URL/error contents.
   const requestPath='/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key='+encodeURIComponent(key)
   const agent=new https.Agent({keepAlive:false});agent.createConnection=()=>secure
   upgrade=https.request({hostname:HOST,path:requestPath,method:'GET',agent,headers:{Upgrade:'websocket',Connection:'Upgrade','Sec-WebSocket-Version':'13','Sec-WebSocket-Key':challenge}},res=>{res.resume();finish(res.statusCode===401?'Google не принял ключ. Новый ключ AI Studio может активироваться до минуты; проверьте его и повторите.':res.statusCode===403?'Google запретил доступ к Live API. Проверьте проект, ограничения ключа и разрешения.':res.statusCode===429?'Google сообщил о превышении квоты или числа подключений.':res.statusCode===400?'Google отклонил параметры подключения Live API.':'Google Live не подтвердил соединение (HTTP '+Number(res.statusCode||0)+').')})
   upgrade.on('error',fail)
   upgrade.once('upgrade',(res,s2,head2)=>{
    if(settled||res.statusCode!==101||res.headers['sec-websocket-accept']!==accept||String(res.headers.upgrade).toLowerCase()!=='websocket'||res.headers['sec-websocket-extensions']){s2.destroy();fail();return}
    secure=s2;opened=true;clearTimeout(timer)
    const decoder=new Decoder((op,data)=>{
     if(op===8){finish('Google завершил сеанс.');return}
     if(op===9){secure.write(frame(10,data));return}
     if(op===10)return
     try{ws.emit('message',JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data)))}catch{finish('Некорректный ответ Google Live.')}
    })
    const parse=b=>{try{decoder.push(b)}catch{finish('Некорректный поток Google Live.')}}
    secure.on('data',parse).on('end',()=>finish('Соединение Google завершено.')).on('close',()=>finish('Соединение Google завершено.')).on('error',fail)
    ws.emit('open');if(head2.length)parse(head2)
   });upgrade.end()
  })
 });pending.end()
 return ws
}
module.exports={connect,Decoder,frame}
