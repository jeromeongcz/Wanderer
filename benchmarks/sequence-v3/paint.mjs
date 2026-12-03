import {frameAt} from './playback.mjs';
import {sequenceFramesAt} from './sequence-frame.mjs';
const {shots,cues}=JSON.parse(document.querySelector('#manifest').textContent);
const canvas=document.querySelector('canvas'), c=canvas.getContext('2d',{alpha:false});
const W=canvas.width,H=canvas.height;
const uris=[...new Set(shots.flatMap(q=>q.layers.flatMap(l=>[...l.frames.map(f=>f.src),...(l.actionSchedule?.states??[]).map(s=>s.frame.src)])))];
const images=new Map(await Promise.all(uris.map(async src=>{const im=new Image();im.src=src;await im.decode();return [src,im];})));
function wrap(x,w){return ((x%w)+w)%w;}
function tile(image,time,scroll,zoom,cameraX,cameraY){
  const iw=image.width*zoom,ih=image.height*zoom,x=-wrap(time*scroll*zoom+cameraX,iw);
  for(let a=x;a<W;a+=iw)c.drawImage(image,a,cameraY,iw+.5,ih);
}
function fog(t){
  for(let i=0;i<15;i++){
    const x=wrap(i*201+t*(23+i%3),W+500)-250,y=H*(.40+i%5*.13);
    c.save();c.translate(x,y);c.scale(1,.085+i%3*.022);
    const glow=c.createRadialGradient(0,0,1,0,0,290+i%3*80);
    glow.addColorStop(0,'rgba(135,163,169,.105)');glow.addColorStop(1,'rgba(135,163,169,0)');
    c.fillStyle=glow;c.fillRect(-540,-540,1080,1080);c.restore();
  }
}
function draw(t){
  const q=shots.find(x=>t>=x.start&&t<x.end)??shots.at(-1), time=Math.min(t-q.start,q.seconds-1e-6);
  const camera=q.effects.some(x=>x.kind==='camera');
  const close=camera&&q.effects.some(x=>x.kind==='camera'&&x.action.includes('close-up'));
  const zoom=close?1.70:1.025, pan=close?129:12, cy=close?-22:0;
  c.fillStyle='#192f38';c.fillRect(0,0,W,H);
  for(const l of q.layers){
    let sampling=time;
    let active=l;
    if(l.kind==='expression'){
      const body=q.layers.find(x=>x.kind==='character'&&x.subjectId===l.subjectId);
      if(body&&time>=l.start&&time<l.end){active={...l,start:body.start,end:body.end,phase:body.phase,loop:body.loop,speed:body.speed};}
    }
    const frame=l.kind==='character'?(sequenceFramesAt(active,sampling,q.fps??24)[0]?.frame??frameAt(active,sampling)):frameAt(active,sampling);
    if(!frame)continue;
    const image=images.get(frame.src);
    const scroll={background:16,midground:48,foreground:95}[l.kind];
    if(scroll!==undefined){tile(image,t,scroll,zoom,pan*(scroll/48),cy);continue;}
    const bob=Math.sin(t*Math.PI*2/1.2), size=close?3.02:1.34;
    const x=close?W*.48-160*size+time*13:W*.39-160*size+time*18;
    const y=close?H*.32-105*size:H*.867-322*size;
    if(l.kind==='character'&&!close){
      const shadow=c.createRadialGradient(0,0,2,0,0,99);
      shadow.addColorStop(0,'rgba(6,12,16,.69)');shadow.addColorStop(1,'rgba(6,12,16,0)');
      c.save();c.translate(x+160*size,y+320*size);c.scale(1,.135);c.fillStyle=shadow;c.fillRect(-104,-104,208,208);c.restore();
    }
    if(l.kind==='object'){
      const lx=x+(208+bob*16)*size,ly=y+174*size;
      const glow=c.createRadialGradient(lx,ly,1,lx,ly,91*size);
      glow.addColorStop(0,'rgba(255,156,54,.30)');glow.addColorStop(1,'rgba(251,135,37,0)');
      c.save();c.globalCompositeOperation='screen';c.fillStyle=glow;c.fillRect(lx-91*size,ly-91*size,182*size,182*size);c.restore();
    }
    c.drawImage(image,x,y,image.width*size,image.height*size);
  }
  if(q.effects.some(x=>x.kind==='environment'))fog(t);
  const halo=c.createRadialGradient(W*.60,H*.33,20,W*.57,H*.46,710);
  halo.addColorStop(.36,'rgba(5,13,24,0)');halo.addColorStop(1,'rgba(4,10,18,.63)');
  c.fillStyle=halo;c.fillRect(0,0,W,H);
  const cue=cues.find(x=>t>=x.start&&t<x.end);
  if(cue){
    c.font='600 26px system-ui';c.textAlign='center';c.textBaseline='middle';
    const width=c.measureText(cue.text).width;
    c.fillStyle='rgba(7,14,19,.73)';c.beginPath();c.roundRect(W/2-width/2-15,H-65,width+30,40,8);c.fill();
    c.fillStyle='#e8e5d8';c.fillText(cue.text,W/2,H-45);
  }
}
const clock={s:0}, timeline=gsap.timeline({paused:true});
timeline.to(clock,{s:8,duration:8,ease:'none',onUpdate:()=>draw(clock.s)});
window.__timelines=window.__timelines||{};window.__timelines.wanderer=timeline;
draw(0);
