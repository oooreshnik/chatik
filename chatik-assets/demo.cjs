const fs=require('fs'),esbuild=require('../node_modules/esbuild')
const read=p=>fs.readFileSync(p,'utf8')
const js=esbuild.buildSync({stdin:{contents:`
import {greeting} from './chatik-assets/greeting.mjs'
const $=id=>document.getElementById(id)
const gift=greeting()
let pending=false
async function simulate(success){
 if(pending)return
 pending=true
 const buttons=document.querySelectorAll('button')
 buttons.forEach(b=>b.disabled=true)
 if(!$('activation').value)$('activation').value='DEMO-1234'
 gift.check()
 $('notice').textContent='Проверяю…'
 await new Promise(r=>setTimeout(r,1100))
 if(success){
  $('activation').value=''
  $('notice').textContent='Ключ принят!'
  await gift.done()
  await new Promise(r=>setTimeout(r,1500))
  $('notice').textContent=''
  gift.reset()
 }else{
  $('notice').textContent='Ключ не подошёл. Попробуй ещё раз.'
  gift.fail()
 }
 pending=false;buttons.forEach(b=>b.disabled=false)
}
$('activate').onsubmit=e=>{e.preventDefault();simulate(true)}
$('botLink').onclick=()=>simulate(false)
$('help').onclick=()=>location.reload()
`,resolveDir:process.cwd()},bundle:true,write:false,outfile:'demo.js',minify:true}).outputFiles.find(x=>x.path.endsWith('.js')).text
const html=read('renderer/index.html').split('<body>')[1].split('<div class="layout')[0]
 .replace('Ключ активации','Демо · введи любые символы').replace('NEST-XXXX-XXXX-XXXX-XXXX','Например, 1234').replace('required autocomplete="off"','autocomplete="off"')
 .replace('Активировать Чатик →','Показать успешный вход →').replace('Нет ключа? Скопировать адрес бота','Показать ошибку').replace('Инструкция ↗','Повторить приветствие').replace('id="backStep"','id="backStep" hidden')
 .replace(/Введи ключ из Telegram[^<]+/,'Нажми на Чатика, потом начни вводить текст. Попробуй кнопку с глазом.')
 .replace(/Для получения прокси[^<]+/,'Это локальная демонстрация. Настоящий ключ вводить не нужно. Данные не отправляются.')
const css=['app','styles','work','finish','chatik'].map(x=>read('renderer/'+x+'.css')).join('\n')
const page=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; form-action 'none'"><title>Чатик · Живое приветствие</title><style>${css}</style><body>${html}<script>${js}</script>`
for(const name of ['Welcome','Gift'])fs.writeFileSync('../../../outputs/Chatik/'+name+'.html',page)
fs.copyFileSync('chatik-assets/gift.json','../../../outputs/Chatik/Gift.json')
