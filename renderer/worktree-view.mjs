// Pure confirmation adapters for the existing decision dialog; no DOM injection.
const sha=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i
const tokenPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const valid=p=>p&&sha.test(p.head||'')&&tokenPattern.test(p.token||'')&&typeof p.root==='string'&&typeof p.branch==='string'
export function branchDecision(preview){
 if(!valid(preview)||typeof preview.dirty!=='boolean')throw Error('Не удалось проверить исходную ветку Git.')
 const title='Параллельная работа в отдельной копии'
 const counts=preview.dirty?'⚠ Незакоммиченные правки: '+Number(preview.tracked||0)+', новые файлы/папки: '+Number(preview.untracked||0)+'. Они останутся только в исходном проекте. Это не снимок текущей папки.':'Рабочая папка чистая.'
 return {title,message:[preview.root,'Ветка: '+preview.branch,'HEAD: '+preview.head,counts,'Создаётся отдельная рабочая папка из этого коммита. Игнорируемые файлы, локальные зависимости, LFS и подмодули не скачиваются и не копируются. Рабочие файлы исходного проекта не меняются; Git регистрирует отдельную ветку.'].join('\n\n'),accept:preview.dirty?'Понимаю, создать из HEAD':'Создать отдельную копию',tone:'normal'}
}
export async function confirmBranch(preview,decide){
 const d=branchDecision(preview)
 if(!await decide(d.title,d.message,d.accept,d.tone))return null
 return {worktreeToken:preview.token,worktreeConfirmed:true,worktreeAcceptDirty:preview.dirty===true}
}
export function mergeDecision(p){
 if(!p?.canMerge||!p.source||!p.copy||!sha.test(p.source.head||'')||!sha.test(p.copy.head||'')||!tokenPattern.test(p.token||''))return null
 return {title:'Влить коммиты в исходную ветку?',message:[p.source.root,'Ветка: '+p.source.branch,'До: '+p.source.head,'После: '+p.copy.head,'Коммитов: '+Number(p.commits||0),String(p.diff||'').slice(0,12000),'Только fast-forward без автоматического коммита, stash или удаления рабочей копии.'].join('\n\n'),accept:'Подтверждаю слияние',tone:'normal'}
}
export async function confirmMerge(preview,decide){
 const d=mergeDecision(preview)
 if(!d||!await decide(d.title,d.message,d.accept,d.tone))return null
 return {token:preview.token,confirmed:true}
}
