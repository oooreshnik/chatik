import React,{createContext,useContext,useMemo,memo,useLayoutEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {AssistantRuntimeProvider,useExternalStoreRuntime,ThreadPrimitive,MessagePrimitive} from '@assistant-ui/react'
import {Streamdown,defaultUrlTransform} from 'streamdown'
import hljs from 'highlight.js/lib/common'
import steerHistory from '../main/steer-history.js'

const options=createContext(null)
const empty=[]
const Table=({children})=><div className="dialogTable"><table>{children}</table></div>
const Code=memo(function Code({source,lang}){
 const {notify,save}=useContext(options)
 const html=useMemo(()=>lang&&source.length<60000&&hljs.getLanguage(lang)?hljs.highlight(source,{language:lang,ignoreIllegals:true}).value:null,[source,lang])
 return <div className="dialogCode"><div><b>{lang||'Код'}</b>
 {save&&<button onClick={()=>save(source,lang,false)}>Сохранить</button>}
 <button onClick={async()=>{try{await navigator.clipboard.writeText(source);notify('Код скопирован')}catch{notify('Не удалось скопировать')}}}>Копировать</button></div>
 <pre><code className={'language-'+lang} {...(html?{dangerouslySetInnerHTML:{__html:html}}:{children:source})}/></pre>
 {save&&/^\s*(?:<!doctype\s+html[^>]*>\s*)?<html[\s>]/i.test(source)&&/<\/html>\s*$/i.test(source)&&<button className="lightSave" onClick={()=>save(source,'html',true)}>Создать страницу и открыть ↗</button>}</div>
})
function Pre({node}){
 const code=node.children[0]
 return <Code source={code.children?.map(n=>n.value).join('')||''} lang={String(code.properties?.className?.[0]||'').replace(/^language-/,'')}/>
}
function safeWebHref(value){
 if(typeof value!=='string'||!/^https?:\/\//i.test(value)||/[\x00-\x20\x7f]/.test(value))return null
 try{const u=new URL(value);return (u.protocol==='https:'||u.protocol==='http:')&&u.hostname?value:null}catch{return null}
}
function Link({href,children}){
 const {link}=useContext(options)
 const local=typeof href==='string'&&!!href&&!!link(href,true),web=local?null:safeWebHref(href)
 if(!local&&!web)return <span>{children}</span>
 return <a href={local?undefined:web} className={local?'pathLink':undefined} role={local?'button':undefined} tabIndex={local?0:undefined} onKeyDown={e=>{if(local&&(e.key==='Enter'||e.key===' ')){e.preventDefault();link(href)}}} onClick={e=>{e.preventDefault();link(href)}} onAuxClick={e=>e.preventDefault()}>{children}</a>
}
function Inline({children}){
 const {link}=useContext(options)
 return typeof children==='string'&&link(children,true)?<code className="pathLink" role="button" tabIndex={0} onKeyDown={e=>{if(e.key==='Enter')link(children)}} onClick={()=>link(children)}>{children}</code>:<code>{children}</code>
}
const tags={pre:Pre,code:Inline,table:Table,a:Link,img:()=>null}
const allowed='p strong em del a code pre h1 h2 h3 h4 h5 h6 blockquote ol ul li hr br table thead tbody tr th td'.split(' ')
const Text=({text})=>{const {link}=useContext(options);return <Streamdown urlTransform={(url,key,node)=>key==='href'?(typeof url==='string'&&url&&link(url,true)?url:safeWebHref(url)||''):defaultUrlTransform(url,key,node)} mode="streaming" controls={false} components={tags} skipHtml allowedElements={allowed} rehypePlugins={empty} className="dialogMarkdown">{text}</Streamdown>}
const parts={Text}
// Markdown code ranges are only used to decide which fragments are escaped.
// Outside a crossed code range, the existing hardened Streamdown parser is used.
function codeRanges(text){
 const spans=[]
 let fence=null,offset=0
 const lines=text.match(/[^\n]*\n|[^\n]+$/g)||[]
 for(const line of lines){
  const found=/^ {0,3}(`{3,}|~{3,})([^\n]*)/.exec(line)
  if(found){
   const run=found[1],suffix=found[2].trim()
   if(!fence&&!(run[0]==='`'&&suffix.includes('`')))fence={from:offset,char:run[0],length:run.length}
   else if(fence&&run[0]===fence.char&&run.length>=fence.length&&!suffix){spans.push({from:fence.from,to:offset+line.length});fence=null}
  }
  offset+=line.length
 }
 if(fence)spans.push({from:fence.from,to:text.length})
 // Inline code: pair equal backtick run lengths outside fenced ranges.
 // Unmatched opener is tentatively escaped if a clarification arrives before its close.
 const inline=[];let cursor=0
 const scan=to=>{
  const chunk=text.slice(cursor,to);let start=cursor
  const blocks=chunk.split(/(\n[ \t]*\n)/)
  for(const source of blocks){
   const runs=[...source.matchAll(/`+/g)]
   for(let i=0;i<runs.length;i++){
    const open=runs[i]
    let slash=0,pos=open.index-1
    while(pos>=0&&source[pos--]==='\\')slash++
    if(slash%2)continue
    let j=i+1
    while(j<runs.length&&runs[j][0].length!==open[0].length)j++
    if(j<runs.length){inline.push({from:start+open.index,to:start+runs[j].index+runs[j][0].length});i=j}
    else {inline.push({from:start+open.index,to:start+source.length});break}
   }
   start+=source.length
  }
 }
 for(const span of spans){scan(span.from);cursor=span.to}
 scan(text.length)
 return [...spans,...inline].sort((a,b)=>a.from-b.from)
}
function crossedCodeRanges(text,cuts){
 return codeRanges(text).filter(range=>cuts.some(c=>c>range.from&&c<range.to))
}
function markdownParts(text,from,to,crossed){
 const result=[];let cursor=from
 for(const range of crossed){
  if(range.to<=cursor||range.from>=to)continue
  const a=Math.max(cursor,range.from),b=Math.min(to,range.to)
  if(a>cursor)result.push({kind:'markdown',from:cursor,text:text.slice(cursor,a)})
  result.push({kind:'literal',from:a,text:text.slice(a,b)});cursor=b
 }
 if(cursor<to)result.push({kind:'markdown',from:cursor,text:text.slice(cursor,to)})
 return result
}

