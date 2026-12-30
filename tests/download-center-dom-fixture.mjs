import assert from 'node:assert/strict'
class N{constructor(t){this.tagName=t.toUpperCase();this.children=[];this.attributes={};this._text='';this.disabled=false}set textContent(v){this._text=String(v);this.children=[]}get textContent(){return this._text+this.children.map(n=>n.textContent).join(' ')}append(...n){this.children.push(...n);for(const x of n)x.parentElement=this}replaceChildren(...n){this.children=[];this._text='';this.append(...n)}setAttribute(k,v){this.attributes[k]=v}remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(x=>x!==this)}}
globalThis.document={createElement:t=>new N(t)}
const {mountDownloadCenter}=await import('../renderer/download-center.mjs')
const host=new N('main'),calls=[],notice=[]
const catalog=[{id:'codex',name:'Codex',description:'Agent',status:'detected',version:'0.180.0',autoSupported:true,reserve:2*1024**3},{id:'godot',name:'Godot',description:'Engine',status:'not-detected',version:'4.5.1',autoSupported:true,reserve:1024**3,source:'manifest'},{id:'ego',name:'Ego',description:'Browser',status:'not-detected',autoSupported:false}]
let state={catalog,references:[{id:'ref-director',name:'Director',description:'Reference'}],freeBytes:4*1024**3,busy:false,eligible:true,queue:[]}
const call=async(op,a)=>{calls.push([op,a]);if(op==='download-center:prepare')return {planId:'p',install:[{id:'godot',name:'Godot',version:'4.5.1',source:'manifest',reserve:1024**3}],manual:[],reserve:1024**3};if(op==='download-center:start')state={...state,busy:true,queue:[{id:'godot',name:'Godot',version:'4.5.1',state:'installing',percent:null}]};return state}
const ui=mountDownloadCenter(host,{call,notify:t=>notice.push(t)})
const wait=()=>new Promise(r=>setImmediate(r)),all=n=>[n,...n.children.flatMap(all)],btn=t=>all(host).find(x=>x.tagName==='BUTTON'&&x.textContent===t)
await wait();assert.deepEqual(calls.map(x=>x[0]),['download-center:state']);assert(host.textContent.includes('Обнаружено'));assert(host.textContent.includes('Не обнаружено'));assert(host.textContent.includes('Director'))
btn('Выбрать всё доступное').onclick();await btn('Проверить выбор').onclick();await wait();assert.deepEqual(calls.at(-1),['download-center:prepare',{ids:['godot']}]);assert(host.textContent.includes('4.5.1'));assert(!calls.some(x=>x[0]==='download-center:start'))
await btn('Подтвердить и начать').onclick();await wait();assert.deepEqual(calls.at(-1),['download-center:start',{planId:'p'}]);assert(host.textContent.includes('Установка'))
ui.event({kind:'download-center:change',downloadCenter:{...state,busy:false,queue:[{id:'godot',name:'Godot',version:'4.5.1',state:'installer-exited-unverified',percent:null}]}});assert(host.textContent.includes('Завершено без подтверждения'))
await btn('Открыть источник').onclick();await wait();assert.deepEqual(calls.at(-1),['download-center:open',{id:'ref-director'}]);ui.destroy();assert.equal(host.children.length,0);assert.equal(notice.length,0)
console.log('PASS Download Center DOM: no auto install, detected/manual, exact select consent, queue event, reference ID')
