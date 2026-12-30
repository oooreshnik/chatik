const fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'..')
const template=fs.readFileSync(path.join(root,'renderer/index.html'),'utf8')
const wizard=template.slice(template.indexOf('<div class="wizard">'),template.indexOf('<div class="gateBody">'))
const {outputFiles}=require('esbuild').buildSync({stdin:{resolveDir:root,contents:`
import './chatik-assets/node_modules/@fontsource-variable/nunito/wght.css'
import {greeting} from './chatik-assets/greeting.mjs'
const demo=greeting(),button=document.querySelector('#activateKey'),field=document.querySelector('#activation')
const pause=ms=>new Promise(r=>setTimeout(r,ms))
button.onclick=async()=>{
 button.disabled=true
 field.focus()
 await pause(1250)
 demo.check()
 await pause(1900)
 await demo.done()
 await pause(700)
 field.blur()
 demo.reset()
 button.disabled=false
 button.focus()
}
`},write:false,bundle:true,minify:true,loader:{'.woff2':'dataurl'},outfile:'preview.js'})
const asset=ext=>outputFiles.find(x=>x.path.endsWith(ext)).text
const html=`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:"><title>Чатик · Знакомство</title><style>
*{box-sizing:border-box}body{margin:0}#gate{min-height:100vh;display:grid;place-items:center}button{cursor:pointer;background:none;font:inherit;padding:15px 20px;border:0}p{line-height:1.55}input{position:absolute;opacity:0;pointer-events:none}
${asset('.css')}</style><body><main id="gate">${wizard}<div class="gateBody"><h1>Пощекочи Чатика</h1><p>Нажми на робота. А когда он откроет глаза, попробуй ещё раз.</p><input id="activation" tabindex="-1" type="password" readonly><button id="showKey" hidden></button><button id="activateKey">Показать анимацию входа →</button><div class="routeNote">Демо 1.7.1 · Без подключения к сети и проверки подписки</div></div></div></main><script>${asset('.js').replaceAll('</script','<\\/script')}</script></body></html>`
fs.writeFileSync(path.resolve(root,'../../../outputs/Chatik/Hello-1.7.1.html'),html)
