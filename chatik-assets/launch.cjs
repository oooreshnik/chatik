'use strict'
// Original vector rig for the launch screen. Run node chatik-assets/launch.cjs
// to export a standalone, seamless six-second Bodymovin composition.
const fs = require('node:fs')
const path = require('node:path')
const fps = 120
const duration = 6 * fps
const ink = '001420', aqua = '5effdf', ice = 'e4fff9'
const still = k => ({a:0, k})
const prop = v => v?.a != null ? v : still(v)
const rgb = hex => hex.match(/../g).map(pair => parseInt(pair,16)/255)
function track(keys, linear = false) {
  return {a:1,k:keys.map(([time,...s]) => ({
    t:Math.round(time * fps),s,
    o:{x:[.33],y:[linear ? .33 : 0]},i:{x:[.66],y:[linear ? .66 : 1]}
  }))}
}
const rotate = (...keys) => track(keys)
const zoom = (...keys) => track(keys.map(([t,x,y=x]) => [t,x,y]))
function transform({at=[0,0],pivot=[0,0],size=[100,100],angle=0,alpha=100}={}) {
  return {ty:'tr',p:prop(at),a:still(pivot),s:prop(size),r:prop(angle),o:prop(alpha),sk:still(0),sa:still(0)}
}
function group(name,parts,pose) {
  return {ty:'gr',nm:name,cl:'ch-'+name,it:[...parts.reverse(),transform(pose)]}
}
function shape(points,closed) {
  const v=[], i=[], o=[]
  for(const p of points){
    const curved=p.length===6
    const [x,y]=p.slice(-2)
    if(curved)o[o.length-1]=[p[0]-v.at(-1)[0],p[1]-v.at(-1)[1]]
    v.push([x,y])
    i.push(curved?[p[2]-x,p[3]-y]:[0,0])
    o.push([0,0])
  }
  return {ty:'sh',ks:still({v,i,o,c:closed})}
}
function gradient(from,to,colors,radial=false,fade=false){
  const stops=colors.flatMap((color,i)=>[i/(colors.length-1),...rgb(color)])
  if(fade)stops.push(0,1,.28,.53,.64,.14,1,0)
  return {ty:'gf',t:radial?2:1,s:still(from),e:still(to),h:still(0),a:still(0),r:1,
    g:{p:colors.length,k:still(stops)}}
}
const grad=(x,y,X,Y,...colors)=>gradient([x,y],[X,Y],colors)
const pearl=(x,y,r,...colors)=>gradient([x,y],[x+r,y],colors,true)
function paint(geometry,color,width=0,stroke=ink,opacity=100){
  const it=[geometry]
  if(width)it.push({ty:'st',c:still(rgb(stroke)),o:still(opacity),w:still(width),lc:2,lj:2})
  if(color)it.push(typeof color==='string'?{ty:'fl',c:still(rgb(color)),o:still(opacity),r:1}:{...color,o:still(opacity)})
  return {ty:'gr',it:[...it,transform()]}
}
const pathFill=(points,...style)=>paint(shape(points,true),...style)
const line=(points,color,width,op)=>paint(shape(points,false),null,width,color,op)
const oval=(x,y,r,h,...style)=>paint({ty:'el',p:still([x,y]),s:still([r*2,h*2]),d:1},...style)
function glow(x,y,r,color,opacity=66){
  return oval(x,y,r,r,gradient([x,y],[x+r,y],[color,color],true,true),0,ink,opacity)
}
function diamond(r,c){
  const k=.16*r
  return pathFill([[0,-r],[k,-k,k,-k,r,0],[k,k,k,k,0,r],[-k,k,-k,k,-r,0],[-k,-k,-k,-k,0,-r]],c)
}
function flicker(x,y,r,c,t){
  return group('shine',[glow(0,0,r*2,c,34),diamond(r,c)], {
    at:[x,y],size:zoom([0,65],[t-.38,34],[t,121],[t+.51,60],[6,65]),
    angle:rotate([0,-6],[t-.35,0],[t+.4,90],[6,84])
  })
}
function orbit(x,y,w,h,angle,phase,color){
  const point=theta=>[w*Math.cos(theta),h*Math.sin(theta)]
  const dots=[]
  for(let i=0;i<4;i++){
    const keys=Array.from({length:41},(_,j)=>[j*.15,...point(phase+j*Math.PI/20-i*.044)])
    const r=[3.6,2.4,1.65,1][i]
    dots.push(group('meteor',[glow(0,0,r*4,color,68),oval(0,0,r,r,i?color:ice)],{at:track(keys,true)}))
  }
  return group('orbit',[oval(0,0,w,h,null,1.1,color,28),
    line([[-w,0],[-w,-h*.55,-w*.55,-h,0,-h]],color,2,53), ...dots],{at:[x,y],angle})
}
function saturn(){
  return group('planet',[
    glow(0,0,66,'937bff',40),
    oval(0,0,52,10,null,5,'61409a'),
    oval(0,0,32,32,pearl(-14,-18,53,'ffecbc','ffa486','fc6561','942c6a','562659'),3,'271443'),
    line([[-23,-8],[-15,-16,11,-19,26,-13]],'fff7d1',4,53),
    pathFill([[-29,7],[-12,0,14,0,30,6],[32,-4],[14,-12,-15,-11,-31,-2]],'ffc697',0,ink,47),
    line([[-45,-5],[-72,14,-4,12,23,9],[56,7,58,0,44,-5]],'a989ff',6),
    line([[-43,-5],[-77,12,12,14,44,5]],'f2cbff',2.2),
    oval(-9,-24,5,2,'fff8e4')
  ],{at:track([[0,94,121],[3,92,112],[6,94,121]]),size:[79,79],angle:rotate([0,-26],[3,-17],[6,-26])})
}
const cosmos=group('cosmos',[
  orbit(301,248,268,113,-17,.45,'32dfd3'),
  orbit(301,251,240,153,16,3.8,'708edd'),
  saturn(),
  group('moon',[glow(0,0,29,'81e6ff'),oval(0,0,12,12,pearl(-5,-6,19,'e2fffd','4cd6da','077393','303584'),1.8,'122947'),
    oval(-4,-6,2.6,2,'fcffff')],{at:track([[0,481,365],[3,489,358],[6,481,365]])}),
  ...[[141,184,9,'ffe2a1',.8],[413,75,15,'fff3c9',1.75],[548,130,10,'5bffdc',3.3],[155,357,12,'ff995e',2.4],
      [205,80,7,'6dfcf6',4.6],[69,307,7,'a1a1ff',1.2],[394,391,6,'7affdf',4.9],[454,124,5,'ff9759',4],
      [537,297,6,'fff5bc',5.38],[117,216,4,'fff5bc',2.9]].map(p=>flicker(...p))
])
const pool=group('pool',[
  group('aura',[glow(0,0,169,'16d7c6',80),glow(0,0,108,'4dffca',90)],{size:[100,13]}),
  oval(0,0,116,8,grad(-116,0,116,0,'084d65','33bcac','9affd5','34c5b7','084d65'),0,ink,86),
  oval(0,0,139,14,null,1,'4eddd3',50),
  oval(0,0,84,5,grad(-84,0,84,0,'15949a','9affdb','39d5b6'),0,ink,77)
],{at:[300,425],size:zoom([0,98],[1.5,83],[3,103],[4.5,84],[6,98])})


