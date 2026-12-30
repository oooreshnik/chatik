import {orbit} from './orbit.mjs'
import lottie from './node_modules/lottie-web/build/player/lottie_light.js'
import data from './robot.json'
import './node_modules/@fontsource-variable/nunito/wght.css'
const el=document.querySelector('#welcome .horizon')
el.replaceChildren()
const anim=lottie.loadAnimation({container:el,renderer:'svg',animationData:orbit(structuredClone(data)),loop:true,autoplay:false})
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
let visible=false
function sync(){if(visible&&!document.hidden&&!reduced.matches)anim.play();else anim.pause()}
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()}).observe(el)
document.addEventListener('visibilitychange',sync)
reduced.addEventListener('change',sync)


