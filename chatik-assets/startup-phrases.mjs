export const phrases=Object.freeze([
 'Собираю окружение…',
 'Придумываю идеи…',
 'Вайб-кодю…',
 'Ищу пару для скобки…',
 'Грею пиксели…',
 'Разминаю нейроны…',
 'Завариваю крепкий код…',
 'Настраиваю антенну на идеи…',
 'Догоняю курсор…',
 'Распутываю клубок мыслей…',
 'Подбираю имя переменной…',
 'Уговариваю баг стать фичей…',
 'Собираю звёзды в массив…',
 'Проверяю связь с музой…',
 'Подкручиваю гравитацию…',
 'Репетирую «Эврика!»…',
 'Ровняю отступы на глаз…',
 'Делю печенье на байты…',
 'Заряжаю батарейку идей…',
 'Считаю до нуля…',
 'Ловлю мысль за хвост…',
 'Подсвечиваю путь курсору…',
 'Примеряю шляпу архитектора…',
 'Ищу баг с фонариком…',
 'Настраиваю цвет настроения…',
 'Устраиваю перекличку точек…',
 'Пишу план на салфетке…',
 'Дую на горячие клавиши…',
 'Раскладываю хаос по папкам…',
 'Вывожу пиксели на орбиту…',
 'Вспоминаю, где тут «любой ключ»…',
 'Приручаю дикий CSS…',
 'Ставлю чайник на паузу…',
 'Прокладываю путь к «Ага!»…',
 'Пускаю волну по экрану…',
 'Проверяю, на месте ли Ctrl+Z…',
 'Ищу начало бесконечного цикла…',
 'Включаю режим «А что, если…»',
 'Учу курсор подмигивать…',
 'Собираю мысли в один коммит…',
 'Проверяю прогноз вдохновения…',
 'Зажигаю звёзды по одной…',
 'Мирю табы с пробелами…',
 'Добавляю щепотку магии…',
 'Выстраиваю биты в очередь…',
 'Разогреваю воображение…',
 'Ловлю попутный вайб…',
 'Оставляю место для сюрприза…'
])

// Only indices are stored. A new shuffle cannot start on the last line shown.
export function phraseDeck(storage,random=Math.random){
 const key='chatik.startup.phrases.v1'
 let remaining=[],last=-1
 const valid=i=>Number.isInteger(i)&&i>=0&&i<phrases.length
 try{
  const saved=JSON.parse(storage?.getItem(key))
  if(valid(saved?.last)&&Array.isArray(saved.remaining)&&saved.remaining.every(valid)
   &&new Set([...saved.remaining,saved.last]).size===saved.remaining.length+1){
   remaining=saved.remaining;last=saved.last
  }
 }catch{}
 return ()=>{
  if(!remaining.length){
   remaining=phrases.map((_,i)=>i)
   for(let i=remaining.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1))
    ;[remaining[i],remaining[j]]=[remaining[j],remaining[i]]
   }
   if(remaining.at(-1)===last)remaining.push(remaining.shift())
  }
  last=remaining.pop()
  try{storage?.setItem(key,JSON.stringify({remaining,last}))}catch{}
  return phrases[last]
 }
}
