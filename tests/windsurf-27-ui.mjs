import {mountWindsurf} from '../renderer/windsurf.mjs'
const checks=[],assert=(v,label)=>{if(!v)throw Error(label);checks.push(label)},q=s=>document.querySelector(s)
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function until(fn,label){for(let i=0;i<80;i++){if(fn())return;await wait(25)}throw Error('Timeout: '+label)}
const listeners=[],confirmations=[],ctx={profileId:'a',projectId:'p',chatId:'chat',project:'Тестовый проект',write:false}
const rpc=async(op,a={})=>{
 const response=await fetch('/rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op,a})})
 const {value,events,error}=await response.json()
 if(error)throw Error(error)
 if(events.length)setTimeout(()=>{for(const e of events)for(const cb of listeners)cb(e)},0)
 return value
}
const button=(selector,title)=>[...document.querySelectorAll(selector)].find(x=>x.textContent.trim()===title)
const field=title=>[...document.querySelectorAll('.wind-drawer label')].find(x=>x.firstChild?.textContent===title)?.querySelector('input,select,textarea')
const cards=()=>[...document.querySelectorAll('.wind-actor')]
const statuses=()=>cards().map(x=>x.dataset.state)
const controls=()=>q('.wind-tools').textContent
const visible=()=>!q('.wind-drawer').hidden
const width=()=>{
 const drawer=q('.wind-drawer')
 return q('.wind').scrollWidth<=q('.wind').clientWidth+2&&q('.wind-grid').scrollWidth<=q('.wind-grid').clientWidth+2&&(!visible()||drawer.scrollWidth<=drawer.clientWidth+2)
}
try{
 const wind=mountWindsurf({call:rpc,api:{event:cb=>listeners.push(cb)},icon:()=>document.createElement('span'),decide:async(...a)=>{confirmations.push(a);return true},notify:()=>{},context:()=>ctx,prepare:async()=>true,models:()=>({rows:[{model:'m-a',name:'Model A',efforts:['high']},{model:'m-b',name:'Model B',efforts:['low']}],lead:{model:'',effort:''}}),openResult:async()=>false,canRecord:()=>false})
 await wind.open();await until(()=>q('.wind-limits').textContent.includes('3 шагов'),'open')
 assert(width(),'initial layout fits')
 q('.wind-settings').click();await until(()=>field('Максимум шагов (до 12)'),'settings')
 const count=field('Слотов исполнителей');count.value='2';count.dispatchEvent(new Event('change'))
 field('Максимум шагов (до 12)').value='4'
 assert(width(),'settings layout fits')
 button('.wind-drawer button','Сохранить').click()
 await until(()=>!visible()&&q('.wind-limits').textContent.includes('4 шагов'),'save')
 assert(q('.wind-limits').textContent.includes('2 слотов'),'actual settings persisted')
 q('.wind-compose textarea').value='Проверить интеграцию команды';q('.wind-send').click()
 await until(()=>q('.wind-captain p').textContent.includes('Планирование'),'plan')
 const init=await rpc('fixture:state')
 assert(init.run.config.maxTasks===4&&init.run.config.count===2&&init.calls===1,'actual start consent and one planner')
 await rpc('fixture:finish',{index:0,result:{tasks:[
  {taskId:'a',slot:1,goal:'Проверить архитектуру',output:'A',dependsOn:[]},
  {taskId:'b',slot:1,goal:'Проверить код',output:'B',dependsOn:['a']},
  {taskId:'c',slot:2,goal:'Проверить тесты',output:'C',dependsOn:[]}
 ]}})
 await until(()=>statuses().join(',')==='running,queued,running','two active one queued')
 assert(cards()[1].textContent.includes('Ждёт зависимости')&&cards()[0].textContent.includes('Слот 1')&&cards()[2].textContent.includes('Слот 2'),'real slot and dependency status')
 assert(width(),'active grid fits')
 button('.wind-tools button','+ Шаг').click()
 field('Поручение').value='Проверить общий результат';field('Исполнитель').value='2'
 const deps=[...q('.wind-drawer').querySelectorAll('input[type=checkbox]')];deps[0].checked=true;deps[2].checked=true
 assert(width(),'add step drawer fits')
 button('.wind-drawer button','Добавить').click()
 await until(()=>cards().length===4&&!visible(),'added actual step')
 const queued=await rpc('fixture:state'),last=queued.run.tasks.at(-1)
 assert(last.actorId===2&&last.dependsOn.join(',')==='a,c'&&queued.calls===3,'dependency/slot delivered to coordinator')
 assert(confirmations.at(-1)[1].includes('Слот 2')&&confirmations.at(-1)[1].includes('Проверить архитектуру'),'explicit confirmation names exact slot and prerequisite')
 assert(!controls().includes('+ Шаг'),'task cap displayed')
 button('.wind-tools button','Пауза очереди').click();await until(()=>controls().includes('Продолжить'),'pause')
 await rpc('fixture:finish',{index:1,result:{summary:'Архитектура проверена'}})
 await until(()=>statuses()[0]==='succeeded','first result')
 assert((await rpc('fixture:state')).calls===3&&statuses()[1]==='queued','pause no new launch')
 button('.wind-tools button','Продолжить').click();await until(()=>statuses()[1]==='running','resume')
 assert((await rpc('fixture:state')).calls===4,'freed slot reused')
 await rpc('fixture:finish',{index:2,result:{summary:'Тесты проверены'}})
 await until(()=>statuses()[3]==='running','added step after dependencies')
 assert((await rpc('fixture:state')).calls===5,'second slot refilled independently')
 await rpc('fixture:finish',{index:3,result:{summary:'Код проверен'}})
 await rpc('fixture:finish',{index:4,result:{summary:'Общий результат проверен'}})
 await until(()=>controls().includes('Открыть результат'),'verified result')
 const done=await rpc('fixture:state')
 assert(done.run.status==='succeeded'&&done.merges===1&&done.reportIds.length===4,'one integration after all confirmed result receipts')
 q('.wind-log').click();await until(()=>visible(),'journal visible')
 assert(q('.wind-drawer').textContent.includes('Слот 1')&&q('.wind-drawer').textContent.includes('Проверить общий результат'),'journal preserves all steps including repeated slot')
 assert(width(),'journal layout fits')
 q('.wind-drawer button[aria-label="Закрыть панель"]').focus();assert(document.activeElement.closest('.wind-drawer'),'keyboard focus remains in drawer')
 document.body.dataset.theme='light';assert(width()&&q('.wind').getBoundingClientRect().width>0,'light theme keeps own Windsurf palette and layout')
 q('#result').textContent='PASS '+checks.length+' '+JSON.stringify(checks)
 wind.close()
}catch(e){q('#result').textContent='FAIL '+e.message+' '+JSON.stringify(checks)}