// The cape moves in three waves, with its fastening fixed at the collar.
function capePath(points,shade,width=0) {
  function pose(a,b) {
    return shape(points.map(p=>p.map((v,i)=>{
      const x=p[i-i%2], weight=Math.max(0,Math.min(1,(-x-37)/190))
      return i%2 ? v+weight*(a+Math.sin((x+227)*.036)*b) : v-.29*weight*b
    })),true).ks.k
  }
  const waves=[[0,0,9],[.58,-13,-5],[1.28,5,-12],[2,12,10],[2.5,-4,12],[3,0,9],
    [3.58,-13,-5],[4.28,5,-12],[5,12,10],[5.5,-4,12],[6,0,9]]
  const path={ty:'sh',ks:{a:1,k:waves.map(([t,a,b])=>({t:t*fps,s:[pose(a,b)],o:{x:[.36],y:[0]},i:{x:[.62],y:[1]}}))}}
  return paint(path,shade,width)
}
const cape=group('cape',[
  capePath([[30,51],[-76,19,-115,144,-220,103],[-227,101,-231,106,-225,114],[-206,143,-183,161,-163,159],[-150,160,-147,166,-150,182],[-147,190,-120,182,-95,174],[-46,154,3,121,30,51]],
    grad(-128,74,-83,164,'ffac60','ff6d39','ff3740','ae1643','520e3e'),6),
  capePath([[-40,65],[-101,90,-147,144,-221,109],[-151,172,-88,102,-40,65]],'ff984e'),
  capePath([[-42,85],[-100,151,-145,157,-163,154],[-149,157,-144,164,-147,174],[-105,146,-82,139,-42,85]],'9c1840'),
  capePath([[-148,182],[-105,169,-67,151,-29,110],[-86,151,-114,188,-148,182]],'ff8e4a'),
  capePath([[-77,82],[-140,135,-181,124,-214,111],[-157,128,-129,107,-77,82]],'ffce84')
],{angle:rotate([0,-3],[1.5,4],[3,-3],[4.5,4],[6,-3])})

