// Product branding is an entitlement label, never a provider/model or profile name.
import './plan-brand.css'
export function syncPlanBrand(node,plan){
 if(!node)return '';
 const verified=plan==='light'?'light':plan==='pro'?'pro':'unknown';
 const title=verified==='light'?'Чатик GPT Лайт':'Чатик GPT';
 node.textContent=title;node.title=title;node.setAttribute('aria-label',title);
 node.dataset.plan=verified;
 return title;
}

// Plan-specific settings presentation. Backend authorization remains unchanged.
// Hide Pro-only UI in Lite rather than presenting unusable controls or copying
// permissions from a different profile.
const originals=new WeakMap()
function textFor(node,light,value){
 if(!node)return;
 if(!originals.has(node))originals.set(node,node.textContent)
 node.textContent=light?value:originals.get(node)
}
function liteOnlyLabel(tab,light,value){
 if(!tab)return;
 const t=[...tab.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());
 if(t)textFor(t,light,value)
}
export function syncPlanSettings(dialog,plan,{modelLabel='',modelCaption=''}={}){
 if(!dialog)return;
 const light=plan==='light';dialog.dataset.plan=light?'light':plan==='pro'?'pro':'unknown';
 const q=s=>dialog.querySelector(s),option=id=>q('#'+id)?.closest('.settings-option')
 for(const id of ['settingsModels','settingsLimits','settingsCompletionSound'])option(id)?.setAttribute('data-lite-allowed','');
 const login=q('#login')?.parentElement,loginHint=login?.nextElementSibling;
 for(const n of [login,loginHint,q('#codexCard'),q('#workProfilesOption'),q('#ssh')?.closest('details'),q('#localGuide'),q('#proxySettings')])n?.setAttribute('data-lite-pro-only','')
 const model=option('settingsModels'),limits=option('settingsLimits');
 textFor(model?.querySelector('strong'),light,'Модель Чатик GPT Лайт')
 textFor(limits?.querySelector('strong'),light,'Лимиты Чатик GPT Лайт')
 textFor(limits?.querySelector('small'),light,'Фактические данные тарифа, когда сервер их предоставляет.')
 textFor(q('#settingsLimits'),light,'Лимиты и стоимость')
 if(light&&q('#settingsModelValue'))q('#settingsModelValue').textContent=[modelLabel,modelCaption].filter(Boolean).join(' · ')||'Выберите доступную модель в чате.'
 textFor(q('#settingsVoicePane h3'),light,'Звуки')
 liteOnlyLabel(q('[data-settings-tab=voice]'),light,'Звуки')
 const editor=option('settingsFiles')
 textFor(editor?.querySelector('small'),light,'HTML, Markdown и текстовые файлы. Локальное превью без внешней сети.')
 textFor(q('#settingsAbout .settings-option small'),light,'История и выбранные файлы доступны в рамках текущего аккаунта. Рабочие ответы обрабатываются сервером Чатика.')
 const about=[...dialog.querySelectorAll('#settingsAbout .settings-note li')]
 textFor(about[0],light,'Ответы и текстовые результаты в Чатик GPT Лайт.')
 textFor(about[1],light,'Доступные модели и лимиты зависят от тарифа.')
}
