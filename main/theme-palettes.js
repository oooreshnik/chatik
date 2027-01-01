'use strict'
// One canonical, finite palette registry shared by renderer and preferences IPC.
// Old light/dark IDs and default stored representation remain unchanged.
const raw=[
 ['dark','Тёмная Чатик','dark','Фирменная бирюза','#1b1c1f','#151619','#25262a','#303136','#393b41','#f3f3f5','#b1b3bc','#81dec3','#233e39'],
 ['midnight','Полуночная','dark','Глубокий синий','#101827','#101522','#1c2639','#26344b','#354661','#eef3ff','#a9b9cf','#94bfff','#2a3c56'],
 ['graphite','Графит','dark','Спокойный монохром','#17191b','#111315','#212427','#303439','#40454a','#f3f5f7','#b4bac2','#f2f4f6','#383c40'],
 ['aubergine','Баклажан','dark','Мягкий фиолетовый','#201928','#18131f','#2a2134','#3b2e49','#4c3b5f','#f7efff','#c0afcf','#daabff','#513966'],
 ['ocean','Океан','dark','Насыщенная морская','#071c30','#071725','#112c43','#1c3a52','#36536c','#f0f8ff','#b0c9d8','#7bd8ff','#1a4059'],
 ['forest','Лес','dark','Тихий зелёный','#10231c','#0c1a14','#1b3227','#28483a','#3e5a4b','#eef9ef','#b4cbbb','#9ae3a7','#264c36'],
 ['ember','Уголь и янтарь','dark','Тёплый кинематограф','#251b14','#1c1510','#39291e','#49382b','#665141','#fff2e4','#d6bfa9','#ffc17d','#4e3620'],
 ['rose','Розовый неон','dark','Тёплая фуксия','#20151d','#180f16','#32212f','#493047','#624858','#fff1f8','#d7bacc','#ffa7d4','#502e45'],
 ['light','Светлая Чатик','light','Фирменная светлая','#faf9f7','#f1efeb','#ffffff','#e9e6e2','#dad7d3','#242528','#615f5c','#006e5b','#d7efe6'],
 ['paper','Бумага','light','Чистая нейтральная','#f5f4f0','#e9e7e1','#ffffff','#eeece6','#d1d0ca','#202629','#536069','#225f62','#dceee9'],
 ['ice','Лёд','light','Прохладный бело-синий','#eff6fa','#e3edf4','#fdfefe','#e2f0f8','#c5d8e4','#173148','#4f6779','#175a8d','#d5e9fb'],
 ['sage','Шалфей','light','Мягкий зелёный','#f0f5ed','#e3ebdf','#fbfdf9','#e3efdf','#c7d7c6','#203b2e','#51695b','#296846','#d4e9d8'],
 ['lavender','Лаванда','light','Воздушный сиреневый','#f5f2fa','#ebe5f5','#fffcff','#eee6f9','#d8cde7','#312b45','#675a7a','#6841a6','#e9ddfa']
]
const palettes=Object.freeze(raw.map(([id,label,tone,description,base,side,card,soft,line,ink,muted,accent,tint])=>Object.freeze({id,label,tone,description,base,side,card,soft,line,ink,muted,accent,tint})))
function themePreference(id){const p=palettes.find(x=>x.id===id);return p?{theme:p.tone,themeVariant:id==='light'||id==='dark'?'default':id}:null}
function normalizeThemePreference(theme,variant){const tone=theme==='light'?'light':'dark',p=palettes.find(x=>x.id===variant&&x.tone===tone);return {theme:tone,themeVariant:p&&p.id!==tone?p.id:'default'}}
function themeChoice(theme,variant){const v=normalizeThemePreference(theme,variant);return v.themeVariant==='default'?v.theme:v.themeVariant}
module.exports={palettes,themePreference,normalizeThemePreference,themeChoice}
