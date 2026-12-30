'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
test('anchor href literal preservation, safe fragments and SVG references; unsafe schemes rejected',async()=>{
 const {preserveHref}=await import('../renderer/preview-links.mjs')
 for(const v of ['#sources','page.html','./second.html','../relative.html','https://example.test/','http://example.test/x','//example.test/x',''])assert(preserveHref(v,'a'),v)
 for(const v of ['javascript:alert(1)',' java\nscript:alert(1)','data:text/html,hi','file:///C:/sensitive','mailto:x@example.test','tel:123','C:\\Users\\x','about:blank','chatik-media://preview/x','blob:https://example.test/x'])assert(!preserveHref(v,'a'),v)
 for(const tag of ['use','linearGradient','radialGradient','pattern']){assert(preserveHref('#local',tag));assert(!preserveHref('https://example.test/x.svg#shape',tag));assert(!preserveHref('file:///x.svg#shape',tag))}
 assert(preserveHref('data:image/png;base64,abc=','image'));assert(!preserveHref('data:image/svg+xml;base64,abc=','image'))
})
test('href filter preserves exact safe attributes and removes only dangerous/resource attributes',async()=>{
 const {preservePreviewLinks}=await import('../renderer/preview-links.mjs')
 const make=(localName,attrs)=>({localName,attrs,namespaceURI:localName==='use'?'http://www.w3.org/2000/svg':'http://www.w3.org/1999/xhtml',hasAttribute:k=>k in attrs,getAttribute:k=>attrs[k],removeAttribute:k=>delete attrs[k],remove(){this.removed=true}})
 const a=make('a',{href:'  #sources  ',ping:'https://example.test/ping'}),rel=make('a',{href:'./local.html'}),svg=make('use',{'xlink:href':'#shape'}),bad=make('a',{href:'javascript:alert(1)'}),resource=make('use',{href:'https://example.test/shape.svg#x'})
 preservePreviewLinks({querySelectorAll:()=>[a,rel,svg,bad,resource]})
 assert.deepEqual(a.attrs,{href:'  #sources  '});assert.deepEqual(rel.attrs,{href:'./local.html'});assert.deepEqual(svg.attrs,{'xlink:href':'#shape'});assert.deepEqual(bad.attrs,{});assert.deepEqual(resource.attrs,{});assert(resource.removed);assert(!svg.removed)
})
