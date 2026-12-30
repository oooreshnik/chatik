'use strict';
// Exact user-authorized gallery, actual preview shell, same sanitizer/guard/CSP pipeline.
// No writes to gallery source, no external resources, no application/account data.
const {app,BrowserWindow,session}=require('electron'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(fs.realpathSync.native(app.getPath('temp')),'chatik21-gallery-preview-'));
app.setPath('userData',home);app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');
const galleryPath=process.env.CHATIK_GALLERY_FIXTURE||'';
if(!galleryPath)throw Error('Set CHATIK_GALLERY_FIXTURE to an authorized local gallery HTML fixture.');
let gallery=fs.readFileSync(galleryPath,'utf8');const patchDomLoaded=process.env.GALLERY_FIX_DOMLOADED==='1',ordinary=process.env.GALLERY_ORDINARY==='1';if(patchDomLoaded){const sync='for(const a of list)if(a.anim){',old='a.anim=make(a.el.querySelector(\'.host\'),a)\n    a.anim.goToAndStop(a.poster,true)',next='const animation=a.anim=make(a.el.querySelector(\'.host\'),a)\n    const ready=()=>{if(a.anim!==animation||a.posterReady)return;animation.removeEventListener(\'DOMLoaded\',ready);a.posterReady=true;animation.goToAndStop(a.poster,true);sync()}\n    animation.addEventListener(\'DOMLoaded\',ready)\n    if(animation.isLoaded)setTimeout(ready,0)';if(!gallery.includes(sync)||!gallery.includes(old))throw Error('Gallery source anchor changed');gallery=gallery.replace(sync,'for(const a of list)if(a.anim&&a.posterReady){').replace(old,next)}const read=f=>fs.readFileSync(path.join(root,'renderer',f),'utf8').replace(/^\uFEFF/,'');
const delayed=process.env.PREVIEW_DELAY_READY==='1';let shell=fs.readFileSync(path.join(root,'renderer','preview-shell.html'),'utf8');if(delayed)shell=shell.replace("window.parent.postMessage({kind:'chatik-preview-ready'},'*');","requestAnimationFrame(()=>requestAnimationFrame(()=>window.parent.postMessage({kind:'chatik-preview-ready'},'*')));");fs.writeFileSync(path.join(home,'preview-shell.html'),shell);
const parent=path.join(home,'parent.html'),ordinaryFile=path.join(home,'gallery-ordinary.html');if(ordinary)fs.writeFileSync(ordinaryFile,gallery);
fs.writeFileSync(parent,'<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="frame-src \'self\' about:; default-src \'self\'; font-src \'self\' data:; img-src \'self\' data:; style-src \'self\' \'unsafe-inline\'; script-src \'self\'"><iframe sandbox="allow-scripts" referrerpolicy="no-referrer" id="preview" style="width:100%;height:98vh;border:0"></iframe>');
const purify=fs.readFileSync(path.join(root,'node_modules','dompurify','dist','purify.min.js'),'utf8');
const links=read('preview-links.mjs').replaceAll('export function ','function ');
const script=purify+'\n'+links+'\n'+
function fixture(raw){
 const purifier=DOMPurify,formProperties=document.createElement('form'),idPrefix='chatik-test-preview-';
 purifier.addHook('uponSanitizeAttribute',(_,attr)=>{if(attr.attrName!=='id')return;const id=attr.attrValue;if(/^[a-zA-Z_][\w-]{0,127}$/.test(id)&&(id in document||id in formProperties))attr.attrValue=idPrefix+id});
 const template=document.createElement('template');template.innerHTML=raw;
 const discovered=[...template.content.querySelectorAll('script')].filter(s=>!s.type||['text/javascript','application/javascript','module'].includes(s.type.toLowerCase()));
 const clean=purifier.sanitize(raw,{WHOLE_DOCUMENT:true,ADD_TAGS:['link','use'],FORBID_TAGS:['base','iframe','object','form','meta','video','audio','embed']});
 const doc=new DOMParser().parseFromString(clean,'text/html');doc.querySelectorAll('link,script,source').forEach(x=>x.remove());preservePreviewLinks(doc);
 const guard=doc.createElement('script');guard.textContent=navigationGuard(idPrefix);doc.body.append(guard);
 const monitor=doc.createElement('script');monitor.textContent="(()=>{let count=0;const report=(kind,level,message)=>{if(count++<50)parent.postMessage({kind,level,message:String(message).slice(0,200)},'*')};for(const level of ['log','info','warn','error']){const old=console[level].bind(console);console[level]=(...args)=>{old(...args);report('chatik-preview-console',level,args.map(x=>['string','number','boolean','undefined','bigint'].includes(typeof x)||x===null?String(x):'[object]').join(' '))}}addEventListener('error',e=>report('chatik-preview-error','error',e.message||'Ошибка скрипта'));addEventListener('unhandledrejection',e=>report('chatik-preview-error','error',e.reason?.message||'Ошибка Promise'))})()";doc.body.append(monitor);
 let bytes=0,count=0;
 for(const source of discovered){let code=source.textContent;if(source.getAttribute('src')||count>=16||(bytes+=new TextEncoder().encode(code).byteLength)>1500000)continue;const script=doc.createElement('script');if(source.type.toLowerCase()==='module')script.type='module';script.textContent=code.replace(/<\/script/gi,'<\\/script');doc.body.append(script);count++;}
 const payload=doc.documentElement.outerHTML,frame=document.querySelector('#preview'),logs=[];
 const expected=[...template.content.querySelectorAll('[id]')].map(n=>n.id),safeIds=[...doc.querySelectorAll('[id]')].map(n=>n.id.startsWith(idPrefix)?n.id.slice(idPrefix.length):n.id);
 const diagnostics={scriptCount:count,scriptBytes:bytes,missingIds:expected.filter(x=>!safeIds.includes(x)),logs,ready:false};
 window.fixture=diagnostics;window.addEventListener('message',ev=>{if(ev.source!==frame.contentWindow||!ev.data)return;if(ev.data.kind==='chatik-preview-ready'){diagnostics.ready=true;frame.contentWindow.postMessage({kind:'chatik-preview-document',html:payload},'*')}else if(ev.data.kind==='chatik-preview-console'||ev.data.kind==='chatik-preview-error')logs.push(ev.data)});
 frame.src='preview-shell.html';
}.toString().replace(/^function fixture/,'function fixture')+'\nfixture('+JSON.stringify(gallery)+');void 0';
let win,done=false;function end(code,result){if(done)return;done=true;fs.writeFileSync(path.join(home,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));console.log(home);win?.destroy();app.exit(code)}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_d,cb)=>cb({cancel:true}));
 win=new BrowserWindow({show:false,width:1040,height:800,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});win.webContents.setBackgroundThrottling(false);win.webContents.on('console-message',(_e,_l,m)=>console.log('CONSOLE',m.slice(0,250)));await win.loadFile(ordinary?ordinaryFile:parent);if(!ordinary)await win.webContents.executeJavaScript(script);
 if(ordinary){
  let ready=false;for(let i=0;i<100;i++){if(await win.webContents.executeJavaScript('document.querySelectorAll("#grid svg path").length>0&&typeof lottie==="object"')){ready=true;break}await wait(100)}
  if(!ready)return end(1,{passed:false,ordinary,patchDomLoaded,error:'ordinary gallery SVG missing'});
  await wait(1000)
  const before=await win.webContents.executeJavaScript('lottie.getRegisteredAnimations().map(a=>a.currentFrame)');
  const first=await win.webContents.executeJavaScript('document.querySelector("#grid svg").outerHTML');await wait(600);const second=await win.webContents.executeJavaScript('document.querySelector("#grid svg").outerHTML');
  const after=await win.webContents.executeJavaScript('lottie.getRegisteredAnimations().map(a=>a.currentFrame)');
  try{const im=await win.webContents.capturePage();if(!im.isEmpty())fs.writeFileSync(path.join(home,'ordinary-gallery.png'),im.toPNG())}catch{}
  const changed=first!==second||JSON.stringify(before)!==JSON.stringify(after)
  return end(changed?0:1,{passed:changed,ordinary,patchDomLoaded,before,after,svgChanges:first!==second});
 }
 let frame,result;
 for(let i=0;i<100;i++){frame=win.webContents.mainFrame.frames.find(f=>f.url.includes('preview-shell'));if(frame){try{result=await frame.executeJavaScript('({ready:document.readyState,lottie:typeof window.lottie,svg:document.querySelectorAll("#grid svg").length,cards:document.querySelectorAll("#grid article").length,modal:!!document.getElementById("modal"),decompression:typeof DecompressionStream,bodyText:document.body?.textContent?.slice(0,100)})');if(result.svg>0)break}catch{}}await wait(100)}
 const diag=await win.webContents.executeJavaScript('fixture');
 if(!frame||!result)return end(1,{passed:false,diag,error:'No actual preview frame'});
 let varying=false,deep=null,modalDiagnostic=null;
 if(result.svg>0){
  await wait(1000)
  deep=await frame.executeJavaScript('({visibility:document.visibilityState,hidden:document.hidden,reduced:matchMedia("(prefers-reduced-motion: reduce)").matches,svgLen:document.querySelector("#grid svg").outerHTML.length,svgPaths:document.querySelectorAll("#grid svg path").length,bbox:(()=>{let b=document.querySelector("#grid svg").getBBox();return [b.x,b.y,b.width,b.height]})(),animations:typeof lottie.getRegisteredAnimations==="function"?lottie.getRegisteredAnimations().map(a=>({loaded:a.isLoaded,paused:a.isPaused,frame:a.currentFrame,total:a.totalFrames,elements:a.renderer?.elements?.length,assets:a.assets?.length})):null})');
  const first=await frame.executeJavaScript('document.querySelector("#grid svg").outerHTML');await wait(600);const second=await frame.executeJavaScript('document.querySelector("#grid svg").outerHTML');varying=first!==second;
  deep.framesAfterWait=await frame.executeJavaScript('lottie.getRegisteredAnimations().map(a=>a.currentFrame)');
  try{const im=await win.webContents.capturePage();if(!im.isEmpty())fs.writeFileSync(path.join(home,'gallery-grid.png'),im.toPNG())}catch{}
  await frame.executeJavaScript('document.querySelector("#toggle").click();document.querySelector("#toggle").click();void 0');await wait(800)
  deep.framesAfterToggle=await frame.executeJavaScript('lottie.getRegisteredAnimations().map(a=>a.currentFrame)');
  deep.toggleChanges=JSON.stringify(deep.framesAfterToggle)!==JSON.stringify(deep.framesAfterWait);
  await frame.executeJavaScript('document.querySelector("#grid article .tile").click();void 0');await wait(900)
  modalDiagnostic=await frame.executeJavaScript('({open:document.querySelector("#modal")?.open,svgLen:document.querySelector("#big svg")?.outerHTML.length,paths:document.querySelectorAll("#big svg path").length,frame:document.querySelector("#frame")?.textContent,animation:typeof lottie.getRegisteredAnimations==="function"?lottie.getRegisteredAnimations().map(a=>({loaded:a.isLoaded,paused:a.isPaused,frame:a.currentFrame,total:a.totalFrames,elements:a.renderer?.elements?.length})):null})');
  const modalFirst=await frame.executeJavaScript('document.querySelector("#big svg")?.outerHTML||""');await frame.executeJavaScript('document.querySelector("#seek").value="100";document.querySelector("#seek").dispatchEvent(new Event("input",{bubbles:true}));void 0');await wait(180);const modalSecond=await frame.executeJavaScript('document.querySelector("#big svg")?.outerHTML||""');modalDiagnostic.seekChanges=modalFirst!==modalSecond;modalDiagnostic.seekFrame=await frame.executeJavaScript('document.querySelector("#frame").textContent')
 }
 const ok=result.svg>0&&result.cards===30&&(varying||modalDiagnostic?.seekChanges===true);
 try{const img=await win.webContents.capturePage();if(!img.isEmpty())fs.writeFileSync(path.join(home,'gallery.png'),img.toPNG())}catch{}
 end((patchDomLoaded?varying:ok)?0:1,{passed:patchDomLoaded?varying:ok,delayed,patchDomLoaded,ordinary,diag,result,varying,deep,modalDiagnostic});
}).catch(e=>end(1,{passed:false,error:e.stack}));setTimeout(()=>end(2,{passed:false,error:'timeout'}),25000).unref();

