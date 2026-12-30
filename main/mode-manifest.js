'use strict'
// Chatik 2.0 local, versioned mode/provider manifest. This is a deterministic
// recommendation, never authorizes or invokes a provider, tool, or future mode.
const catalog=require('./mode-catalog')
const CONTRACT=1
const phrases={
 code:[/(?:созда|сдела|исправ|напиш|разработ|почин|обнов).{0,30}(?:код|сайт|скрипт|приложени|репозитори|баг)/iu,/\b(?:debug|implement|fix bug|build website)\b/i],
 game:[/(?:созда|сдела|разработ|придум|напиш).{0,30}(?:игр[уыае]|игров)/iu,/(?:godot|unreal engine|unity)\b/i],
 slides:[/(?:созда|сдела|подготов|оформ|собер).{0,30}(?:презентац|слайд)/iu,/(?:powerpoint|pptx|slides deck)\b/i],
 neurooffice:[/(?:нейроофис|neurooffice)/iu,/(?:созда|сдела|подготов).{0,30}(?:серию нейроофиса|эпизод нейроофиса)/iu],
 travel:[/(?:сплан|организ|состав|подбери).{0,30}(?:поездк|путешеств|маршрут)/iu,/(?:поездк|путешеств).{0,30}(?:байкал|отпуск)/iu],
}
function normalize(s){return String(s??'').normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е')}
function tokens(s){return normalize(s).match(/[\p{L}\p{N}]+/gu)||[]}
function providerCapabilities(input={}){
 const yes=(v)=>v===true?'confirmed':v===false?'unavailable':'unknown'
 return {schemaVersion:CONTRACT,providers:[
 {id:'codex',state:yes(input.codex),transport:'existing-codex-cli',subagents:input.codexSubagents===true?'confirmed':'unknown'},
 {id:'claude',state:yes(input.claude),transport:'existing-claude-cli',subagents:input.claudeSubagents===true?'confirmed':'unknown'},
 {id:'lite',state:yes(input.lite),transport:'existing-lite-api',subagents:'unavailable'},
 {id:'antigravity',state:'planned',transport:'unverified-acp',subagents:'unknown'}
 ]}
}
function modeManifest({neuroofficeEnabled=false,capabilities={}}={}){
 const data=catalog.publicCatalog({neuroofficeEnabled:neuroofficeEnabled===true})
 return {schemaVersion:CONTRACT,version:data.version,catalogVersion:data.version,defaultId:data.defaultId,categories:data.categories,
  modes:data.modes.map(m=>({...m,execution:m.selectable&&m.kind==='integrated'?'existing-mode':'planned-card',routing:m.selectable&&m.kind==='integrated'?'explicit-selection':'informational'})),
  providerCapabilities:providerCapabilities(capabilities)}
}
const {registry}=require('./workshops')
function suggest({text,currentMode='code',neuroofficeEnabled=false}={}){
 if(typeof text!=='string'||text.trim().length<3)return []
 const draft=normalize(text.slice(0,2000)).trim()
 const best=new Map()
 // Split independent requests, not a deliverable and its topic. Negation applies
 // to the current clause only. No classification call, guessing tool access or execution.
 const verbs='(?:сделай|подготовь|создай|спланируй|напиши|подбери|разработай|найди|автоматизируй|собери|помоги|create|build|make|plan|write|find|prepare)'
 const clauses=draft.split(new RegExp('[;\\n]|[.!?]\\s+|(?:,\\s*|\\s+)(?:и|затем|а еще|а|но|and|then|but)\\s+(?='+verbs+')','u'))
 for(const clause of clauses){
  if(/^\s*(?:не надо|не нужно|не делай|не создавай|не хочу|не открывай|не пиши|не разрабатывай|do not|don.t|no need to)/u.test(clause))continue
  const words=new Set(tokens(clause))
  // Match a requested output, rather than a topic mentioned after it.
  const product=/(?:сдела|созда|собер|разработ|напи[шс]|нуж[ен]|хочу|подготов|спланир|подбер|найди|create|build|make|prepare|plan|write|find)[^.!?]{0,40}?(сайт|лендинг|презентаци|веб-страниц|мобильн[^.!?]{0,7}прилож|игру|поездк|путешеств|статью|ролик|сценарий|website|web\s+site|landing\s+page|mobile\s+app|game|slides|presentation|trip|itinerary|article|video|script)/u.exec(clause)?.[1]
  let primary=null
  if(product){
   if(/сайт|лендинг|веб-страниц|website|web\s+site|landing/u.test(product))primary='web-dev'
   else if(/игру|game/u.test(product))primary='game'
   else if(/мобильн|mobile\s+app/u.test(product))primary='mobile-dev'
   else if(/презентаци|slides|presentation/u.test(product))primary='slides'
   else if(/поездк|путешеств|trip|itinerary/u.test(product))primary='travel'
   else if(/статью|article/u.test(product))primary='writing'
   else if(/сценарий|script/u.test(product))primary='storytelling'
   else if(/ролик|video/u.test(product))primary=/(?:shorts|reels|вертикальн|шортс)/u.test(clause)?'shorts':'video-edit'
  }
  for(const m of catalog.MODES){
   if(!catalog.isSelectableMode(m.id,{neuroofficeEnabled}))continue
   const w=registry[m.id]
   const strong=w.match.test(clause)
   const hits=m.keywords.filter(k=>{const parts=tokens(k);return parts.length&&parts.every(x=>words.has(x))})
   const score=primary===m.id?12:strong?7:Math.min(3,hits.length)
   if(score<2||(best.get(m.id)?.score||0)>=score)continue
   best.set(m.id,{m,score,w})
  }
 }
 const ranked=[...best.values()].sort((a,b)=>b.score-a.score)
 if(!ranked.length)return []
 const tied=ranked.filter(x=>x.score===ranked[0].score)
 if(tied.length===1&&tied[0].m.id===currentMode)return []
 return tied.slice(0,3).map(({m,w,score})=>({
  schemaVersion:CONTRACT,modeId:m.id,label:m.label,selectable:true,state:'available',confidence:score>=7?'high':'suggestion',
  reason:m.purpose+' Результат — '+w.output.toLocaleLowerCase('ru')+'.',tools:w.tools.slice()
 }))
}
function recommendMode(query){const out=suggest(query);return out.length===1?out[0]:null}
module.exports={CONTRACT,modeManifest,providerCapabilities,recommendMode,suggest}
