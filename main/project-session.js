'use strict'
// NestDesk project lifecycle. Trusted main process supplies the runtime adapter.
// No host shell, local paths, provider credentials or automatic fallback here.
// The adapter retains the private volume when detaching a project.
function createProjectSession(runtime) {
 const providers = new Set(['claude','codex'])
 const targets = new Set([...providers,'terminal','preview','editor'])
 let current = null, switching = false, writing = false
 const assertCurrent = ticket => {
  if (switching || !current || current.ticket !== ticket || current.failed)
   throw Error('Откройте проект заново')
 }
 async function detach() {
  if (!current) return
  current.failed = true
  await current.guest.detach()
  current = null
 }
 async function change(id) {
  if (switching || writing) throw Error('Дождитесь завершения операции')
  if (id !== null && (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)))
   throw Error('Проверьте идентификатор проекта')
  if (current && !current.failed && current.ticket.id === id) return current.ticket
  switching = true
  try {
   await detach()
   if (id === null) return
   const guest = await runtime.attach(id)
   if (!guest) throw Error('Среда проекта недоступна')
   const ticket = Object.freeze({id})
   current = {ticket, guest, failed:true, provider:'claude'}
   if (guest?.projectId !== id || typeof guest.detach !== 'function' ||
       typeof guest.perform !== 'function' || typeof guest.ready !== 'function' || await guest.ready() !== true) {
    throw Error('Среда проекта недоступна')
   }
   current.failed = false
   return ticket
  } finally { switching = false }
 }
 function select(ticket, provider) {
  assertCurrent(ticket)
  if (writing || !providers.has(provider)) throw Error('Смена помощника недоступна')
  current.provider = provider
 }
 async function run(ticket, target, request) {
  assertCurrent(ticket)
  if (writing) throw Error('В проекте уже выполняется задача')
  if (!targets.has(target) || (providers.has(target) && current.provider !== target))
   throw Error('Неверный исполнитель')
  writing = true
  try {
   if (await current.guest.ready() !== true) throw Error('Связь со средой потеряна')
   // The adapter routes by target, never by fields in the request body.
   // Return only after a finite operation finishes or the guest acknowledges cancellation.
   return await current.guest.perform(target,request)
  } catch (error) {
   current.failed = true
   throw error
  } finally { writing = false }
 }
 return Object.freeze({open:id=>change(id ?? ''), close:()=>change(null), select, run})
}
module.exports = {createProjectSession}

