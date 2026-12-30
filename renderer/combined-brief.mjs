// Additional deliverables are instructions in the same draft. No implicit tool grants.
const pairs={
 game:{
  'web-dev':'После проверки игры собери страницу с описанием, управлением и ссылкой на запуск.',
  'design-brand':'На основе стиля игры подготовь обложку и значок для страницы проекта.'
 },
 'web-dev':{
  'design-brand':'По содержанию сайта подготовь палитру и типографику, затем примени их к страницам.',
  writing:'На основе структуры сайта напиши заголовки и тексты кнопок, проверь их в макете.'
 },
 analytics:{
  writing:'По проверенным данным составь краткий отчёт с выводами и ограничениями.',
  slides:'Перенеси ключевые показатели в слайды и сверь все числа с исходными данными.'
 },
 research:{
  writing:'По проверенным источникам подготовь статью со ссылками на подтверждения.',
  slides:'Собери основные выводы в презентацию и укажи источники на слайдах.'
 },
 slides:{
  'design-brand':'По теме презентации подготовь общую сетку, палитру и стили заголовков.',
  storytelling:'Из тезисов собери связный сценарий выступления по слайдам.'
 }
}
export const recommendations=id=>Object.entries(Object.hasOwn(pairs,id)?pairs[id]:{})
export function composeBrief(primary,id,choices,label){
 const tasks=[]
 for(const [key] of recommendations(id)){
  const choice=choices?.[key]
  if(!choice?.enabled)continue
  if(!choice.text.trim())throw Error('Добавьте описание для «'+label(key)+'» или снимите выбор.')
  tasks.push((tasks.length+2)+'. '+label(key)+' — '+choice.text.trim())
 }
 if(!tasks.length)return primary
 return ['Общий бриф · '+[label(id),...recommendations(id).filter(([k])=>choices[k]?.enabled).map(([k])=>label(k))].join(' + '),
 'Сначала составь общий план и укажи зависимости. Работай в текущем проекте.',
 '1. '+primary,...tasks,'Сверь результаты между собой и перечисли созданные файлы по каждой задаче.'].join('\n')
}
