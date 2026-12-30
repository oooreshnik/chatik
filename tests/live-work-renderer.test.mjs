import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {normalizeLiveWork,mergeLiveWork,validateLiveRaster} from '../renderer/live-work.mjs'
const require=createRequire(import.meta.url),{normalize}=require('../main/live-work.js'),now=Date.now(),root='C:/Synthetic'
const wrap=(event,turnId='turn-1')=>({chatId:'chat-1',turnId,root,event})
const raw={type:'command',phase:'started',itemId:'provider-path-not-public',at:now,command:'PRIVATE TOKEN',args:'secret',output:'sensitive',label:'C:/private',durationMs:500,outputBytes:120}
const first=normalizeLiveWork(wrap(normalize(raw,now)))
assert(first.event.durationMs===500&&first.event.outputBytes===120)
assert(!JSON.stringify(first).includes('PRIVATE')&&!JSON.stringify(first).includes('secret')&&!JSON.stringify(first).includes('provider-path-not-public')&&!JSON.stringify(first).includes('C:/private'))
assert.equal(normalizeLiveWork(wrap({type:'reasoning',phase:'updated',itemId:'raw',at:now,text:'private'})),null)
assert.equal(normalizeLiveWork(wrap({type:'command',phase:'invented',itemId:'raw',at:now})),null)
const end=wrap(normalize({...raw,phase:'completed',durationMs:780,exitCode:0,at:now+1},now+1))
let rows=mergeLiveWork([],first);rows=mergeLiveWork(rows,end);assert.equal(rows.length,1);assert.equal(rows[0].event.phase,'completed');assert.equal(rows[0].event.durationMs,780)
assert.equal(mergeLiveWork(rows,first),rows)
assert.equal(mergeLiveWork(rows,end),rows)
rows=mergeLiveWork(rows,{...end,turnId:'turn-2'});assert.equal(rows.length,2)
const p={token:'f'.repeat(64),mime:'image/png',width:1,height:1}
const image=normalizeLiveWork(wrap({type:'image-view',phase:'completed',itemId:'image1',at:now,preview:p,path:'C:/private.png'}))
assert.deepEqual(image.event.preview,p);assert(!JSON.stringify(image).includes('private.png'))
assert.equal(normalizeLiveWork(wrap({type:'image-view',phase:'completed',itemId:'img',at:now,preview:{...p,mime:'image/svg+xml'}})).event.preview,undefined)
const dataUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPtgAAAAASUVORK5CYII='
assert.equal(validateLiveRaster({...p,dataUrl},p),dataUrl)
for(const v of [{...p,dataUrl:'https://example.test/x.png'},{...p,dataUrl:'data:image/svg+xml;base64,AAAA'},{...p,width:2,dataUrl},{...p,dataUrl:'data:image/png;base64,AAAA<script>'},{...p,dataUrl:'data:image/png;base64,'+'A'.repeat(350001)}])assert.equal(validateLiveRaster(v,p),null)
for(let i=0;i<130;i++)rows=mergeLiveWork(rows,wrap({type:'file',phase:'completed',itemId:'file-'+i,at:now+i+2,fileCount:1}))
assert.equal(rows.length,100)
console.log('PASS Live Work renderer: provider-normalized counts, no raw fields, unknown rejected, lifecycle dedup, turn isolation, strict raster and cap')
