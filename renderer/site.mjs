import DOMPurify from 'dompurify'

// Render HTML as a static document in an opaque sandbox. No navigation or subresources.
export function staticPage(source,generated=false){
 const content=String(source).trim().replace(/^```(?:html)?\s*/i,'').replace(/\s*```$/,'')
 if(generated&&(!/^(?:<!doctype html>\s*)?<html[\s>]/i.test(content)||!/<\/html>$/i.test(content)))throw Error('Нужен полный HTML. Ответ оставлен в чате для просмотра.')
 const clean=DOMPurify.sanitize(content,{WHOLE_DOCUMENT:true,USE_PROFILES:{html:true},
  FORBID_TAGS:['base','iframe','object','form','meta','video','audio','embed','img','picture','svg','source','link','script','noscript','template','portal','canvas'],
  FORBID_ATTR:['src','srcset','href','action','formaction','ping','target','download','autofocus','background','poster','data']})
 const doc=new DOMParser().parseFromString(clean,'text/html')
 if(generated&&!doc.body.textContent.trim())throw Error('Страница пуста. Уточните задачу.')
 const csp=doc.createElement('meta')
 csp.httpEquiv='Content-Security-Policy'
 csp.content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
 const charset=doc.createElement('meta'),viewport=doc.createElement('meta')
 charset.setAttribute('charset','UTF-8')
 viewport.name='viewport';viewport.content='width=device-width, initial-scale=1'
 doc.head.prepend(charset,csp,viewport)
 return '<!doctype html>\n'+doc.documentElement.outerHTML
}
export const example=`<!doctype html>
<html lang="ru">
<head>
<title>Волна · Студия керамики</title>
<style>
*{box-sizing:border-box}
body{margin:0;color:#253831;background:#f8f6ef;font:15px/1.5 system-ui,sans-serif}
header,footer{margin:0 6%;display:flex;align-items:center;justify-content:space-between;padding:18px 0;gap:14px}
header{border-bottom:1px solid #ccc9ba}
header strong{font:italic bold 29px Georgia}
small{font-size:11px;text-transform:uppercase;letter-spacing:1.6px}
main{display:grid;grid-template-columns:1.2fr 1fr;align-items:center;margin:4% 6%;gap:6%}
h1{font:normal clamp(38px,6.6vw,84px)/1 Georgia;letter-spacing:-.04em;margin:19px 0}
p{max-width:330px;color:#686e62;margin:0 0 23px}
b{background:#244e42;color:white;padding:13px 20px;display:inline-block;border-radius:26px;font-size:13px}
aside{position:relative;overflow:hidden;aspect-ratio:1/1.03;border-radius:48% 48% 8px 8px;background:linear-gradient(137deg,#eedab6,#d69e78 70%,#be785e)}
aside:before{content:"";position:absolute;inset:73% 0 0;background:linear-gradient(130deg,#d89765,#edbf99)}
i{display:block;position:absolute;bottom:15%;left:18%;width:48%;height:49%;border-radius:48% 48% 30% 30%/52% 52% 48% 48%;background:repeating-linear-gradient(#edba9826 0 2px,transparent 2px 5px),linear-gradient(100deg,#a15238,#d98358 23%,#b75735 60%,#773322);box-shadow:14px 18px 19px #6128114a}
i:before{content:"";position:absolute;top:-28%;left:31%;width:38%;height:35%;background:inherit;border-radius:9% 9% 0 0}
i:after{content:"";position:absolute;top:-29%;left:31%;width:38%;height:6%;border-radius:50%;background:#542d21;box-shadow:0 2px 2px #ffc792}
i+ i{bottom:10%;left:57%;width:32%;height:30%;background:linear-gradient(100deg,#dfd4b8,#fff2ce 26%,#c2af8e 70%,#a89470)}
footer{border-top:1px solid #ccc9ba;font-size:13px}
@media(max-width:620px){main{grid-template-columns:1fr;gap:22px;margin:26px 6%}aside{aspect-ratio:1.5}small{font-size:10px}}
</style>
</head>
<body>
<header><strong>Волна</strong><small>Студия керамики</small></header>
<main>
<section>
<small>Мастер-класс · 2 часа</small>
<h1>Глина в твоих руках</h1>
<p>Слепи свою первую вазу, выбери глазурь и забери готовую работу после обжига.</p>
<b>Выбрать занятие ↗</b>
</section>
<aside aria-label="Две керамические вазы"><i></i><i></i></aside>
</main>
<footer><span>Группа до 6 человек</span><strong>3 500 ₽</strong></footer>
</body>
</html>`
