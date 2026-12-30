'use strict'
// Generate each icon size from the same vector used in the sidebar.
const fs=require('node:fs'),path=require('node:path')
const ico=path.join(__dirname,'build','nestdesk.ico')
function render(){
 const {Resvg}=require('@resvg/resvg-js')
 const bird=fs.readFileSync(path.join(__dirname,'renderer','bird.svg'),'utf8')
 const sizes=[16,20,24,32,40,48,64,128,256]
 const header=Buffer.alloc(6+16*sizes.length)
 header.writeUInt16LE(1,2)
 header.writeUInt16LE(sizes.length,4)
 let offset=header.length
 const images=sizes.map((size,i)=>{
  const png=new Resvg(bird,{fitTo:{mode:'width',value:size}}).render().asPng()
  const at=6+16*i
  header[at]=header[at+1]=size%256
  header.writeUInt16LE(1,at+4)
  header.writeUInt16LE(32,at+6)
  header.writeUInt32LE(png.length,at+8)
  header.writeUInt32LE(offset,at+12)
  offset+=png.length
  return png
 })
 fs.mkdirSync(path.dirname(ico),{recursive:true})
 fs.writeFileSync(ico,Buffer.concat([header,...images]))
 // NSIS Modern UI uses a bottom-up 24-bit bitmap, 164 x 314.
 const logo=bird.slice(bird.indexOf('<path'),bird.indexOf('</svg>'))
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="164" height="314"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#02131F"/><stop offset="1" stop-color="#09514F"/></linearGradient></defs><rect width="164" height="314" fill="url(#sky)"/><g fill="none" stroke="#298B81"><ellipse cx="80" cy="127" rx="98" ry="33" transform="rotate(-27 80 127)"/><ellipse cx="80" cy="127" rx="105" ry="57" transform="rotate(-27 80 127)"/></g><g fill="#4FFAD6"><circle cx="32" cy="31" r="2"/><circle cx="127" cy="60" r="3"/><circle cx="44" cy="184" r="2"/><circle cx="112" cy="274" r="2"/></g><circle cx="28" cy="127" r="4" fill="#ff8458"/><g transform="translate(30 69) scale(.41)">'+logo+'</g><text x="82" y="214" font-family="Segoe UI" text-anchor="middle" fill="#fff" font-weight="700" font-size="26">Чатик</text></svg>'
 const pixels=new Resvg(svg).render().pixels,bmp=Buffer.alloc(54+164*314*3)
 bmp.write('BM');bmp.writeUInt32LE(bmp.length,2)
 for(const [offset,value] of [[10,54],[14,40],[18,164],[22,314],[26,1],[28,24],[34,bmp.length-54]])bmp.writeUInt32LE(value,offset)
 for(let y=0;y<314;y++)for(let x=0;x<164;x++)for(let c=0;c<3;c++)bmp[54+((313-y)*164+x)*3+c]=pixels[(y*164+x)*4+2-c]
 fs.writeFileSync(path.join(__dirname,'build','side.bmp'),bmp)
}
if(require.main===module)render()
module.exports=async function brand(context){
 if(context.electronPlatformName!=='win32')return
 const R=await import('resedit')
 const name=context.packager.appInfo.productFilename
 const file=path.join(context.appOutDir,name+'.exe')
 const exe=R.NtExecutable.from(fs.readFileSync(file))
 const res=R.NtExecutableResource.from(exe)
 const images=R.Data.IconFile.from(fs.readFileSync(ico)).icons.map(x=>x.data)
 const group=R.Resource.IconGroupEntry.fromEntries(res.entries)[0]
 R.Resource.IconGroupEntry.replaceIconsForResource(res.entries,group.id,group.lang,images)
 const vi=R.Resource.VersionInfo.fromEntries(res.entries)[0]
 const meta=require('./package.json')
 const v=meta.build.buildVersion.split('.').map(Number)
 while(v.length<4)v.push(0)
 if(v.length!==4||v.some(x=>!Number.isInteger(x)||x<0||x>65535))throw Error('Invalid Windows version')
 vi.setFileVersion(...v,1033)
 vi.setProductVersion(...v,1033)
 vi.setStringValues({lang:1033,codepage:1200},{FileDescription:name,ProductName:name,CompanyName:'Чатик',InternalName:name,OriginalFilename:name+'.exe'})
 vi.outputToResourceEntries(res.entries)
 res.outputResource(exe)
 fs.writeFileSync(file,Buffer.from(exe.generate()))
}
