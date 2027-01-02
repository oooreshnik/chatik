'use strict'
// node tests/preview-25-media.cjs --generate builds fixtures and tests decoding.
// Set FFMPEG to the local executable if it is not on PATH.
// With no argument, use existing fixtures and check ranges without ffmpeg.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createMediaPreview}=require('../main/media-preview')
const root=path.resolve(__dirname,'..','qa','preview25')
const media=createMediaPreview()
const generate=process.argv.includes('--generate')
function ffmpeg(...args){
 require('node:child_process').execFileSync(process.env.FFMPEG||'ffmpeg',['-v','error','-nostdin','-n',...args],{cwd:root,windowsHide:true,stdio:'inherit'})
}
function fixtures(){
 fs.mkdirSync(root,{recursive:true})
 if(!fs.existsSync(path.join(root,'test.mp4')))ffmpeg('-f','lavfi','-i','testsrc2=s=480x270:r=20:d=5','-f','lavfi','-i','anullsrc=r=44100:cl=stereo','-shortest','-c:v','libx264','-movflags','+faststart','-c:a','aac','test.mp4')
 if(!fs.existsSync(path.join(root,'test.webm')))ffmpeg('-i','test.mp4','-vf','hue=h=90','-c:v','libvpx','-speed','8','-c:a','libopus','test.webm')
}
async function check(ext,page){
 const file='test.'+ext
 const get=init=>media.site.handle(new Request(new URL(file,page.url),init))
 const original=fs.readFileSync(path.join(root,file))
 const head=await get({method:'HEAD'})
 const total=Number(head.headers.get('content-length'))
 assert.equal(head.status,200);assert.equal(total,original.length)
 assert.equal(head.headers.get('content-type'),'video/'+ext)
 const combined=Buffer.alloc(total)
 const starts=[]
 for(let i=0;i<total;i+=10240)starts.push(i)
 for(const start of starts.reverse()){
  const end=Math.min(start+10239,total-1)
  const r=await get({headers:{range:'bytes='+start+'-'+end}})
  assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),'bytes '+start+'-'+end+'/'+total)
  Buffer.from(await r.arrayBuffer()).copy(combined,start)
 }
 assert.deepEqual(original,combined)
 fs.writeFileSync(path.join(root,'ranges.'+ext),combined)
 if(generate)ffmpeg('-xerror','-ss','1.75','-i','ranges.'+ext,'-f','null','-')
 console.log(JSON.stringify({file,bytes:total,matchedRanges:starts.length}))
}
async function run(){
 if(generate)fixtures()
 const html='<video controls src="test.mp4"></video><video controls src="test.webm"></video>'
 const entry='qa-players.html'
 fs.writeFileSync(path.join(root,entry),html)
 const page=media.site.open(root,entry,html,()=>true)
 try{await Promise.all(['mp4','webm'].map(ext=>check(ext,page)))}
 finally{media.revoke()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
