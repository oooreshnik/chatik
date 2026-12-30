'use strict'
const assert=require('node:assert/strict')
const {serializeWorkspace}=require('../main/live-work')
const db={chats:[{id:'a',messages:[{text:'user content'}],liveWork:[{event:{preview:{token:'old'}}}]}],other:{value:'preserve'},liveThumbnailStore:[{token:'old',dataUrl:'x'.repeat(500)},{token:'new',dataUrl:'y'.repeat(70)}]}
const original=structuredClone(db),cap=Buffer.byteLength(JSON.stringify({...db,liveThumbnailStore:[db.liveThumbnailStore[1]]}))
const text=serializeWorkspace(db,cap);assert(Buffer.byteLength(text)<=cap);assert.deepEqual(db.liveThumbnailStore,[original.liveThumbnailStore[1]])
assert.deepEqual(db.chats,original.chats);assert.deepEqual(db.other,original.other)
const smaller=serializeWorkspace(db,1);assert.equal(db.liveThumbnailStore.length,0);assert(Buffer.byteLength(smaller)>1);assert.deepEqual(JSON.parse(smaller).chats,original.chats)
console.log('PASS oldest optional thumbnails evicted first, chat/event metadata and existing hard cap preserved')
