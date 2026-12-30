'use strict'
const {test}=require('node:test'),a=require('assert/strict'),{decorate,update}=require('../main/recovery-explanation')
test('hide per proven account+profile, no identity in response or bypass of statuses',()=>{
 const base={id:'r',profile:'p',projectId:'pr',chatId:'ch',root:'r',status:'uncertain',message:'still uncertain'},j={...base,accountIdentity:'a'.repeat(64)}
 let prefs=update({},j,true),o=decorate([base],[j],prefs)[0]
 a.equal(o.explanationHidden,true);a.equal(o.explanationCanHide,true);a.equal(o.status,'uncertain');a.ok(!('accountIdentity'in o))
 const other={...j,accountIdentity:'b'.repeat(64)};a.equal(decorate([base],[other],prefs)[0].explanationHidden,false)
 a.equal(decorate([base],[{...j,accountIdentity:null}],prefs)[0].explanationCanHide,false)
 prefs=update(prefs,j,false);a.equal(decorate([base],[j],prefs)[0].explanationHidden,false);a.throws(()=>update({}, {...j,accountIdentity:null},true),/не подтверждён/)
})
