import { bound } from './motion.ts';
import { audioSourceTime,mouthAt } from './sound.ts';
import type { SceneSound } from './sound.ts';
type C=CanvasRenderingContext2D;
const tau=Math.PI*2;
let seed=35117;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const points=Array.from({length:70},()=>[random(),random(),random(),random()] as const);
const wrap=(x:number)=>((x%1)+1)%1;
const dot=(c:C,x:number,y:number,r:number)=>{c.beginPath();c.arc(x,y,r,0,tau);c.fill();};
function path(c:C,commands:string,fill:string|CanvasGradient,stroke?:string){
  const p=new Path2D(commands);c.fillStyle=fill;c.fill(p);
  if(stroke){c.strokeStyle=stroke;c.lineWidth=1.4;c.stroke(p);}
}

export function drawSpeaker(c:C,w:number,h:number,state:SceneSound,t:number){
  const voice=state.tracks.find(x=>x.slot==='voice');
  if(!state.spec.speaker||!voice?.phones.length)return;
  const q=audioSourceTime(state.spec,'voice',t,voice.duration);
  const {open,width}=q===null?{open:0,width:1}:mouthAt(voice.phones,q);
  const blink=Math.max(...[.45,2.18,4,7,9].map(s=>Math.exp(-Math.pow((t-s)/.082,2))));
  c.save();
  c.translate(w*.29,h*.51);
  c.scale(w/900,w/900);
  c.rotate(.024*Math.sin(t*.8));
  const warm=c.createLinearGradient(-71,-90,69,86);
  warm.addColorStop(0,'#a9685c');warm.addColorStop(.53,'#d1a283');warm.addColorStop(1,'#92566b');
  const cape=c.createLinearGradient(-115,-10,110,190);
  cape.addColorStop(0,'#253844');cape.addColorStop(.63,'#3c3c59');cape.addColorStop(1,'#191728');
  path(c,'M-35 22Q-89 22-111 80L-146 282H139L113 99Q92 29 34 21Z',cape,'#8e81965d');
  path(c,'M-45 33Q-26 63 2 82Q38 62 53 31L36 22Q25 45 0 59Q-19 46-35 25Z','#887585');
  path(c,'M-61-76Q-41-132 26-118Q70-107 76-58L68 38Q54 68 35 56L-49 50Q-78 45-75 14Z','#212737');
  path(c,'M-25-4L-27 30Q-10 55 20 40L29 10Z','#ab7765');
  path(c,'M-52-65Q-36-104 7-102Q49-105 58-70L52-20Q31 24 4 32Q-29 24-48-13Z',
    warm,'#75566a');
  path(c,'M-62-59Q-65-104-18-119Q44-134 67-78Q70-40 59-4Q52-59 33-79Q2-96-16-78Q-40-57-62-59Z','#382e47','#99809a71');
  path(c,'M-34-45Q-23-53-13-48 M17-49Q26-54 37-48','transparent','#685064');
  for(const x of [-25,25]){
    const y=-39;
    c.save();c.translate(x,y);c.scale(1,1- .91*blink);
    path(c,'M-10 0Q0-10 10 0Q1 8-10 0Z','#eddbb8','#3c3549');
    c.fillStyle='#405c67';dot(c,2,0,3.1);c.fillStyle='#e9f4f0';dot(c,1,-1,1);c.restore();
  }
  path(c,'M3-37Q2-26-2-18Q2-15 7-18','transparent','#8c5b67');
  c.fillStyle='#743e52';c.beginPath();
  c.ellipse(3,-3,11*width,Math.max(1,7*open),0,0,tau);c.fill();
  if(open>.25){c.fillStyle='#e3baad';c.beginPath();c.ellipse(2,-5,7*width,1.75,0,0,tau);c.fill();}
  const sway=5*Math.sin(t*1.5);
  path(c,`M-60-66Q-74-26 ${-80+sway} 45Q-57 39 ${-54+sway} 30Q-48-11-49-66Z`,'#332a44','#99809a71');
  path(c,`M44-87Q61-47 ${65+sway} 37Q78 24 78 13Q81-47 62-76Z`,'#342c49','#99809a71');
  c.fillStyle='#d9b17a';dot(c,2,75,5);c.fillStyle='#d8bbff';dot(c,2,74,2.3);
  c.restore();
}

