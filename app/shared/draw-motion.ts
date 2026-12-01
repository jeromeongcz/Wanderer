import { drawEffects, drawSpeaker } from './draw-effects.ts';
import type { SceneSound } from './sound.ts';
import { pose, bound } from './motion.ts';
import type { MotionSpec } from './motion.ts';
type C=CanvasRenderingContext2D;
export type FrameAssets={background?:CanvasImageSource;subjects:Map<string,CanvasImageSource>;foreground:CanvasImageSource[];sound?:SceneSound};

function paint(c:C,path:string,fill:CanvasGradient|string,stroke?:string,width=1){
  const p=new Path2D(path);c.fillStyle=fill;c.fill(p);
  if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke(p);}
}
function ellipse(c:C,x:number,y:number,rx:number,ry:number,color:string){
  c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.fillStyle=color;c.fill();
}
function shade(c:C,stops:[number,string][],x0:number,y0:number,x1:number,y1:number){
  const g=c.createLinearGradient(x0,y0,x1,y1);for(const [a,b] of stops)g.addColorStop(a,b);return g;
}
function koi(c:C,width:number,t:number,intensity:number){
  c.save();c.scale(width/294,width/294);c.translate(-19,0);
  const phase=t*Math.PI*2*.98;
  const bend=(x:number)=>Math.sin(phase+x*.022)*bound((x+29)/154)**1.85*(26*intensity);
  const half=(x:number)=>{const a=bound((x+100)/220);return 49*Math.sin(Math.PI*a)**.68*(1-.63*a);};
  const body=new Path2D();
  body.moveTo(-100,0);
  for(let x=-98;x<=120;x+=2)body.lineTo(x,bend(x)-half(x));
  for(let x=120;x>=-100;x-=2)body.lineTo(x,bend(x)+half(x));
  body.closePath();
  const tail=bend(120);
  paint(c,`M108 ${bend(108)-6} Q142 ${tail-13} 180 ${tail-33+8*Math.sin(phase)} Q166 ${tail-4} 154 ${tail+1}
    Q173 ${tail+12} 187 ${tail+38} Q140 ${tail+21} 108 ${bend(108)+6}Z`,
    shade(c,[[0,'#b97948'],[.54,'#dca875e8'],[1,'#e1cda773']],110,tail,184,tail),'#ebc9986c',1.4);
  for(let f=0;f<8;f++)paint(c,`M129 ${tail} Q149 ${tail-15+f*4} 174 ${tail-26+f*8}`,'transparent','#986b4c6b',.8);
  for(const side of [-1,1]){
    c.save();c.scale(1,side);c.translate(-26,24);c.rotate(.15*intensity*Math.sin(phase+side*.8));
    paint(c,'M0 0Q33 -5 56 24 Q38 41 14 24 Q4 16 0 0Z',
      shade(c,[[0,'#f1d8a6'],[.7,'#dda485d0'],[1,'#f0d6ad7b']],0,0,51,33),'#f4dcac9b');
    c.restore();
  }
  c.fillStyle=shade(c,[[0,'#fff0cf'],[.4,'#faeacd'],[1,'#b19c81']],0,-45,0,46);c.fill(body);
  c.save();c.clip(body);
  const patch=shade(c,[[0,'#ffb66c'],[.38,'#e5743b'],[.8,'#b23d24'],[1,'#86432a']],0,-36,0,42);
  paint(c,'M-103-42Q-61-49-56-16Q-41 5-73 25Q-90 30-94 6Q-104-8-103-42Z',patch);
  paint(c,'M-33-43Q15-48 10-22Q9-12 35-4Q51 18 27 35Q1 29 7 13Q-23 12-16-8Q-41-17-33-43Z',patch);
  paint(c,`M50 ${bend(50)-26} Q76 ${bend(75)-33} 89 ${bend(89)-12} Q119 ${tail-26} 134 ${tail+6}
    Q94 ${bend(95)+21} 75 ${bend(75)+11} Q61 ${bend(59)+9} 50 ${bend(50)-26}Z`,patch);
  for(let j=-4;j<=4;j++)for(let i=0;i<28;i++){
    const x=-54+i*6+(j%2)*3,y=j*7+bend(x);
    paint(c,`M${x} ${y-3}Q${x+6} ${y} ${x} ${y+3}`,'transparent','#fff2c951',.75);
  }
  c.restore();
  for(const side of [-1,1]){
    ellipse(c,-78,side*18,5.5,4.4,'#694c3d');
    ellipse(c,-80,side*18,3.6,3.2,'#111d25');ellipse(c,-81,side*18-1,1,1,'#fff4d5');
    paint(c,`M-97 ${side*5}Q-106 ${side*8} -109 ${side*(14+2*Math.sin(phase))}`,'transparent','#fdecba8a',1.2);
  }
  c.restore();
}
function sourceDims(image:CanvasImageSource):[number,number]{
  if('naturalWidth' in image)return [image.naturalWidth,image.naturalHeight];
  if('videoWidth' in image)return [image.videoWidth,image.videoHeight];
  if('width' in image&&typeof image.width==='number'&&typeof image.height==='number')return [image.width,image.height];
  return [1,1];
}
export function cover(c:C,image:CanvasImageSource,w:number,h:number,zoom=1,shift=0){
  const [iw,ih]=sourceDims(image);if(!iw||!ih)return;
  const scale=Math.max(w/iw,h/ih)*zoom;
  c.drawImage(image,(w-iw*scale)/2+shift,(h-ih*scale)/2,iw*scale,ih*scale);
}
export function drawMotion(c:C,w:number,h:number,spec:MotionSpec,assets:FrameAssets,t:number){
  const u=bound(t/spec.seconds);
  c.save();c.setTransform(1,0,0,1,0,0);
  c.fillStyle=shade(c,[[0,'#203447'],[.64,'#0f202b'],[1,'#081410']],0,0,w,h);
  c.fillRect(0,0,w,h);
  if(assets.background){
    const drift=spec.camera.startsWith('Drift');
    const zoom=drift?1.13:spec.camera==='Slow push'?1+.11*u:1;
    const shift=drift?(u-.5)*.09*w*(spec.camera==='Drift left'?-1:1):0;
    cover(c,assets.background,w,h,zoom,shift);
  }
  for(const track of spec.tracks){
    const p=pose(track,t,spec.seconds), target=w*track.size*p.scale;
    if(p.opacity<=0)continue;
    c.save();c.globalAlpha=p.opacity;c.translate(w*p.x,h*p.y);c.rotate(p.angle);
    if(track.source==='koi')koi(c,target,track.action==='Still'?0:t*track.speed,track.action==='Still'?0:track.intensity);
    else {
      const sprite=assets.subjects.get(track.source);
      if(sprite){
        const [iw,ih]=sourceDims(sprite);
        if(iw>0&&ih>0){const ratio=ih/iw;c.drawImage(sprite,-target/2,-target*ratio/2,target,target*ratio);}
      }
    }
    c.restore();
  }
  for(const layer of assets.foreground)cover(c,layer,w,h);
  if(assets.sound){drawSpeaker(c,w,h,assets.sound,t);drawEffects(c,w,h,assets.sound,t);}
  c.restore();
}
