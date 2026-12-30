const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),asar=require('@electron/asar'),assert=require('node:assert/strict')
const meta=require('../package.json'),out=meta.build.directories.output,dir=out+'/win-unpacked/resources/',archive=dir+'app.asar',extract=f=>asar.extractFile(archive,f)
const hash=v=>crypto.createHash('sha256').update(v).digest('hex')
const version=JSON.parse(extract('package.json')).version
assert.equal(version,'1.9.3')
const checked=[]
for(const f of meta.build.files.filter(f=>typeof f==='string'&&!/[*!]/.test(f)&&fs.existsSync(f)&&fs.statSync(f).isFile()&&f!=='package.json')){
 assert.equal(hash(extract(f)),hash(fs.readFileSync(f)),f)
 checked.push(f)
}
for(const f of ['renderer/app.js','renderer/polish-193.css','main/resources.js','renderer/index.html'])assert.ok(checked.includes(f),f)
assert.equal(hash(fs.readFileSync('resource-tree.exe')),hash(fs.readFileSync(dir+'resource-tree.exe')))
const file='Chatik-Setup-'+version+'.exe',exe=fs.readFileSync(out+'/'+file),sha=hash(exe)
assert.equal(exe.slice(0,2).toString(),'MZ');assert.ok(exe.length>70000000)
const dst=path.resolve('..','outputs',file)
fs.mkdirSync(path.dirname(dst),{recursive:true})
if(!fs.existsSync(dst))fs.writeFileSync(dst,exe,{flag:'wx'})
assert.equal(hash(fs.readFileSync(dst)),sha)
fs.writeFileSync(dst+'.sha256',sha+'  '+file+'\n')
const manifest={version,bytes:exe.length,sha,asar:hash(fs.readFileSync(archive)),checked}
fs.writeFileSync('qa/packed-integrity.json',JSON.stringify(manifest,null,2))
console.log(version,exe.length,sha,checked.length)
