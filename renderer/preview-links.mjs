// Preserve the DOM contract used by local scripts. URL navigation remains denied by
// the iframe sandbox/CSP and the trusted main process. Do not fetch a link here.
export function preserveHref(value,tag){
 if(typeof value!=='string'||value.length>16384)return false
 const href=value.trim(),name=String(tag||'').toLowerCase(),anchor=name==='a'||name==='area'
 if(/[\u0000-\u001f\u007f]/.test(href))return false
 // Same-document references are needed by anchors and SVG use/gradients/patterns.
 if(href.startsWith('#'))return true
 if(!anchor){
  // The only resource href eligible inside the existing data-only CSP is a local data image.
  return name==='image'&&/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(href)
 }
 // Ordinary link attributes keep their original literal values, including relative
 // and HTTP(S) links: scripts may query them. Their default navigation is blocked.
 if(!href)return true
 if(/^https?:\/\/[^\s]+$/i.test(href)||/^\/\/[^\s]+$/.test(href))return true
 if(/[\\:]/.test(href))return false  // no file:, javascript:, mailto:, data:, custom protocols or Windows paths
 return true
}
export function preservePreviewLinks(doc){
 for(const node of doc.querySelectorAll('*')){
  for(const name of ['href','xlink:href']){
   if(node.hasAttribute(name)&&!preserveHref(node.getAttribute(name),node.localName))node.removeAttribute(name)
  }
  // Resource side effects are not part of the link DOM contract.
  if(node.hasAttribute('ping'))node.removeAttribute('ping')
  if(node.localName==='use'){
   const href=node.getAttribute('href')??node.getAttribute('xlink:href')??''
   // DOMPurify disallows use by default. Allow only true SVG use of already-sanitized
   // same-document definitions; never let it refer to a different file or URL.
   if(node.namespaceURI!=='http://www.w3.org/2000/svg'||!href.trim().startsWith('#'))node.remove()
  }
 }
}
// A selected fragment is quoted as evidence, never sent automatically.
export function previewQuoteDraft(draft,entry,selection,maxLength=100000){
 if(typeof draft!=='string'||typeof entry!=='string'||typeof selection!=='string'||selection.length>4000||!selection.trim()||!Number.isSafeInteger(maxLength)||maxLength<1)return null
 if(!entry||entry.length>2048||entry.startsWith('/')||/[:\\\x00-\x1f\x7f]/.test(entry)||entry.split('/').some(x=>!x||x==='.'||x==='..'))return null
 const path=entry.split('/').map(encodeURIComponent).join('/'),label=entry.replace(/[\[\]`]/g,''),text=selection.trim().replace(/\r\n?/g,'\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,' ')
 const value=draft+(draft?'\n\n':'')+'Источник выделения: ['+label+'](./'+path+')\n> '+text.replace(/\n/g,'\n> ')+'\n\nВопрос: '
 return value.length<=maxLength?value:null
}
export function navigationGuard(idPrefix=''){
 return `(()=>{
  const prefix=${JSON.stringify(idPrefix)};
  if(prefix)for(const node of document.querySelectorAll('[id]')){
   const id=node.getAttribute('id');
   if(id.startsWith(prefix))node.setAttribute('id',id.slice(prefix.length));
  }
  // Only cancel default navigation, not propagation: onclick/listeners still run.
  // Local fragment anchors may scroll within this document; all other navigation
  // is blocked again by Electron's indispensable main-process boundary.
  const link=e=>e.composedPath().find(n=>n&&n.nodeType===1&&(n.localName==='a'||n.localName==='area')&&(n.hasAttribute('href')||n.hasAttribute('xlink:href')));
  const href=a=>String(a.getAttribute('href')??a.getAttribute('xlink:href')??'').trim();
  const plain=(e,a)=>{const target=String(a.getAttribute('target')||'').toLowerCase();
   return e.type==='click'&&href(a).startsWith('#')&&(!target||target==='_self')&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey&&(e.button===0||e.button===undefined);
  };
  const guard=e=>{const a=link(e);if(a&&!plain(e,a))e.preventDefault()};
  const scroll=e=>{
   const a=link(e);if(!a||!plain(e,a)||e.defaultPrevented)return;
   // Bubble phase follows element/document handlers. Native fragment navigation in
   // opaque Chromium sandbox tries to reload file://preview-shell; prevent it and
   // scroll only within this document, without changing history or issuing IPC.
   e.preventDefault();
   let id=href(a).slice(1);try{id=decodeURIComponent(id)}catch{}
   if(!id){window.scrollTo(0,0);return}
   const node=document.getElementById(id)||document.getElementsByName(id)[0];
   if(node&&typeof node.scrollIntoView==='function')node.scrollIntoView({block:'start'});
  };
  window.addEventListener('click',guard,true);
  window.addEventListener('click',scroll,false);
  window.addEventListener('auxclick',guard,true);
  window.addEventListener('dragstart',guard,true);
  window.addEventListener('submit',e=>e.preventDefault(),true);
 })()`
}
