const {app,BrowserWindow}=require('electron'),fs=require('fs')
app.whenReady().then(async()=>{let w=new BrowserWindow({show:false,width:940,height:750,webPreferences:{backgroundThrottling:false}})
try{await w.loadFile(require('path').resolve('../../../outputs/Chatik/Avatar.html'))
const run=s=>w.webContents.executeJavaScript(s)
for(let i=0;i<10;i++){
 await run('document.querySelectorAll("#controls button")['+i+'].click()')
 await new Promise(r=>setTimeout(r,650))
 if(!await run("document.querySelectorAll('#large svg path').length>5 && document.querySelectorAll('#live svg path').length>5"))throw Error('Missing layer '+i)
 if(i>=7)fs.writeFileSync('../../../outputs/Chatik/reaction'+i+'.png',Buffer.from(await run(`(async()=>{const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(document.querySelector('#large svg')));await img.decode();const c=document.createElement('canvas');c.width=c.height=240;c.getContext('2d').drawImage(img,0,0,240,240);return c.toDataURL().split(',')[1]})()`),'base64'))
}
fs.writeFileSync('fixture-avatar.txt','pass')
}catch(e){fs.writeFileSync('fixture-avatar.txt',String(e))}finally{app.quit()}})

