const fs=require('fs'),esbuild=require('../node_modules/esbuild')
const js=esbuild.buildSync({stdin:{contents:`
import {clip,avatar} from './chatik-assets/avatar.mjs'
import lottie from './chatik-assets/node_modules/lottie-web/build/player/lottie_light.js'
import data from './chatik-assets/robot.json'
const $=id=>document.getElementById(id)
const hero=lottie.loadAnimation({container:$('hero'),renderer:'svg',animationData:data,loop:true,autoplay:true})
const names={think:'Думаю',write:'Пишу код',text:'Отвечаю',read:'Читаю',search:'Ищу',shell:'Команда',ask:'Разрешение',done:'Готово',error:'Ошибка',stop:'Пауза'}
let current,actor
function choose(k){
 current?.destroy();actor?.dispose()
 current=lottie.loadAnimation({container:$('large'),renderer:'svg',animationData:clip(k),loop:true,autoplay:true})
 actor=avatar($('live'));actor.show(k)
 document.querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.textContent===names[k]))
}
for(const [k,v] of Object.entries(names)){const b=document.createElement('button');b.textContent=v;b.onclick=()=>choose(k);$('controls').append(b)}
choose('think');$('hero').onclick=()=>hero.goToAndPlay(0,true)
`,resolveDir:process.cwd()},bundle:true,write:false,outfile:'demo.js',minify:true})
fs.writeFileSync('../../../outputs/Chatik/Avatar.html',`<!doctype html><meta charset=utf-8><title>Чатик • Живой аватар</title><style>${js.outputFiles.find(x=>x.path.endsWith('.css')).text}
body{margin:0 auto;width:min(92%,830px);background:#001923;font:16px Segoe UI,sans-serif;color:#f5ffff;--accent:#65edce}#hero{max-width:740px;margin:auto;cursor:pointer;background:radial-gradient(ellipse,#04423f,transparent 70%)}section{display:flex;align-items:center;gap:6%;padding:16px 5%;background:#092a35;border:1px solid #204955;border-radius:26px}#large{width:26%}main{flex:1}h1{font-size:24px;margin:6px 0 16px}#controls{display:flex;flex-wrap:wrap;gap:7px}button{background:#123d47;color:white;border:0;border-radius:14px;padding:10px 14px;cursor:pointer;font:inherit;font-size:14px}button.on,button:hover{background:#64ebc8;color:#00242c}#live{height:56px;display:flex;align-items:center;gap:16px}p{color:#abd2d1;font-size:14px}</style><div id=hero></div><section><div id=large></div><main><h1>Чатик за работой</h1><div id=controls></div><div id=live>Codex</div></main></section><p>Выбери реакцию. Нажми на робота за ноутбуком, чтобы повторить сцену.</p><script>${js.outputFiles.find(x=>x.path.endsWith('.js')).text}</script>`)