// Inline chronology is derived only from main's persisted assistant text anchors.
export function mergeTurnTimeline(text,history,workRows){
 const steers=steerHistory.steerTimeline(text,history).filter(row=>row.kind==='steer')
 const marks=steers.filter(row=>row.positionKnown).map((row,index)=>({...row,index}))
 for(const row of Array.isArray(workRows)?workRows:[]){
  const a=row?.anchor;if(!a||!Number.isSafeInteger(a.textOffset)||a.textOffset<0||a.textOffset>text.length||!Number.isSafeInteger(a.sequence))continue
  let pos=a.textOffset
  if(pos>0&&pos<text.length&&text.charCodeAt(pos-1)>=0xD800&&text.charCodeAt(pos-1)<=0xDBFF&&text.charCodeAt(pos)>=0xDC00&&text.charCodeAt(pos)<=0xDFFF)pos++
  marks.push({kind:'work',row,position:pos,positionKnown:true,index:a.sequence,at:a.firstAt??row.event.at,id:row.turnId+':'+row.event.type+':'+row.event.itemId})
 }
 marks.sort((a,b)=>a.position-b.position||(a.kind===b.kind?a.index-b.index:(Number.isFinite(a.at)&&Number.isFinite(b.at)?a.at-b.at:0)))
 const out=[];let cursor=0
 const part=to=>{if(to>cursor){out.push({kind:'text',from:cursor,to,text:text.slice(cursor,to)});cursor=to}}
 for(const mark of marks){part(mark.position);out.push(mark)}
 part(text.length)
 return [...out,...steers.filter(row=>!row.positionKnown)]
}
function InlineWork({row,renderCard}){
 const ref=useRef(null)
 useLayoutEffect(()=>{const n=ref.current;if(!n)return;const card=renderCard?.(row);n.replaceChildren(...(card?[card]:[]));return ()=>n.replaceChildren()},[row,renderCard])
 return <div ref={ref} className="lw-inline-event"/>
}
function SteeredText({text,history,workRows,renderCard}){
 const rows=mergeTurnTimeline(text,history,workRows)
 const crossed=crossedCodeRanges(text,rows.filter(row=>row.kind!=='text'&&row.positionKnown).map(row=>row.position))
 return rows.flatMap(row=>row.kind==='work'
  ?<InlineWork key={'work:'+row.id} row={row.row} renderCard={renderCard}/>
  :row.kind==='steer'
  ?<aside className="clarify" key={row.id}><strong>Уточнение{row.positionKnown?'':' · позиция неизвестна'}</strong><div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{row.text}</div>{row.at!=null&&<small>{new Date(row.at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</small>}</aside>
  :markdownParts(text,row.from,row.to,crossed).map(part=>part.kind==='literal'
   ?<div key={'literal:'+part.from} style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{part.text}</div>
   :<Text key={'text:'+part.from} text={part.text}/>))
}
function Response(){return <MessagePrimitive.Parts components={parts}/>}
const messages={AssistantMessage:Response,UserMessage:()=>null}
const convertMessage=m=>m
function Turn({text,phase,opts}){
 const rows=useMemo(()=>[{id:'prompt',role:'user',content:[{type:'text',text:opts.prompt||' '}]},{id:'reply',role:'assistant',content:[{type:'text',text}],status:phase==='running'?{type:'running'}:phase==='done'?{type:'complete',reason:'stop'}:{type:'incomplete',reason:phase==='stop'?'cancelled':'error'}}],[text,phase,opts.prompt])
 const runtime=useExternalStoreRuntime({messages:rows,convertMessage,isRunning:phase==='running',onNew:async()=>{},onCancel:opts.cancel})
 return <AssistantRuntimeProvider runtime={runtime}><ThreadPrimitive.Messages components={messages}/></AssistantRuntimeProvider>
}
// Only local, validated card types can be registered here. Model Markdown never dispatches actions.
const cards=new Map()
function Card({value}){
 const entry=cards.get(value?.type)
 return entry?.validate(value)?entry.render(value):null
}
const roots=new WeakMap()
export function renderTurn(node,text,phase,opts){
 let view=roots.get(node)
 if(!view){view=createRoot(node);roots.set(node,view);node.classList.add('dialogTurn')}
 const draw=()=>view.render(<options.Provider value={opts}>{(opts.steers?.length||opts.liveWorkRows?.length)?<SteeredText text={text} history={opts.steers} workRows={opts.liveWorkRows} renderCard={opts.renderLiveWorkCard}/>:opts.archive?<Text text={text}/>:<Turn text={text} phase={phase} opts={opts}/>}<Card value={opts.card}/></options.Provider>)
 if(phase==='running')draw();else flushSync(draw)
}
export function disposeTurns(host){
 for(const node of host.querySelectorAll('.dialogTurn')){roots.get(node)?.unmount();roots.delete(node)}
}