function arm(side,front=false){
  const curve=side<0 ? [[-49,77],[-91,111,-133,95,-158,47]] : [[50,76],[82,122,126,126,148,91]]
  return group((front?'front':'arm')+(side<0?'Left':'Right'),[
    line(curve,ink,29),line(curve,'007d85',19),line(curve,'22d7bd',15),line(curve,'81ffe0',4,65)
  ],{alpha:front?0:100})
}
function glove(side){
  const pieces=[
    oval(0,22,18,14,'093747',4),
    oval(0,21,17,8,grad(-16,21,17,21,'ef532b','ffcd64','ff7333'),3),
    pathFill([[-24,4],[-29,-2,-28,-14,-22,-17],[-23,-26,-13,-31,-6,-26],[1,-35,16,-32,17,-23],[28,-24,33,-10,26,-2],[36,9,23,22,8,23],[-7,26,-21,20,-24,4]],
      pearl(-10,-19,47,'dcfff4','5dffdb','10d7be','018d95','004e70'),5),
    pathFill([[5,20],[19,19,29,9,25,-2],[14,5,11,14,-11,19]],'03627a',0,ink,42),
    line([[-22,-17],[-19,-19,-14,-11,-16,-7]],'073449',3),
    line([[-6,-26],[-1,-23,-1,-18,-2,-14]],'073449',3.3),
    line([[17,-23],[20,-17,18,-13,17,-11]],'073449',3),
    pathFill([[24,-1],[19,-8,13,-8,8,-4],[-3,5,3,13,10,12],[16,12,22,8,24,-1]],
      grad(7,-7,15,12,'75ffdc','13cfb3','079197')),
    line([[5,10],[-5,4,10,-16,25,-3]],ink,3.8),
    line([[-20,-21],[-17,-25,-14,-25,-12,-24]],ice,3),
    line([[0,-25],[3,-28,8,-27,10,-26]],ice,3.4),
    line([[-22,-10],[-23,-6,-22,-3,-21,-1]],ice,2.4,79),
    line([[8,0],[11,-4,14,-4,16,-4]],ice,2,85)
  ]
  return group(side<0?'leftGlove':'rightGlove',pieces,{size:side<0?[112,112]:[-100,100]})
}
function starPoints(r){
  const vertices=Array.from({length:10},(_,i)=>{
    const angle=Math.PI*i/5-Math.PI/2, d=i%2?r*.58:r
    return [d*Math.cos(angle),d*Math.sin(angle)]
  })
  const lerp=(a,b,t)=>a.map((v,j)=>v+t*(b[j]-v))
  const points=[]
  for(let i=0;i<10;i++){
    const corner=vertices[i],amount=i%2?.13:.32
    points.push(lerp(corner,vertices[(i+9)%10],amount))
    points.push([...corner,...corner,...lerp(corner,vertices[(i+1)%10],amount)])
  }
  return points
}
const torso=group('suit',[
  pathFill([[-57,43],[-82,97,-68,158,-13,163],[47,170,75,136,68,76],[67,54,49,44,41,38]],
    grad(-65,58,46,160,'0b6073','02a898','004861','012940'),6),
  pathFill([[-52,44],[-69,92,-62,143,-5,149],[36,152,66,119,60,55]],
    pearl(-21,102,81,'fffde9','f8f6dd','96d8cb','397e8e'),4),
  pathFill([[-53,61],[-40,99,36,117,57,79],[53,44],[-41,36]],'063452',0,ink,33),
  line([[-52,97],[-55,111,-41,133,-25,137]],'ffffff',4,83),
  line([[3,155],[32,157,48,140,51,136]],'44fbd0',3,82),
  group('tie',[
    pathFill([[-9,79],[-22,122],[-5,141],[15,123],[6,79]],grad(-18,91,9,133,'ffa74f','ff643b','cd2031'),4),
    line([[-7,110],[-11,121],[-5,128]],'ffc66c',3)
  ],{pivot:[0,80],at:[0,80],angle:rotate([0,5],[1.3,-4],[2.7,7],[4.35,-7],[6,5])}),
  pathFill([[-66,56],[-70,81,-29,92,-7,92],[27,94,58,79,66,68],[61,49],[11,35],[-53,38]],
    grad(-41,52,-43,94,'a51d35','ff4636','ff813f','b51a36'),5),
  line([[-55,71],[-43,82,-23,84,-10,85]],'ffbc6e',3),
  oval(-3,87,20,20,grad(-10,67,0,106,'fffad2','ffbd40','d24c16'),4),
  oval(-3,87,14,14,'aa2632',2.2,'ffed98'),
  group('badge',[pathFill(starPoints(13.6),'fff69f')],{at:[-3,87],angle:-5})
])
const spring=group('aerial',[
  line([[0,9],[4,-42]],ink,16),line([[0,9],[4,-42]],'10cca8',7),line([[-1,-2],[2,-36]],'8effd9',2),
  oval(1,-5,13,7,'016471',4),
  glow(4,-44,50,'ff813e',60),
  oval(4,-44,19,20,pearl(-4,-55,35,'ffe28b','ff8c43','ff4d1f','ae182c','602339'),5),
  oval(-2,-51,5,5,'fffde4'),oval(5,-57,2,2,'fffde4'),
  line([[11,-31],[17,-34,19,-40,19,-44]],'ff933b',2.5),
  group('flare',[diamond(12,'fffac8')],{at:[-3,-51],size:zoom([0,0],[.5,0],[.7,115],[.94,0],[4.1,0],[4.4,124],[4.65,0],[6,0]),angle:rotate([0,-50],[1,40],[4.1,40],[4.7,135],[6,135])})
],{at:[9,-101],angle:rotate([0,10],[.45,-13],[.78,11],[1.15,-3],[1.8,7],[3,-6],[4.5,9],[5,-3],[6,10])})