export function drawEffects(c:C,w:number,h:number,state:SceneSound|undefined,t:number){
  if(!state)return;
  const s=state.spec;
  if(s.effect!=='None'&&t>=s.start&&t<s.start+s.duration){
    const age=(t-s.start)*s.speed,k=s.strength*bound((t-s.start)*5),px=(s.x-.5)*w,py=(s.y-.5)*h;
    c.save();
    c.translate(px,py);
    const fog=s.effect==='Fog',rune=s.effect==='Runes',rain=s.effect==='Rain';
    if(fog){
      for(let i=0;i<6;i++){
        const x=w*(i+.3)/5+w*.13*Math.sin(age*.31+i), y=h*(.2+i*.12);
        c.save();c.translate(x,y);c.scale(1,.24);
        const radius=w*.38*s.scale,g=c.createRadialGradient(0,0,0,0,0,radius);
        g.addColorStop(0,s.color+'60');g.addColorStop(1,s.color+'00');
        c.globalAlpha=k*.58;c.fillStyle=g;c.beginPath();c.arc(0,0,radius,0,tau);c.fill();c.restore();
      }
    }else if(rune){
      c.translate(w*.68,h*.47);c.rotate(age*.28);
      const radius=Math.min(w,h)*.15*s.scale;
      c.strokeStyle=s.color;c.lineWidth=Math.max(1,w/460);c.globalAlpha=k;
      for(let i=0;i<3;i++){c.beginPath();c.arc(0,0,radius*(1-i*.14),i,.9*tau+i);c.stroke();}
      for(let i=0;i<12;i++){
        c.rotate(tau/12);c.strokeRect(-radius*.035,-radius*1.05,radius*.07,radius*.10);
        c.beginPath();c.moveTo(0,-radius*.69);c.lineTo(-radius*.19,-radius*.43);c.lineTo(radius*.17,-radius*.45);c.stroke();
      }
    }else{
      for(const [x,y,v,a] of points){
        const u=wrap(x+age*(rain?.021:.009)*v),z=wrap(y+age*(rain?.8:s.effect==='Snow'?.075:-.13)*(.4+v));
        c.globalAlpha=k*(.3+.7*Math.sin(a+age)**2);c.fillStyle=s.color;c.strokeStyle=s.color;
        if(rain){c.beginPath();c.moveTo(u*w,z*h);c.lineTo(u*w-w*.009*s.scale,z*h+h*.043*s.scale);c.stroke();}
        else dot(c,u*w,z*h,Math.max(1,w*.0042*v*s.scale));
      }
    }
    c.restore();
  }
  if(s.captions){
    const voice=state.tracks.find(x=>x.slot==='voice');
    const q=audioSourceTime(s,'voice',t,voice?.duration);
    const cue=q===null?undefined:voice?.captions.find(x=>q>=x.start&&q<x.end);
    if(cue){
      c.save();
      const size=Math.round(Math.min(w*.046,h*.063)),y=h*.88;
      c.font=`600 ${size}px system-ui,sans-serif`;c.textAlign='center';c.textBaseline='middle';
      const width=Math.min(w*.92,c.measureText(cue.text).width+size*1.25);
      c.fillStyle='#10151cad';c.beginPath();c.roundRect((w-width)/2,y-size*.85,width,size*1.7,size*.25);c.fill();
      c.fillStyle='#fff6e9';c.fillText(cue.text,w/2,y,width-size*.6);c.restore();
    }
  }
}
