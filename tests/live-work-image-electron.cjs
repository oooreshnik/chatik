'use strict'
// Actual Electron raster decode against generated synthetic pixels, never user images.
const {app,nativeImage}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {safeThumbnail,MAX_SOURCE}=require('../main/live-work-image')
const temp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'chatik-live-img-'));app.setPath('userData',path.join(temp,'profile'))
const root=path.join(temp,'work'),outside=path.join(temp,'other');fs.mkdirSync(root);fs.mkdirSync(outside)
const made=[]
function write(dir,name,b){const p=path.join(dir,name);fs.writeFileSync(p,b);made.push(p);return p}
function dir(name){const p=path.join(root,name);fs.mkdirSync(p);made.push(p);return p}
function deny(sourcePath){assert.throws(()=>safeThumbnail({root,sourcePath,nativeImage}),/^Error: Live image preview unavailable$/)}
function run(){
 const w=800,h=500,pixels=Buffer.alloc(w*h*4,190),image=nativeImage.createFromBitmap(pixels,{width:w,height:h}),png=image.toPNG()
 const f=write(root,'scene.png',png);const result=safeThumbnail({root,sourcePath:f,nativeImage});assert.equal(result.mime,'image/png');assert.equal(result.width,480);assert.equal(result.height,300);assert(result.dataUrl.startsWith('data:image/png;base64,')&&!result.dataUrl.includes(root))
 assert.equal(safeThumbnail({root,sourcePath:'scene.png',nativeImage}).width,480)
 const jpeg=write(root,'scene.jpg',image.toJPEG(85));assert.equal(safeThumbnail({root,sourcePath:jpeg,nativeImage}).width,480)
 const ext=write(root,'wrong.jpg',png);deny(ext)
 const bad=write(root,'malformed.png',Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001','hex'));deny(bad)
 const large=write(root,'large.png',Buffer.alloc(MAX_SOURCE+1));deny(large)
 const over=Buffer.from(png);over.writeUInt32BE(5000,16);deny(write(root,'overdim.png',over))
 deny(write(outside,'outside.png',png));deny('../other/outside.png');deny('scene.png:secret');deny('file:///'+f.replace(/\\/g,'/'))
 deny(write(root,'credentials.png',png));deny(write(dir('.hidden'),'hidden.png',png));deny(write(dir('secrets'),'scene.png',png))
 const target=write(outside,'linktarget.png',png),junction=path.join(root,'junction');fs.symlinkSync(outside,junction,process.platform==='win32'?'junction':'dir');made.push(junction);deny(path.join(junction,path.basename(target)))
 const hard=path.join(root,'hard.png');fs.linkSync(target,hard);made.push(hard);deny(hard)
 const animation=Buffer.concat([png.subarray(0,33),Buffer.from('000000086163544c000000020000000000000000','hex'),png.subarray(33)]);deny(write(root,'animated.png',animation))
 console.log('PASS actual Electron local raster thumbnail: PNG/JPEG resize, malformed/oversize, wrong type, external/traversal, dot/secret, junction/hardlink, animation denied')
}
function clean(){for(const p of made.reverse())try{const st=fs.lstatSync(p);if(st.isSymbolicLink()||st.isFile())fs.unlinkSync(p);else fs.rmdirSync(p)}catch{};try{fs.rmdirSync(root);fs.rmdirSync(outside)}catch{}}
app.whenReady().then(()=>{run();clean();app.exit(0)}).catch(e=>{console.error(e.message);clean();app.exit(1)})