// Separate glass, ear pad, eye light and rim materials keep the face legible at small sizes.
function eye(x,delay){
  return group('eye',[
    glow(0,-1,35,'15fcd2',65),
    oval(0,0,12.5,19,grad(0,-19,0,19,'f0ffea','78ffe0','3bfdda')),
    oval(-3,-8,4.4,5.7,'fffff3'),oval(5,9,2,2,'dbfff3',0,ink,70)
  ],{at:[x,-24],size:zoom([0,100],[.53+delay,100],[.61+delay,107,6],[.74+delay,100],
    [2.8,100],[2.88,108,5],[2.99,100],[5.19,100],[5.26,105,6],[5.36,100],[6,100])})
}
const helmet=group('head',[
  spring,
  oval(-121,-13,28,37,grad(-147,-13,-111,-14,'acffef','1cd6bb','01608a','052f42'),6),
  line([[-140,-32],[-145,-23,-146,-12,-144,-7]],ice,3),
  pathFill([[-123,-15],[-123,-85,-103,-114,-49,-114],[46,-114],[114,-114,128,-83,128,-28],[128,-8],
    [128,40,111,67,61,68],[-54,68],[-111,68,-123,43,-123,-15]],
    grad(-100,-106,105,61,'e1fff6','5affe0','22e7bf','00bfa7','007b80','00556b'),7),
  pathFill([[-114,-38],[-107,-99,-84,-103,-35,-103],[55,-103],[91,-102,108,-96,115,-64],
    [90,-94,-54,-83,-88,-72]],grad(-57,-102,23,-76,'effff0','74ffdd','41ebca'),0,ink,85),
  line([[-114,-39],[-109,-85,-92,-105,-50,-106],[23,-106]],'f1fff0',5,96),
  line([[36,-105],[59,-105]],'e5fff2',4,80),
  line([[-114,15],[-106,54,-87,60,-48,60],[47,60]],'009993',5,81),
  line([[43,61],[98,65,112,50,116,8]],'45fdda',3,63),
  pathFill([[-105,-25],[-105,-68,-89,-89,-51,-89],[37,-89],[85,-89,99,-73,99,-25],[99,8],[98,39,82,50,53,50],[-48,50],[-91,50,-105,35,-105,-25]],
    grad(-46,-89,-44,50,'003746','019a98','45f9d1','05ac99')),
  pathFill([[-104,-22],[-104,-67,-91,-88,-50,-88],[38,-88],[81,-88,96,-73,96,-27],[96,2],
    [96,33,83,44,52,44],[-52,44],[-88,44,-104,29,-104,-22]],grad(0,-86,7,44,'000f20','052b3a','073345','001626'),6),
  line([[-96,-30],[-95,-65,-80,-80,-52,-80],[32,-80]],'44ecd7',3,32),
  pathFill([[-97,-34],[-95,-66,-81,-77,-48,-77],[36,-77],[60, -77,79,-72,83,-56],[-31,-58,-50,-52,-97,-34]],
    grad(-37,-80,-37,-41,'38b1ae','062b43'),0,ink,29),
  line([[-72,32],[-32,40,26,34,59,36]],'07a498',2,27),
  group('glint',[
    pathFill([[-16,-72],[7,-72],[-30,29],[-53,29]],grad(-10,-72,-40,29,'7ffde3','ddfffa','89fce9')),
    line([[19,-70],[-18,28]],'e1ffed',5)
  ],{at:track([[0,-40,0],[.35,-40,0],[1.13,97,0],[3.3,-40,0],[3.62,-40,0],[4.42,97,0],[6,-40,0]]),
     alpha:rotate([0,0],[.4,0],[.56,13],[.93,8],[1.1,0],[3.63,0],[3.84,15],[4.3,9],[4.37,0],[6,0])}),
  oval(124,-16,34,44,'054252',6),
  oval(130,-16,31,42,grad(117,-57,136,23,'8bffde','03bca9','006578'),5),
  oval(139,-15,24,36,pearl(138,-37,55,'b2ffe8','3bf8cf','07beaf','007881'),4.5),
  line([[131,-42],[143,-53,155,-35,155,-27]],ice,3.8,88),
  line([[133,9],[140,13,150,9,155,0]],'045667',3.3,69),
  oval(142,-16,11,15,'006573',0,ink,67),
  oval(144,-18,8,11,grad(143,-29,144,-7,'08a397','5ffddd'),2.8,'004854'),
  group('cheeks',[-1,1].flatMap(d=>[
    glow(-6+d*67,5,20,'ff7848',31),
    ...[-1,0,1].map(n=>line([[-5+d*67+n*7,1],[-9+d*67+n*7,8]],'ff916e',3))
  ])),
  group('gaze',[eye(-48,0),eye(37,.09)]),
  group('smile',[line([[-22,6],[-15,18,3,19,11,6]],aqua,6)]),
  group('joy',[
    ...[-48,37].map(x=>group('laugh',[line([[x-14,-19],[x-8,-34,x+8,-34,x+14,-19]],aqua,6)])),
    pathFill([[-21,4],[12,4],[8,28,-19,27,-21,4]],'41f3d0',3,aqua),
    pathFill([[-16,7],[7,7],[3,21,-14,21,-16,7]],'073141')
  ],{alpha:0})
],{at:track([[0,-1,0],[1.54,0,-4],[3.1,-3,1],[4.7,1,-3],[6,-1,0]]),
   angle:rotate([0,4],[.59,-4],[1.09,2],[1.93,5],[3.14,-1],[4.46,6],[5.24,2],[6,4])})
