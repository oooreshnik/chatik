'use strict'
// 1.8.7 integration candidate; no filesystem access, no account routing.
// Main registry remains the sole writer and checks fresh entitlement before commit.
const MASCOTS=Object.freeze(['orbit','forge','spark']),ACCENTS=Object.freeze(['mint','ice','amber','violet','rose']),THEMES=Object.freeze(require('./theme-palettes').palettes.map(x=>x.id))
function identity(value,{legacy=false}={}){
 if(value==null&&legacy)return null
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype||value.version!==1||!MASCOTS.includes(value.mascot)||!ACCENTS.includes(value.accent)||!THEMES.includes(value.theme)||Object.keys(value).some(k=>!['version','mascot','accent','theme'].includes(k)))throw Error('Некорректный образ профиля.')
 return {version:1,mascot:value.mascot,accent:value.accent,theme:value.theme}
}
function name(value){if(typeof value!=='string'||!value.trim()||value.trim().length>60||/[\x00-\x1f\x7f]/.test(value))throw Error('Название профиля: до 60 символов');return value.trim()}
function validateRecord(record){
 // Deliberately only validates the optional identity field. Existing validEntry
 // still validates the rest of the record and remains authoritative.
 return identity(record?.identity,{legacy:true})
}
function updateRecord(record,args,{current='primary',entitled=()=>false}={}){
 if(entitled()!==true||current!=='primary')throw Error('Нужна активная подписка Чатик Pro в основном окне')
 if(!record||record.id!==args?.id)throw Error('Профиль не найден')
 const nextName=name(args.name),nextIdentity=identity(args.identity)
 // Preserve all existing fields and exact profile ID, return fresh object.
 return {...record,name:nextName,identity:nextIdentity}
}
module.exports={MASCOTS,ACCENTS,THEMES,identity,name,validateRecord,updateRecord}
