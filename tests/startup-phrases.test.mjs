import test from 'node:test'
import assert from 'node:assert/strict'
import {phrases,phraseDeck} from '../chatik-assets/startup-phrases.mjs'

test('48 unique lines, including across relaunches and shuffle boundaries',()=>{
 let data=null
 const storage={getItem:()=>data,setItem:(_,value)=>{data=value}}
 const lines=Array.from({length:96},()=>phraseDeck(storage,()=>.42)())
 assert.equal(phrases.length,48)
 for(const offset of [0,48]){
  const batch=lines.slice(offset,offset+48)
  assert.equal(new Set(batch).size,48)
  assert.ok(batch.every(line=>phrases.includes(line)))
 }
 assert.notEqual(lines[47],lines[48])
})
test('unavailable storage and malformed state never block the launch',()=>{
 const fail=()=>{throw Error('disabled')}
 for(const storage of [undefined,{getItem:fail,setItem:fail},{getItem:()=>'{bad'},{getItem:()=>'{"last":0,"remaining":[-1,50]}'}, {getItem:()=>'{"last":1,"remaining":[2,2]}'}]){
  const next=phraseDeck(storage)
  assert.deepEqual(new Set(phrases.map(()=>next())),new Set(phrases))
 }
})
