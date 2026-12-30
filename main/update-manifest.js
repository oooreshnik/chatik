'use strict'
// Verification foundation for a separate launcher. No network, execution or
// automatic installation; trusted public key and allowed origin come from an
// operator-controlled distribution, never from untrusted manifest fields.
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path')
const VERSION=1,MAX=1024*1024*1024
function parseVersion(v){if(typeof v!=='string'||!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v))return null;return v.split('.').map(Number)}
function compare(a,b){for(let i=0;i<3;i++){if(a[i]!==b[i])return Math.sign(a[i]-b[i])}return 0}
function payload(m){
 return JSON.stringify({schemaVersion:VERSION,channel:m.channel,version:m.version,url:m.url,bytes:m.bytes,sha256:m.sha256,createdAt:m.createdAt})
}
function verifyUpdateManifest(m,{publicKey,allowedOrigin,currentVersion,channel='stable',now=Date.now()}={}){
 if(!m||typeof m!=='object'||m.schemaVersion!==VERSION||m.channel!==channel||!publicKey)throw Error('Непроверенный манифест обновления.')
 const ver=parseVersion(m.version),cur=parseVersion(currentVersion)
 if(!ver||!cur||compare(ver,cur)<=0)throw Error('Версия обновления не новее установленной.')
 if(!Number.isSafeInteger(m.bytes)||m.bytes<1024||m.bytes>MAX||typeof m.sha256!=='string'||!/^[A-Fa-f0-9]{64}$/.test(m.sha256)||!Number.isSafeInteger(m.createdAt)||m.createdAt>now+5*60*1000||m.createdAt<now-365*24*3600*1000)throw Error('Некорректные данные манифеста.')
 const u=new URL(m.url),origin=new URL(allowedOrigin)
 if(u.protocol!=='https:'||origin.protocol!=='https:'||u.origin!==origin.origin||u.username||u.password||u.search||u.hash||!u.pathname.startsWith('/releases/')||!u.pathname.endsWith('/Chatik-Setup-'+m.version+'.exe'))throw Error('Недопустимый адрес дистрибутива.')
 if(typeof m.signature!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(m.signature)||m.signature.length>100)throw Error('Некорректная подпись.')
 const key=crypto.createPublicKey(publicKey);if(key.asymmetricKeyType!=='ed25519'||!crypto.verify(null,Buffer.from(payload(m)),key,Buffer.from(m.signature,'base64')))throw Error('Подпись обновления не подтверждена.')
 return Object.freeze({version:m.version,url:m.url,bytes:m.bytes,sha256:m.sha256.toUpperCase(),verified:true})
}
async function verifyInstallerFile(root,file,manifest){
 if(!manifest?.verified||!path.isAbsolute(root)||!path.isAbsolute(file))throw Error('Область установки не подтверждена.')
 const base=fs.realpathSync.native(root),resolved=fs.realpathSync.native(file),relative=path.relative(base,resolved)
 if(!relative||relative.startsWith('..')||path.isAbsolute(relative)||resolved!==path.resolve(file))throw Error('Файл вне доверенной области.')
 const st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size!==manifest.bytes)throw Error('Размер или тип файла не подтверждён.')
 const h=crypto.createHash('sha256');let n=0
 const stream=fs.createReadStream(file)
 for await(const b of stream){n+=b.length;if(n>manifest.bytes)throw Error('Размер файла изменился.');h.update(b)}
 const after=fs.lstatSync(file);if(after.ino!==st.ino||after.dev!==st.dev||after.size!==st.size||after.mtimeMs!==st.mtimeMs||n!==manifest.bytes||h.digest('hex').toUpperCase()!==manifest.sha256)throw Error('Контрольная сумма файла не совпадает.')
 return {ok:true,version:manifest.version,bytes:n}
}
module.exports={VERSION,payload,verifyUpdateManifest,verifyInstallerFile}
