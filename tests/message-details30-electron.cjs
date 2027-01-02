'use strict'
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'..'),home=fs.mkdtempSync(path.join(app.getPath('temp'),'chatik30-message-synthetic-'));app.setPath('userData',home)
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-gpu')
const read=f=>fs.readFileSync(fs.existsSync(path.join(root,f))?path.join(root,f):path.join(root,'..','chatik-3.0-preview1-maya',f),'utf8')
const source=read('ui.mjs')
const message=source.slice(source.indexOf('function message(m,existing)'),source.indexOf('function scroll(){'))
const taskQuota=read('renderer/task-quota-view.mjs').replace(/export function /g,'function ')
const script=`const $=id=>document.getElementById(id);
const mk=(tag,cls,text)=>{const a=document.createElement(tag);a.className=cls||'';if(text)a.textContent=text;return a}
const icon=()=>mk('span','','');
const agentIdentity=(cap,provider,label,state)=>{cap.classList.add('mode-speaker');cap.append(mk('span','mode-agent-identity','Chatik / Codex'),mk('small','mode-agent-action','Completed'))};
const decorateProfileSpeaker=()=>{};
const makeResultCard=()=>null;
const inlineWorkOptions=()=>({liveWorkRows:[]});
const dialogOptions=()=>({});
const renderTurn=(body,text)=>{body.textContent=text}
const lightMode=()=>false;
const notify=()=>{};
const btn=(a,t,fn)=>{const b=mk('button','',a);b.title=t;b.onclick=fn;return b}
const action=(a,fn,c)=>{const b=mk('button',c,a);b.onclick=fn;return b}
const suggestions=()=>true;
window.reviewCalls=[];
const review=x=>reviewCalls.push(x),opinion=()=>{},openFromChat=()=>{};
const chatViews={byTurn:()=>null},duration=x=>x+'ms';
const quotaCards={card:()=>null};
const current={messages:[]};
`+taskQuota+';'+message+`
const user={role:'user',text:'Question'};
const reply={role:'assistant',provider:'codex',label:'Codex',text:'Answer',elapsed:1200,writable:true,activitySummary:{events:0},tokens:{input:50,output:25,coverage:'observed'},key:'checkpoint',count:1,files:[{path:'demo.js',type:'edit'}]};
current.messages=[user,reply];message(user);message(reply)`;
const styles=['app.css','styles.css','work.css','finish.css','chatik.css','polish-193.css','workshops.css','shell28.css','mode-visual.css','assistant-live.css','task-quota-view.css','orchestrator.css','scheduled.css','activity-status.css'].map(x=>read('renderer/'+x)).join('\n')
const html='<!doctype html><meta charset=utf-8><style>body{margin:0;--accent:#27cbb9;--line:#40515b;--card:#17262e;--ink:#fafafa;--muted:#a9bdc7;font:14px sans-serif;background:#09151b;color:var(--ink)}'+styles+'*{transition:none!important}</style><main class=layout><section id=workbench><section id=code><div id=messages></div><div id=inputArea><form id=composer><textarea id=prompt></textarea><div class=line><button type=button id=attach>+</button><button type=button id=assistantLiveButton><svg viewBox="0 0 24 24"><path d="M2 12H20"/></svg></button><button type=button id=scheduledButton title="Schedule" aria-label="Schedule"><span aria-hidden=true class=scheduled-launch-icon>◷</span><span class=scheduled-launch-text>Schedule</span></button><button id=quickSkill type=button>S</button><span class=grow></span><button type=button id=send>Send</button></div></form></div></section></section></main>'
let w
app.whenReady().then(async()=>{
 session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}))
 w=new BrowserWindow({show:false,width:1280,height:840,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true}})
 await w.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));const q=s=>w.webContents.executeJavaScript(s)
 await q(script)
 const ok=async(s,label)=>{assert(await q(s),label);console.log('PASS '+label)}
 await ok("document.querySelector('.user .message-details-panel')===null&&document.querySelectorAll('.user .msgActions button').length===2",'user bubble compact, copy and edit retained')
 await ok("document.querySelectorAll('.assistant .msgActions button').length===1",'assistant copy retained and speech icon absent')
 await ok("document.querySelector('.message-details-panel').hidden&&document.querySelector('.message-details-trigger').getAttribute('aria-expanded')==='false'&&getComputedStyle(document.querySelector('.message-details-panel')).display==='none'",'defaults collapsed')
 await q("document.querySelector('.message-details-trigger').click()")
 await ok("!document.querySelector('.message-details-panel').hidden&&document.querySelector('.message-details-trigger').getAttribute('aria-expanded')==='true'&&document.querySelector('.message-details-panel .task-metrics').open&&document.querySelector('.message-details-panel .fileSummary')&&document.querySelector('.message-details-panel .message-detail-events')",'details reveal time, tokens, events and changes')
 await q("document.querySelector('.reviewLink').click()")
 await ok("reviewCalls[0]==='checkpoint'",'review callback retained')
 await q("document.querySelector('.message-details-trigger').click()")
 await ok("document.querySelector('.message-details-panel').hidden",'collapse')
 for(const width of [1280,390,360])for(const theme of ['dark','light']){
  w.setContentSize(width,840);await q('document.body.dataset.theme='+JSON.stringify(theme));await new Promise(r=>setTimeout(r,250))
  await ok("document.querySelector('#scheduledButton').getBoundingClientRect().width>=33&&document.querySelector('#scheduledButton').getBoundingClientRect().width<=35&&document.querySelector('.scheduled-launch-icon').getBoundingClientRect().width===18&&document.querySelector('.scheduled-launch-text').getBoundingClientRect().width===1",width+' '+theme+' clock no clipping')
  console.log('VOICE',await q("getComputedStyle(document.querySelector('#assistantLiveButton')).color"));
  await ok("getComputedStyle(document.querySelector('#assistantLiveButton')).color==="+JSON.stringify(theme==='dark'?'rgb(88, 243, 205)':'rgb(0, 118, 100)'),width+' '+theme+' turquoise waveform')
  await ok("document.querySelector('.message-details-trigger').getBoundingClientRect().width>0",width+' '+theme+' details button visible')
 }
 w.destroy();app.exit(0)
}).catch(e=>{console.error(e);w?.destroy();app.exit(1)})

