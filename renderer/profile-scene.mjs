// Original landscape, generated once per wizard. All colours follow the draft identity.
const ns='http://www.w3.org/2000/svg'
function shape(parent,kind,attrs){
 const node=document.createElementNS(ns,kind)
 for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value)
 parent.append(node)
 return node
}
export function scene(){
 const svg=document.createElementNS(ns,'svg')
 svg.classList.add('pw-vista')
 svg.setAttribute('viewBox','0 0 400 680')
 svg.setAttribute('preserveAspectRatio','none')
 svg.setAttribute('aria-hidden','true')
 let seed=127
 const random=()=>((seed=seed*16807%2147483647)/2147483647)
 const stars=shape(svg,'g',{fill:'white'})
 for(let i=0;i<145;i++)shape(stars,'circle',{cx:random()*400,cy:random()*403,r:random()*.95+.22,opacity:.18+random()*.66})
 for(const [x,y,k] of [[74,216,1],[310,145,.65],[303,315,1.3],[116,121,.68],[56,335,.54],[346,235,.42]]){
  shape(stars,'path',{d:'M0 -9 Q.7 -1 6 0 Q.7 1 0 9 Q-.7 1 -6 0 Q-.7 -1 0 -9',transform:'translate('+x+' '+y+') scale('+k+')'})
 }
 shape(svg,'path',{d:'M208 109L318 53M70 280l-64 32',stroke:'white',opacity:'.26'})
 const ridge=(d,fill)=>shape(svg,'path',{d:d+'V682H0Z',fill})
 ridge('M0 367L54 397L82 389L118 415L146 411L175 426L208 415L250 436L290 407L326 413L400 356','var(--far)')
 ridge('M0 397L68 423L114 429L184 450L216 448L295 430L356 388L400 377','var(--mid)')
 ridge('M0 451H400','var(--lake)')
 const waves=shape(svg,'g',{stroke:'var(--sky)', 'stroke-linecap':'round'})
 for(let i=0;i<155;i++){
  const y=random()*103,x=200+(random()-.5)*(y*2+32)
  shape(waves,'path',{d:'M'+x+' '+(y+452)+'h'+random()*25,opacity:random()*.58*(1-y/110)})
 }
 ridge('M0 422Q65 426 137 464L0 473V495L135 488L246 530L400 524','var(--near)')
 ridge('M0 552Q62 549 179 514T267 492L215 479L314 465L279 459L400 417','var(--ground)')
 const trees=shape(svg,'g',{fill:'var(--ground)'})
 for(let i=0;i<68;i++){
  const x=298+random()*108,h=random()*40*(x-286)/100
  shape(trees,'path',{d:'M-5 0L-2 -8H-4L0 -26L4 -8H2L5 0Z',transform:'translate('+x+' '+(466-(x-298)*.34)+') scale('+h/26+')'})
 }
 return svg
}