const hero=group('hero',[
  cape,arm(-1),arm(1),torso,helmet,arm(-1,true),arm(1,true),
  group('waving',[glove(-1)],{at:[-164,31],angle:rotate([0,-13],[.4,11],[.62,-24],[.84,5],[1.09,-20],[1.55,-13],[3,-22],[4.6,-14],[6,-13])}),
  group('holding',[glove(1)],{at:track([[0,151,82],[1.5,153,76],[3,154,83],[4.6,151,76],[6,151,82]]),angle:rotate([0,39],[1.5,24],[3,40],[4.6,27],[6,39])})
],{at:track([[0,282,221],[1.48,282,204],[3.03,282,223],[4.53,282,206],[6,282,221]]),
    pivot:[0,0],angle:rotate([0,2],[1.43,-2],[3,1.2],[4.6,-2],[6,2])})
const friend=group('wishingStar',[
  glow(0,0,88,'ffb83c',56),
  group('edge',[pathFill(starPoints(51),'cb511d',5,'732c23')],{at:[0,4]}),
  pathFill(starPoints(51),pearl(-15,-21,61,'fffdeb','fff59a','ffca42','ff7f25'),4,'ff9c24'),
  pathFill(starPoints(45),pearl(-8,-16,55,'fffccc','ffed67','ffb126'),2.8,'fff7b2'),
  line([[-31,-12],[-19,-14],[-12,-15,-9,-18,-6,-26]],'fffde1',3),
  line([[-5,-31],[-1,-37,2,-38,4,-33]],'fffde1',3.8),
  group('starFace',[
    ...[-1,1].map(d=>oval(19*d,6,5.2,2.7,'ff7950')),
    line([[-5,5],[-3,10,3,10,5,5]],'7a301c',2.8),
    group('starEyes',[-1,1].flatMap(d=>[oval(13*d,-2,3.8,6.2,'73291e'),oval(13*d-1,-4,1.5,2,'fffbea')]),{
      size:zoom([0,100],[1.45,100],[1.54,100,12],[1.62,100],[4.6,100],[4.68,100,12],[4.76,100],[6,100])})
  ]),
  group('starFlare',[diamond(13,'fffdeb')],{at:[29,-12],size:zoom([0,22],[.74,9],[1.26,117],[1.68,0],[4.4,0],[4.85,105],[5.45,0],[6,22])})
],{at:track([[0,517,225],[1.55,513,198],[3,517,225],[4.47,511,201],[6,517,225]]),
    angle:rotate([0,8],[1.53,-14],[3,5],[4.53,-10],[6,8])})
