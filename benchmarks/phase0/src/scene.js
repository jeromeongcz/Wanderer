/* Browser script: bundled with cues.mjs by render.mjs. Authors control all local code. */
const spec = JSON.parse(document.getElementById('config').textContent);
const c = document.getElementById('frame').getContext('2d', {alpha: false});
const plate = document.getElementById('plate');
const W = 960, H = 540, tau = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (a, b, t) => { const u = clamp((t-a)/(b-a)); return u*u*(3-2*u); };
function rng(seed) {
  return () => ((seed = Math.imul(1664525, seed) + 1013904223 | 0) >>> 0) / 4294967296;
}
function dots(seed, n) {
  const r = rng(seed);
  return Array.from({length:n}, () => [r(),r(),r(),r(),r()]);
}
const specks = dots(97531, 56);
const pebbles = dots(471792, 185);
const fleece = dots(972, 370);
const scales = dots(54321, 280);

function linear(ctx,x0,y0,x1,y1,stops) {
  const g=ctx.createLinearGradient(x0,y0,x1,y1);
  for(const [offset,color] of stops) g.addColorStop(offset,color);
  return g;
}
function radial(ctx,x,y,r,stops) {
  const g=ctx.createRadialGradient(x,y,0,x,y,r);
  for(const [offset,color] of stops) g.addColorStop(offset,color);
  return g;
}
function ellipse(ctx,x,y,rx,ry,fill,angle=0) {
  ctx.beginPath();ctx.ellipse(x,y,rx,ry,angle,0,tau);ctx.fillStyle=fill;ctx.fill();
}
function path(ctx,d,fill,stroke,width=1) {
  const p = new Path2D(d);
  if(fill){ctx.fillStyle=fill;ctx.fill(p);}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke(p);}
  return p;
}
function shade(amount=.56) {
  const g=c.createRadialGradient(495,225,155,480,275,570);
  g.addColorStop(0,'transparent');g.addColorStop(1,`rgba(1,6,13,${amount})`);
  c.fillStyle=g;c.fillRect(0,0,W,H);
}
function bars(strength=.9) {
  c.fillStyle=`rgba(1,5,9,${strength})`;c.fillRect(0,0,W,17);c.fillRect(0,H-17,W,17);
}

