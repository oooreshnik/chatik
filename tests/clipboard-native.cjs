'use strict'
const {app,nativeImage}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const A=require('../main/attachments')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'chatik-native-image-fixture-'))
app.setPath('userData',temp)
app.commandLine.appendSwitch('disable-background-networking')
app.whenReady().then(()=>{
 try{
  const rgba=Buffer.alloc(64*32*4);for(let i=0;i<rgba.length;i+=4){rgba[i]=10;rgba[i+1]=20;rgba[i+2]=230;rgba[i+3]=255}
  const generated=nativeImage.createFromBitmap(rgba,{width:64,height:32})
  assert(!generated.isEmpty())
  const bytes=generated.toPNG(),ab=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)
  // Simulates incorrect MIME declaration and actual IPC ArrayBuffer transport.
  const rel=A.pasteImage(fs.realpathSync.native(temp),ab,'image/jpeg',nativeImage)
  const out=fs.readFileSync(path.join(temp,rel)),decoded=nativeImage.createFromBuffer(out)
  assert.deepEqual(decoded.getSize(),{width:64,height:32});assert(!decoded.isEmpty());assert.equal(A.imageType(out),'png')
  const preview=A.previewImage(path.join(temp,rel),false,nativeImage);assert.deepEqual([preview.width,preview.height],[64,32]);assert.match(preview.data,/^data:image\/png;base64,/)
  const bad=Buffer.from(bytes);bad.writeUInt32BE(9000,16);assert.throws(()=>A.pasteImage(fs.realpathSync.native(temp),bad,'image/png',nativeImage))
  assert.throws(()=>A.pasteImage(fs.realpathSync.native(temp),new Uint8Array(100),'image/png',nativeImage))
  console.log('WINDOWS_NATIVEIMAGE_PASS',JSON.stringify({input:bytes.length,normalized:out.length,dimensions:decoded.getSize()}));app.exit(0)
 }catch(e){console.error(e);app.exit(1)}
})
