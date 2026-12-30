import {mascotMark,normalizeIdentity,profileTokens} from './profile-identity.mjs'
import {animateProfileMascot} from './profile-mascot-motion.mjs'
let stopHero=()=>{}
let activeIdentity=null,activeProfileName=''
function identityOrNull(profile){try{return normalizeIdentity(profile?.identity,{legacy:true})}catch{return null}}
export function decorateProfileSpeaker(host){
 host?.querySelectorAll('.pi-agent-mark').forEach(mark=>mark.remove())
}
export function renderProfilePresentation(profile){
 stopHero();stopHero=()=>{}
 const identity=identityOrNull(profile),prev=activeIdentity
 activeIdentity=identity;activeProfileName=typeof profile?.name==='string'?profile.name:''
 const body=document.body,brand=document.querySelector('#rail .brand'),mark=brand?.querySelector('.mark'),hero=document.querySelector('#welcome .horizon')
 mark?.querySelector('.pi-profile-mark')?.remove();hero?.querySelector('.pi-profile-hero')?.remove();brand?.querySelector('.pi-profile-label')?.remove()
 delete body.dataset.profileCustom;body.style.removeProperty('--profile-accent')
 if(identity){
  body.dataset.profileCustom=identity.mascot;body.style.setProperty('--profile-accent',profileTokens({...identity,theme:body.dataset.theme==='light'?'light':'dark'}).accent)
  if(mark){const visual=mascotMark(identity,{size:30});visual.classList.add('pi-profile-mark');mark.append(visual)}
  if(hero){const visual=mascotMark(identity,{size:180});visual.classList.add('pi-profile-hero');hero.append(visual);if(typeof IntersectionObserver==='function'){let stop=()=>{},running=false;const observer=new IntersectionObserver(entries=>{const visible=entries.some(x=>x.isIntersecting&&x.intersectionRatio>.15);if(visible===running)return;running=visible;if(visible)stop=animateProfileMascot(visual,identity.mascot,profileTokens(identity).accent);else{stop();stop=()=>{}}},{threshold:[0,.16]});observer.observe(visual);stopHero=()=>{observer.disconnect();stop()}}}
  if(brand){brand.title='Профиль: '+activeProfileName} 
 }else if(brand&&prev){brand.removeAttribute('title')}
 document.querySelectorAll('#messages .mode-speaker').forEach(decorateProfileSpeaker)
}
