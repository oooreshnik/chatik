import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {workbook,validateSheets} from '../renderer/sheets.mjs'
import store from '../main/office-store.js'

const profileId='primary',projectId='project',chatId='chat',root='fixture'
const db={root,chats:[{id:chatId,projectId,root}]}
const args={profileId,projectId,chatId,root}
const key=store.officeScope(db,profileId,projectId,args)
test('reject stale profile, project, chat and root on both read and save',()=>{
 for(const field of Object.keys(args))assert.throws(()=>store.officeScope(db,profileId,projectId,{...args,[field]:'other'}))
 assert.throws(()=>store.officeScope({...db,room:{enabled:true}},profileId,projectId,args))
})
test('reopen after closing, compare versions, reject bad data and leave corrupt storage untouched',t=>{
 const tmp=fs.realpathSync.native(os.tmpdir()),base=fs.mkdtempSync(path.join(tmp,'chatik-office24-'))
 t.after(()=>{if(fs.realpathSync.native(base)===base&&path.dirname(base)===tmp&&path.basename(base).startsWith('chatik-office24-'))fs.rmSync(base,{recursive:true,force:true})})
 const safe={isEncryptionAvailable:()=>true,encryptString:text=>Buffer.from(text),decryptString:data=>data.toString()}
 const open=(scope=key)=>store.bookStore(base,safe,scope,validateSheets)
 const b=workbook()
 b.edit([{type:'set',sheet:'Лист 1',ref:'A1',value:'Сохранено'}])
 assert.equal(open().read().version,0)
 assert.equal(open().write(0,b.sheets).version,1)
 assert.deepEqual(open().read().sheets,b.sheets)
 assert.throws(()=>open().write(0,[]),/уже изменена/)
 assert.throws(()=>open().write(1,[]))
 assert.equal(open().read().version,1)
 for(let i=0;i<3;i++){
  const ids=JSON.parse(key);ids[i]='another'
  assert.equal(open(JSON.stringify(ids)).read().sheets,null)
 }
 safe.encryptString=()=>{throw Error('test failure')}
 assert.throws(()=>open().write(1,b.sheets))
 assert.deepEqual(open().read().sheets,b.sheets)
 const file=path.join(base,fs.readdirSync(base)[0])
 fs.writeFileSync(file,'corrupt')
 assert.throws(()=>open().write(1,b.sheets))
 assert.equal(fs.readFileSync(file,'utf8'),'corrupt')
 safe.isEncryptionAvailable=()=>false
 assert.throws(()=>open().read(),/хранилище/)
})

test('undo and redo reopen in the same encrypted revision, stale history cannot replace it',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'office25-'))
 t.after(()=>{for(const entry of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,entry));fs.rmdirSync(dir)})
 const safe={isEncryptionAvailable:()=>true,encryptString:text=>Buffer.from(text),decryptString:data=>data.toString()}
 const open=()=>store.bookStore(dir,safe,key,validateSheets)
 const book=workbook()
 for(const value of ['one','two','three'])book.edit([{type:'set',sheet:'Лист 1',ref:'A1',value}])
 book.undo()
 open().write(0,book.sheets,book.history)
 const record=open().read(),restored=workbook(record.sheets,record.history)
 assert.equal(restored.sheets[0].cells.A1.raw,'two')
 restored.redo();assert.equal(restored.sheets[0].cells.A1.raw,'three')
 restored.undo();restored.undo();assert.equal(restored.sheets[0].cells.A1.raw,'one')
 assert.throws(()=>open().write(0,book.sheets,book.history))
 assert.throws(()=>open().write(1,book.sheets,{undo:Array(17).fill(book.sheets)}))
 assert.equal(open().read().version,1);assert.equal(fs.readdirSync(dir).length,1)
})