const creek = document.createElement('canvas'); creek.width=W;creek.height=H;
const b=creek.getContext('2d');
if(spec.id === 'b01') {
  b.fillStyle=linear(b,0,0,W,H,[[0,'#091e34'],[.31,'#235154'],[.66,'#153c3f'],[1,'#102632']]);
  b.fillRect(0,0,W,H);
  const rockColors=['#48615c','#31464c','#395554','#28484b','#456962','#24393e','#365354'];
  for(const [u,v,w,h,k] of [...pebbles].sort((a,b)=>a[1]-b[1])){
    const x=u*W,y=v*H,r=7+49*w*w*(.5+v),val=.28+h*.3;
    ellipse(b,x+3,y+5,r,r*val,'#152e34',k);
    ellipse(b,x,y,r,r*val,rockColors[Math.floor(k*7)],k);
    ellipse(b,x-r*.19,y-r*.11,r*.64,r*val*.78,'#91a18b25',k);
  }
  for(const [u,v,w,h] of fleece) {
    b.fillStyle=w>.5?'#c9eed524':'#041c3926';b.fillRect(u*W,v*H,2+w*7,1+h*2);
  }
  b.fillStyle=radial(b,383,76,530,[[0,'#8fd0bb50'],[.45,'#478d8155'],[1,'#101b3800']]);b.fillRect(0,0,W,H);
}
function fish(t) {
  const swim = t*tau*.96;
  const side=x=>Math.sin(swim+x*.023)*Math.pow(clamp((x+25)/150),1.9)*23;
  const body=new Path2D();
  const width=x=> {
    const p=clamp((x+100)/227);
    return (43*Math.pow(Math.sin(Math.PI*p),.65)*(1-.72*p)+6*Math.sin(Math.PI*p))*(p<.28?1.15:1);
  };
  body.moveTo(-100,side(-100));
  for(let x=-99;x<=127;x+=2)body.lineTo(x,side(x)-width(x));
  for(let x=127;x>=-100;x-=2)body.lineTo(x,side(x)+width(x));
  body.closePath();
  c.save();
  c.translate(680-140*t,331-32*t+23*Math.sin(t*1.65));
  c.rotate(.13+.24*Math.cos(t*1.6)-.025*Math.sin(swim)); c.scale(1.45,1.45);
  // Underwater shadow follows the articulated body, but softens and offsets with depth.
  c.save(); c.translate(12,20);c.filter='blur(7px)';c.fillStyle='#061d27a1';c.fill(body);c.restore();
  const tail=side(127);
  path(c,`M110 ${side(110)-7} Q141 ${tail-15} 181 ${tail-34+9*Math.sin(swim)} Q175 ${tail-5} 157 ${tail+3} Q178 ${tail+9} 191 ${tail+37} Q152 ${tail+22} 110 ${side(110)+7}Z`,
    linear(c,115,tail,188,tail,[[0,'#c28357'],[.54,'#e3ba8dad'],[1,'#b5c1a451']]),'#c6c3a872',1.2);
  for(let i=0;i<8;i++) {
    const y=tail-26+i*8;
    path(c,`M125 ${tail} Q154 ${(tail+y)/2} 174 ${y}`,null,'#98755770',.8);
  }
  for(const sign of [-1,1]) {
    c.save();c.scale(1,sign);c.translate(-29,24);c.rotate(.18*Math.sin(swim+sign*.67));
    path(c,'M0 0 Q36 -1 56 24 Q38 39 14 24 Q4 14 0 0Z',
      linear(c,0,0,45,31,[[0,'#f4e3b9'],[.54,'#d99b7bdb'],[1,'#b1c9ae66']]),'#e9e4c977',1.3);
    for(let i=0;i<5;i++)path(c,`M3 3 Q20 ${10+i*2} ${34+i*3} ${30-i*2}`,null,'#9a674d6a',.75);
    c.restore();
  }
  c.fillStyle=linear(c,0,-42,0,45,[[0,'#fff0cc'],[.34,'#fff5dc'],[.67,'#dec6a3'],[1,'#8c9b97']]);c.fill(body);
  c.save();c.clip(body);
  const red=linear(c,0,-39,0,42,[[0,'#ffc17d'],[.35,'#e96238'],[.7,'#c8452a'],[1,'#8b3928']]);
  path(c,'M-78 -44 Q-42 -38 -52 -12 Q-34 9 -75 28 Q-84 27 -88 17 Q-81 -7 -97 -12 L-102 -45Z',red);
  path(c,`M-31 -36 Q-6 -45 15 -30 Q5 -10 25 -7 Q51 -3 51 14 Q46 28 23 33 Q6 20 6 9 Q-26 12 -16 -5 Q-30 -9 -31 -36Z`,red);
  path(c,`M60 ${side(64)-29} Q74 ${side(73)-16} 90 ${side(90)-17} Q104 ${side(99)-21} 111 ${side(104)-11} L130 ${tail+15} Q82 ${side(85)+19} 67 ${side(67)+10} Q74 ${side(70)-3} 57 ${side(63)-9}Z`,red);
  path(c,'M-9 23 Q11 19 20 28 Q18 49 -10 42Z','#34454baa');
  for(let j=-4;j<=4;j++)for(let i=0;i<29;i++){
    const x=-52+i*6+(j%2)*3,y=j*7+side(x);
    const op=.12+(1-Math.abs(j)/5)*.13;
    path(c,`M${x} ${y-3} Q${x+7} ${y} ${x} ${y+3}`,null,`rgba(255,239,190,${op})`,.8);
  }
  for(const [u,v,k] of scales) { const x=-100+u*237; ellipse(c,x,-41+v*82+side(x),.57+k,.7,'#fff4ca3b'); }
  path(c,`M-61 -4 Q10 -8 61 ${side(61)-6} Q91 ${side(91)-13} 118 ${tail-6}`,null,'#fff6c67c',1.5);
  c.restore();
  for(const sign of [-1,1]) {
    ellipse(c,-79,sign*20,5.6,4.1,'#78553e',sign*.32);
    ellipse(c,-80,sign*20,3.6,3.1,'#0b151d');ellipse(c,-81,sign*20-1,1,1,'#ffeecc');
    path(c,`M-96 ${sign*5} Q-104 ${sign*7} -109 ${sign*(13+2*Math.sin(swim))}`,null,'#f9dcb2c7',1.2);
    path(c,`M-60 ${sign*21} q-2 ${sign*5} 5 ${sign*10}`,null,'#894c3e84',1.8);
  }
  c.restore();
}
function koi(t){
  c.drawImage(creek,0,0);
  fish(t);
  c.save();c.globalCompositeOperation='screen';
  for(let i=0;i<20;i++){
    const y=i*29+12*Math.sin(i*27.13);
    c.beginPath();
    for(let x=-4;x<=W+9;x+=9){
      const f=11*Math.sin(x*.017+t*1.2+i*.69)+6*Math.sin(x*.04+t*2-i*.4);
      if(x<0)c.moveTo(x,y+f);else c.lineTo(x,y+f);
    }
    c.strokeStyle=linear(c,0,0,W,0,[[0,'#8cf2ba00'],[.3,'#9eeac22b'],[.57,'#8af6cd19'],[1,'#aaf6ee00']]);
    c.lineWidth=1+i%3;c.stroke();
  }
  for(const [u,v,w,h] of specks){
    const y=(v*H+t*(5+3*w))%H;
    ellipse(c,u*W+7*Math.sin(t+v*4),y,1.1+w*1.5,.5+h,'#c8efd658');
  }
  c.restore();shade(.7);bars();
}
function forest(t,wide=false) {
  const zoom=1.025+(wide?.07:.06)*ease(0,spec.seconds,t);
  const x=W/2+12*t/spec.seconds,y=H/2-6*t/spec.seconds;
  c.fillStyle='#172925';c.fillRect(0,0,W,H);
  if(plate?.naturalWidth) {
    const sc=Math.max(W/plate.naturalWidth,H/plate.naturalHeight)*zoom;
    const w=plate.naturalWidth*sc,h=plate.naturalHeight*sc;
    c.drawImage(plate,x-w/2,y-h/2,w,h);
  } else throw new Error('The local raster plate did not load');
  if(!wide){ c.fillStyle='#1621266a';c.fillRect(0,0,W,H); }
  c.save();c.globalCompositeOperation='screen';
  const g=radial(c,631,315,205,[[0,`rgba(255,166,80,${.11+Math.sin(t*4.3)*.03})`],[.42,'#c3702530'],[1,'#9f542400']]);
  c.fillStyle=g;c.fillRect(280,70,640,460);
  for(let i=0;i<5;i++){
    c.save();c.translate(150+i*166+(t-2)*(10+i*2),365+i*26+7*Math.sin(t*.8+i));c.scale(1,.17);
    const fog=radial(c,0,0,259,[[0,'#6f9e9470'],[.6,'#4b7d7440'],[1,'#55747000']]);
    ellipse(c,0,0,259,259,fog);c.restore();
  }
  c.restore();
}
function embers(t,k=1) {
  c.save();c.globalCompositeOperation='screen';
  for(const [u,v,w,h,a] of specks) {
    const x=u*W+20*Math.sin(t*.74+u*8);
    const y=H-((v*H+t*(12+14*w))%H);
    c.globalAlpha=k*(.13+.6*w)*(.5+.5*Math.sin(t*2.4+h*18)**2);
    if(w>.79)ellipse(c,x,y,7+w*7,7+w*7,radial(c,x,y,13,[[0,'#ffa44b70'],[1,'#ff965800']]));
    ellipse(c,x,y,.65+w*1.3,.55+w*.61,a>.24?'#ffd29a':'#d2e2cb');
  }
  c.restore();
}

