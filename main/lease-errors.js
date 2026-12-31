'use strict'
// Only these public reasons may cross the command broker. Never include a path,
// exception text, profile identifiers, or the native helper's output.
const reasons=Object.freeze({
 'lease-bootstrap':'Не удалось подготовить защищённый реестр проектов. Проверьте права на папку данных Чатика и доступность DPAPI для этого пользователя Windows.',
 'lease-authorization':'Не удалось подтвердить доступ к профилю. Проверьте вход в Чатик и выбранный профиль.',
 'lease-root':'Не удалось проверить путь к проекту. Откройте исходную папку проекта без ссылок и перенаправлений.',
 'root-overlap':'Папка проекта, её родительская или вложенная папка уже занята. Завершите задачу в другом окне или выберите отдельную папку.',
 'lease-lock':'Реестр проектов занят. После сбоя блокировка могла сохраниться. Проверьте активные задачи перед повтором.',
 'lease-uncertain':'Не удалось подтвердить состояние блокировок проектов. Запуск остановлен. Проверьте реестр и незавершённые задачи.',
 'lease-unavailable':'Защищённый реестр проектов недоступен. Запуск остановлен.'
})
function leaseError(reason){
 const code=['root-overlap','lease-lock'].includes(reason)?'ROOT_OVERLAP':'LEASE_UNAVAILABLE'
 return Object.assign(Error(reasons[reason]),{code,reason})
}
function publicReason(error){
 if(Object.hasOwn(reasons,error?.reason))return error.reason
 if(error?.code==='ROOT_OVERLAP')return 'root-overlap'
 if(error?.code==='LEASE_UNAVAILABLE')return 'lease-unavailable'
}
module.exports={reasons,leaseError,publicReason}