// Small badges of things we can make together. Hidden in the idle loop,
// brought up by the interaction controller in the same vector coordinate space.
function charm(name,x,y,tint,icon){
 return group(name,[glow(0,0,50,tint,50),
   oval(0,0,28,28,pearl(-8,-22,54,'16566a','073044','031729'),2.2,tint),
   line([[-22,-10],[-18,-20,-8,-24,0,-24]],ice,2.5,55),
   ...icon],{at:[x,y],alpha:0})
}
const tools=group('talents',[
 charm('code',132,42,'6dffe4',[
  line([[-10,-7],[-18,0],[-10,7]],aqua,3.3),line([[10,-7],[18,0],[10,7]],aqua,3.3),line([[4,-13],[-4,13]],ice,3.4)
 ]),
 charm('draw',32,257,'ffa267',[
  pathFill([[-15,15],[-13,5],[5,-13],[9,-17,17,-9,13,-5],[-5,13]],'ffb858',2.4,'fff1cb'),
  line([[-12,5],[-5,12]],ink,2.6),line([[2,-10],[10,-2]],'96311e',3.3),line([[-8,4],[1,-5]],'fff7eb',2.3)
 ]),
 charm('play',425,376,'c4a4ff',[
  pathFill([[-18,6],[-15,-14,-13,-11,0,-11],[13,-11,15,-14,18,6],[20,15,12,16,7,8],[-7,8],[-12,16,-20,15,-18,6]],'bca3ff',2.3,'efe5ff'),
  line([[-12,-1],[-4,-1]],'362359',3),line([[-8,-5],[-8,3]],'362359',3),
  oval(7,1,2.4,2.4,'362359'),oval(12,-4,2.4,2.4,'362359')
 ])
])
const scene={
  v:'5.12.2',nm:'Чатик • Полёт',w:600,h:480,fr:fps,ip:0,op:duration,ddd:0,assets:[],
  layers:[cosmos,pool,hero,friend,tools].reverse().map((part,i)=>({
    ty:4,nm:part.nm,ind:i+1,sr:1,st:0,ip:0,op:duration,bm:0,
    ks:{p:still([0,0,0]),a:still([0,0,0]),s:still([100,100,100]),r:still(0),o:still(100)},
    shapes:[part]
  }))
}
fs.writeFileSync(path.join(__dirname,'launch.json'),JSON.stringify(scene))

