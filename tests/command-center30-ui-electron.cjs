'use strict';
// Actual Electron Chromium renderer with synthetic IPC only. Production source
// modules are bundled by the same esbuild dependency as `npm run ui`; no real
// Chatik session/profile, API call, provider, or project write is used.
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const esbuild=require('esbuild');
const root=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(os.tmpdir(),'chatik30-command-synthetic-'));
app.setPath('userData',home);app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu');
let checks=[],finished=false;
function end(code,error){if(finished)return;finished=true;fs.writeFileSync(path.join(home,'result.json'),JSON.stringify({passed:!code,checks,error:error?.stack},null,2));if(error)console.error(error);console.log('QA receipts: '+home);app.exit(code)}
function materialize(name){
 const filename=path.join(__dirname,name),html=fs.readFileSync(filename,'utf8').replace(/^\uFEFF/,'');
 const script=html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];assert(script,'fixture module missing');
 const bundle=esbuild.buildSync({stdin:{contents:script,resolveDir:__dirname,sourcefile:name+'.mjs',loader:'js'},bundle:true,write:false,platform:'browser',format:'iife',target:'chrome128'}).outputFiles[0].text;
 const stem=name.replace(/\.html$/,''),out=path.join(home,stem+'.html');fs.writeFileSync(path.join(home,stem+'.js'),bundle);
 // The fixture uses CSS from the current source, not a mock styling file.
 fs.writeFileSync(out,html.replace(/<link rel="stylesheet" href="([^\"]+)">/g,(_match,url)=>'<style>'+fs.readFileSync(path.resolve(__dirname,url),'utf8')+'</style>').replace(/<script type="module">[\s\S]*?<\/script>/,`<script src="${stem}.js"></script>`));return out;
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function check(label){checks.push(label);console.log('PASS '+label)}
async function suite(w,width){
 const q=s=>w.webContents.executeJavaScript(s),until=async s=>{for(let i=0;i<100;i++){if(await q('Boolean('+s+')'))return;await wait(30)}throw Error('Timeout: '+s)};
 await w.loadFile(materialize('command-center30-ui.html'));await until('window.ready===true && document.querySelectorAll(".ccd-profile-card").length===3');
 await q(`window.qa={
  mode:k=>document.querySelector('.ccd-launch-mode[data-trigger="'+k+'"]'),
  control:label=>[...document.querySelectorAll('select')].find(x=>x.getAttribute('aria-label')===label),
  button:t=>[...document.querySelectorAll('button')].find(x=>x.textContent===t&&x.getClientRects().length),
  visible:el=>!!el&&el.getClientRects().length>0,
  select(label,v){const el=this.control(label);if(!el)throw Error('Missing '+label);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}))},
  local(){this.select('Профиль','primary');this.select('Проект','p1');this.select('Чат','c1');this.select('Действие','start')},
  value(el,v){el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))},
  prompt(v){this.value(document.querySelector('.ccd-prompt'),v)},
  future(m){const d=new Date(Date.now()+m*60000);return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)},
  get due(){return document.querySelector('.ccd-schedule-detail input[type=datetime-local]')},
  get save(){return this.button('Подтвердить планирование')},
  calls:op=>fixture.records.filter(x=>x[0]===op).map(x=>x[1]),
  click(t){const el=this.button(t);if(!el||el.disabled)throw Error('Unavailable '+t);el.click()}
 };void 0`);
 const prefix=width+'px ';
 const ok=async(s,label)=>{assert(await q(s),label);check(prefix+label)};
 await ok(`['now','timer','queue','quota'].every(k=>qa.visible(qa.mode(k)))&&qa.mode('timer').disabled&&!!document.querySelector('.ccd-launch-status').textContent`,'launch options visible before context; explicit disabled reason');
 await q('qa.local();qa.mode("timer").focus()');await ok('document.activeElement===qa.mode("timer")&&!qa.mode("timer").disabled&&qa.mode("now").disabled','timer focusable while local agent busy; now unavailable');
 await q('qa.mode("timer").click()');await ok('qa.mode("timer").getAttribute("aria-pressed")==="true"&&qa.visible(qa.due)&&qa.due.getAttribute("aria-label")==="Дата и время запуска"&&qa.due.min&&Date.parse(qa.due.value)>Date.now()&&document.querySelector(".ccd-zone").textContent.includes("UTC")','timer default, min, local timezone and accessible state');
 await q('qa.prompt("Проверка точного времени");qa.value(qa.due,"")');await ok('qa.save.disabled&&!qa.calls("command-center:schedule-create").length','empty time blocked');
 await q('qa.value(qa.due,qa.future(-60))');await ok('qa.save.disabled&&!qa.calls("command-center:schedule-create").length','past time blocked');
 await q(`document.querySelector('.ccd-preset[data-preset="15m"]').click()`);await ok('Date.parse(qa.due.value)-Date.now()>=14*60000&&Date.parse(qa.due.value)-Date.now()<=16*60000','preset local time');
 await q('qa.value(qa.due,qa.future(87));window.expectedEpoch=Date.parse(qa.due.value)');await ok('qa.visible(document.querySelector(".ccd-schedule-confirm"))&&!qa.save.disabled&&!qa.calls("command-center:schedule-create").length','confirmation summary; no pre-confirm send');
 await q('fixture.failNextCreate();qa.save.click()');await until('qa.calls("command-center:schedule-create").length===1&&!qa.save.disabled');await q('qa.save.click()');await until('fixture.rows.length===1');
 await ok(`(()=>{const c=qa.calls('command-center:schedule-create');return c.length===2&&c[0].requestId===c[1].requestId&&c[1].trigger==='timer'&&c[1].dueAt===expectedEpoch&&c[1].targetProfileId==='primary'&&c[1].projectId==='p1'&&c[1].chatId==='c1'&&c[1].model==='mock'&&c[1].effort==='high'&&c[1].access==='read'&&c[1].missedPolicy==='pause'&&!qa.calls('command-center:control-submit').length})()`,'exact dueAt/payload, retry same request ID, no direct send');
 await until('document.querySelector(".ct-row[data-status=planned]")&&qa.visible(document.querySelector(".ccd-schedule-receipt"))');await ok('qa.visible(qa.button("К расписанию"))','saved receipt with direct schedule link');
 await q('qa.click("Перенести")');await ok('qa.visible(document.querySelector(".ct-editor"))','edit opens actual timeline editor');
 await q('const d=document.querySelector(".ct-editor input[type=datetime-local]");qa.value(d,qa.future(125));window.changedEpoch=Date.parse(d.value);qa.click("Подтвердить перенос")');await until('fixture.rows[0].revision==="rev2"');await ok('qa.calls("command-center:schedule-edit")[0].dueAt===changedEpoch','edit exact new time');
 await q('qa.click("Отменить")');await until('fixture.rows[0].status==="cancelled"');await ok('qa.calls("command-center:schedule-cancel")[0].revision==="rev2"','cancel exact revision');
 await q('qa.mode("quota").click();qa.prompt("После сброса");qa.value(document.querySelector(".ccd-schedule-detail input[type=number]"),"181")');await ok('qa.save.disabled','quota rejects >180m');
 await q('qa.value(document.querySelector(".ccd-schedule-detail input[type=number]"),"5");qa.save.click()');await until('fixture.rows.length===2');await ok('qa.calls("command-center:schedule-create").at(-1).offsetMinutes===5&&qa.calls("command-center:schedule-create").at(-1).trigger==="quota"','quota preserved');
 await q('qa.select("Профиль","peer");qa.select("Проект","p2");qa.select("Чат","c2");qa.select("Действие","start")');await ok('qa.mode("timer").disabled&&qa.visible(document.querySelector(".ccd-launch-status"))&&!qa.visible(qa.due)&&!qa.mode("now").disabled','peer scheduling blocked with reason; direct permitted');
 await q('qa.prompt("Peer direct");qa.click("+ Подготовить поручение")');await ok('!qa.calls("command-center:control-submit").length','peer direct still needs confirmation');await q('qa.click("Проверить поручения");qa.click("Подтвердить и отправить (1)")');await until('qa.calls("command-center:control-submit").length===1');await ok('qa.calls("command-center:control-submit")[0].targetProfileId==="peer"&&qa.calls("command-center:schedule-create").length===3','peer exact direct dispatch, no schedule');
 await q('qa.local();fixture.setContext(null);fixture.ctl.refresh(true)');await until('qa.mode("timer").disabled');await ok('qa.visible(document.querySelector(".ccd-launch-status"))&&document.querySelector(".ccd-launch-status").textContent.length>0','missing model/effort visible restriction');
 await q('fixture.setContext({model:"mock",effort:"high"});fixture.idle();fixture.ctl.refresh(true)');await until('!qa.mode("timer").disabled');await q('qa.select("Действие","create-chat")');await ok('qa.mode("timer").disabled&&qa.visible(document.querySelector(".ccd-launch-status"))','new chat restriction visible');
 await q('qa.select("Действие","start");qa.mode("timer").click();qa.mode("now").click();qa.prompt("Local direct");qa.click("+ Подготовить поручение")');await ok('!qa.visible(qa.due)&&qa.calls("command-center:schedule-create").length===3','switch timer to now stays a draft');
 await ok('document.documentElement.scrollWidth<=innerWidth','no horizontal overflow');
 // Render a fresh timer panel image for visual inspection, not a mock screenshot.
 await q('qa.mode("timer").click();qa.prompt("Подготовить отчёт");qa.due.scrollIntoView({block:"center"})');const image=await w.webContents.capturePage();if(!image.isEmpty())fs.writeFileSync(path.join(home,'timer-'+width+'.png'),image.toPNG());
}
async function composer(w){
 const q=s=>w.webContents.executeJavaScript(s),until=async s=>{for(let i=0;i<100;i++){if(await q('Boolean('+s+')'))return;await wait(30)}throw Error('Timeout: '+s)};
 await w.loadFile(materialize('scheduled-ui.html'));await until('window.ready===true');await q('document.querySelector("#scheduledButton").click()');await until('document.querySelector(".scheduled-dialog").open');
 await q(`(()=>{const d=document.querySelector('.scheduled-form input[type=datetime-local]'),t=new Date(Date.now()+120*60000);d.value=new Date(+t-t.getTimezoneOffset()*60000).toISOString().slice(0,16);d.dispatchEvent(new Event('input',{bubbles:true}));window.composerExpected=Date.parse(d.value);document.querySelector('.scheduled-form').requestSubmit()})()`);
 assert(await q('!operations.some(x=>x[0]==="scheduled:create")'));check('composer consent blocks unapproved send');
 await q('document.querySelector(".scheduled-form input[type=checkbox]").checked=true;document.querySelector(".scheduled-form").requestSubmit()');await until('operations.some(x=>x[0]==="scheduled:create")&&document.querySelector(".scheduled-card")');
 assert(await q(`(()=>{const d=operations.find(x=>x[0]==='scheduled:create')[1];return d.trigger==='timer'&&d.dueAt===composerExpected&&d.offsetMinutes===0&&d.consent===true&&d.receiptRequired===true&&d.requestId.length===36&&d.root==='C:/mock'&&d.chatId==='c1'&&d.model==='mock-model'&&d.effort==='high'&&d.access==='write'})()`));check('composer exact timer IPC payload/receipt, visible saved state');
}
app.whenReady().then(async()=>{
 const s=session.fromPartition('chatik-qa');s.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')}));
 const w=new BrowserWindow({show:false,width:1280,height:900,webPreferences:{session:s,sandbox:true,contextIsolation:true,nodeIntegration:false}});
 w.webContents.on('console-message',(_event,_level,text)=>console.log('RENDERER',text));
 for(const width of [1280,390]){w.setContentSize(width,900);await wait(120);await suite(w,width)}
 await composer(w);w.destroy();end(0);
}).catch(e=>end(1,e));setTimeout(()=>end(2,Error('timeout')),90000).unref();