function witch(t, talking) {
  const wind=Math.sin(t*2.65)*4+Math.sin(t*4.2+1)*1.5;
  const chest=1.75*Math.sin(t*2.7);
  const drawArm= talking ? .4*ease(.6,2.2,t)*(1-ease(5.8,7.5,t)) :
    ease(.75,2.35,t)*(1-.26*ease(4.6,6,t));
  const spell=talking ? .24*ease(1,3,t) : ease(2.1,3.36,t)*(.88+.12*Math.sin(11*t));
  const tx=talking ? 435 : 369, ty=talking ? 279 : 299, scale=talking ? 1.31 : 1.13;
  const hand=[118+57*drawArm,-7-76*drawArm];
  c.save();c.translate(tx,ty);c.scale(scale,scale);
  // Woven cloak, then back hair, neck, face and foreground strands.
  const cloak=linear(c,-198,-70,213,226,[[0,'#2b3e43'],[.28,'#384951'],[.54,'#25313b'],[.7,'#18242d'],[1,'#26323c']]);
  path(c,`M-36 -40 Q-105 -33 -143 18 Q-184 55 ${-199-wind} 234 L174 280 Q173 159 125 79 Q92 -36 37 -43Z`,
    cloak,'#68807996',2);
  path(c,'M-111 18 Q-146 97 -157 242 L-113 258 Q-129 148 -87 38Z','#19252b9e');
  path(c,`M-52 -38 Q-62 30 -41 84 Q-68 199 -63 248 L72 266 Q39 158 31 90 Q66 10 44 -41Z`,
    linear(c,-71,0,74,140,[[0,'#4e3540'],[.39,'#49333c'],[1,'#272530']]),'#84696177',1.6);
  path(c,'M-125 31 Q-97 100 -103 184M95 41Q112 105 139 190M-138 44Q-162 116 -166 195M82 88Q70 147 107 213',null,'#879b9270',1.6);
  for(let i=0;i<12;i++){
    const x=-146+i*5,y=45+i*6;
    path(c,`M${x} ${y}l7 4 4-8M${-x+11} ${y+6}l-7 4 -4-8`,null,'#b7a37a79',1);
  }
  path(c,`M-68 -143 Q-106 -127 -106 -78 Q-115 -17 ${-140+wind} 32 Q-89 31 -58 15 L62 25 Q107 49 ${124+wind} 24 Q107 7 97 -39 Q98 -136 58 -165 Q1 -194 -68 -143Z`,
    linear(c,-86,-162,92,30,[[0,'#3c3337'],[.35,'#242b35'],[.7,'#111e29'],[1,'#28383e']]),'#7d857d69',1.7);
  path(c,'M-24 -72 L-36 -29 Q-23 -3 4 3 Q26 -3 41 -32 L28 -77Z',
    linear(c,-35,-70,56,7,[[0,'#764e42'],[.46,'#b2785e'],[1,'#855047']]),'#553941',1.2);
  path(c,'M-45 -39 Q-8 -11 5 15 Q22 -16 47 -38 L59 -31 Q32 -6 14 20 L2 26 Q-32 7 -60 -31Z',
    '#927c68','#d0b58b91',1.7);
  ellipse(c,5,24,11,11,'#ae8f63');ellipse(c,5,24,6.3,7.2,'#243c43');ellipse(c,4,22,2.3,2.6,'#cff0c7');
  const turn=(talking ? Math.sin(t*.82)*3 : -7*drawArm)+.7*Math.sin(t*2.1);
  c.save();c.translate(turn*.75,chest);c.rotate(turn/92);
  const skin=linear(c,-64,-140,54,-61,[[0,'#724940'],[.24,'#986252'],[.51,'#cd9473'],[.67,'#d2a17d'],[.85,'#a56e5c'],[1,'#694754']]);
  path(c,'M-57 -148 Q-31 -177 10 -169 Q63 -170 65 -132 L61 -97 Q54 -69 34 -51 Q18 -34 2 -33 Q-16 -35 -38 -57 Q-59 -74 -65 -108Z',skin,'#6b4c4d',1.35);
  // Subtle cheek and rim light follows the cheekbone rather than rotating independently.
  ellipse(c,31,-82,24,15,radial(c,31,-83,26,[[0,'#f5be8781'],[1,'#ed947000']]),-.27);
  ellipse(c,-34,-84,21,14,radial(c,-34,-84,22,[[0,'#a75f636f'],[1,'#a56c7000']]),.29);
  path(c,'M-4 -108 Q-2 -91 -8 -83 Q-3 -79 5 -80 Q10 -81 12 -86',null,'#754740',2.1);
  path(c,'M0 -103 Q2 -93 4 -88',null,'#fac49499',1.5);
  const blink=Math.max(...[.64,2.78,5.25,7.6,9.16].map(at=>Math.exp(-Math.pow((t-at)/.065,2))));
  for(const sign of [-1,1]){
    c.save();c.translate(27*sign,-111+Math.sin(t*.9+sign)*.7);c.scale(sign,1);
    const high=7.2*(1-blink),low=5.2*(1-blink), look=sign*(talking ? -2.5+1.9*Math.sin(t*1.12) : 4*drawArm);
    path(c,`M-14 -9 Q-5 ${-15-drawArm*3} 7 ${-12-drawArm*4} Q11 -11 14 -8 Q6 -10 -3 -8Z`,'#533947');
    const contour=`M-13 0 Q-1 ${-high*1.75} 13 0 Q0 ${low*1.75} -13 0Z`;
    const eye=path(c,contour,'#f2d7ad');
    c.save();c.clip(eye);
    ellipse(c,look,-.7,5.5,6.1,'#617965');ellipse(c,look,-.65,3.3,4.85,'#263130');
    ellipse(c,look-1.6,-2.25,1.25,1.3,'#f5e7ba');c.restore();
    path(c,`M-13 0 Q-1 ${-high*1.75} 13 0`,null,'#392e3a',2);
    c.restore();
  }
  const mouth = talking ? viseme(spec.speech.phones, t-dialogueStart) : {open:.10+.13*spell,width:.91};
  const rx=12*mouth.width, ry=1.1+8.5*mouth.open;
  path(c,`M${2-rx} -61 Q-1 ${-63-ry*.65} 3 ${-62-ry*.65} Q8 ${-64-ry*.6} ${2+rx} -61 Q4 ${-61+ry*1.45} ${2-rx} -61Z`,'#985552','#8d554e',.5);
  if(mouth.open>.14) {
    ellipse(c,2,-60,rx*.84,ry*.69,'#472533');
    if(mouth.open>.27)path(c,`M${2-rx*.61} ${-61-ry*.37} Q0 ${-63-ry*.27} ${2+rx*.71} ${-61-ry*.42} Q4 ${-59-ry*.37} ${2-rx*.61} ${-61-ry*.37}Z`,'#edd9bb');
    if(mouth.open>.45)ellipse(c,3,-59+ry*.39,rx*.48,ry*.23,'#ab6b68');
  } else path(c,`M${2-rx} -61 Q2 -58 ${2+rx} -61`,null,'#59313c',1.4);
  path(c,'M-9 -48 Q2 -44 11 -48',null,'#edaf8b72',1.45);
  // Foreground hair sways from anchored roots. Strands move less near the scalp.
  path(c,`M-68 -102 Q-81 -130 -61 -158 Q-11 -198 38 -172 Q70 -157 72 -128 Q79 -99 ${84+wind} -41 Q66 -50 55 -77 Q45 -104 47 -136 Q3 -155 -20 -141 Q-38 -113 -68 -102Z`,
    linear(c,-70,-168,70,-92,[[0,'#6a5552'],[.23,'#493e43'],[.48,'#373541'],[.75,'#292f3d'],[1,'#151e2b']]),'#96877c74',1.5);
  for(let i=0;i<15;i++) {
    const p=i/14;
    path(c,`M${-68+i*7} ${-145-25*Math.sin(p*3.1)} Q${-10+i*4} ${-189+i*1.7} ${-23+i*6} ${-137+22*p} Q${-37+i*7} ${-127+34*p} ${-63+i*10+wind*p} ${-111+62*p*p}`,
      null,i%3===0?'#baa08d81':'#899d9d4a',i%3===0?1.2:.75);
  }
  path(c,`M-69 -114 Q-79 -68 ${-95+wind} -33 Q-76 -34 ${-68+wind} -50 Q-61 -89 -63 -118Z`,'#252d37','#aa9b8583',1.2);
  path(c,'M-54 -79 Q-63 -72 -58 -64 Q-55 -61 -50 -66',null,'#d9ab62',1.9);
  c.restore();

  // A hand-led gesture with distinct upper arm, forearm, thumb and fingers.
  const elbowX=88+30*drawArm,elbowY=62-9*drawArm+chest;
  path(c,`M62 -22 Q97 -6 ${elbowX+6} ${elbowY-8} Q${hand[0]-17} ${hand[1]+38} ${hand[0]-14} ${hand[1]+16} L${hand[0]+5} ${hand[1]+24} Q${hand[0]-1} ${hand[1]+56} ${elbowX+10} ${elbowY+19} Q${elbowX-15} ${elbowY+37} 62 37 Q38 30 49 8Z`,
    linear(c,52,0,hand[0],68,[[0,'#52606a'],[.6,'#303e4a'],[1,'#74817b']]),'#a2ad9795',1.7);
  path(c,`M${hand[0]-12} ${hand[1]+17} l2 -5 18 8 -3 6Z`,'#bc926d');
  c.save(); c.translate(hand[0],hand[1]+7);c.rotate(-.39-.34*drawArm+Math.sin(t*2)*.045);
  path(c,'M-8 15 Q-13 4 -8 -2 L-15 -8 Q-17 -12 -12 -11 L-4 -5 L-1 -20 Q2 -25 4 -21 L4 -8 L9 -23 Q12 -27 14 -22 L11 -7 L17 -18 Q20 -21 21 -17 L16 -5 L22 -11 Q25 -12 25 -8 L18 3 Q13 12 5 18Z',
    linear(c,-13,11,18,-21,[[0,'#895949'],[.51,'#c88e71'],[1,'#f6c893']]),'#824f49',1);
  path(c,'M-5 9 Q2 -1 9 2 M4 -7L3 -2 M11 -7L10 -2',null,'#8d544e',.9);
  c.restore();
  c.restore();
  if(spell>.005) {
    const x=tx+scale*(hand[0]+21),y=ty+scale*(hand[1]-14);
    c.save();c.globalCompositeOperation='screen';
    const gl=radial(c,x,y,129,[[0,`rgba(255,203,112,${.66*spell})`],[.3,`rgba(254,135,54,${.32*spell})`],[1,'#cf522500']]);
    ellipse(c,x,y,129,129,gl);
    if(!talking){
      c.globalAlpha=spell;
      for(let i=0;i<34;i++){
        const u=i/34*6.28+t*(1.1+(i%3)*.35);
        const r=25+i%8*4+7*Math.sin(t*2+i);
        const xx=x+Math.cos(u)*r,yy=y+Math.sin(u)*r*.7;
        ellipse(c,xx,yy,1.2+i%3*.7,1,'#ffd58d',u);
      }
      c.strokeStyle='#f7c476aa';c.lineWidth=1;
      for(let i=0;i<3;i++){c.beginPath();c.ellipse(x,y,27+i*11,14+i*7,t*1.3+i,Math.sin(t+i),tau-.3);c.stroke();}
      ellipse(c,x,y,4+2*Math.sin(t*11),6,'#fff2c1');
    }
    c.restore();
  }
}

function render(t) {
  c.setTransform(2,0,0,2,0,0);
  if(spec.id==='b01')koi(t);
  else {
    forest(t,spec.id==='b02');
    shade(spec.id==='b02'?.39:.58);
    if(spec.id!=='b02')witch(t,spec.id==='b04');
    embers(t,spec.id==='b02'?.82:.6);
    bars();
    if(spec.id==='b04'){
      const time=t-dialogueStart;
      const caption=captions.find(([a,b])=>time>=a && time<b);
      if(caption) {
        c.font='500 22px sans-serif';c.textAlign='center';c.textBaseline='middle';
        const width=c.measureText(caption[2]).width+46;
        c.fillStyle='#08131de8';c.beginPath();c.roundRect((W-width)/2,468,width,37,8);c.fill();
        c.fillStyle='#fff2d5';c.fillText(caption[2],W/2,487);
      }
    }
  }
}
const clock={t:0};
window.__timelines=window.__timelines || {};
window.__timelines.wanderer = gsap.timeline({paused:true})
  .to(clock,{t:spec.seconds,duration:spec.seconds,ease:'none',onUpdate:()=>render(clock.t)},0);
if(plate && !plate.complete) plate.addEventListener('load',()=>render(clock.t),{once:true});
else render(0);
