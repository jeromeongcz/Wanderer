import {renderComposition} from './visual-production.ts';
import type {Composition} from './visual-production.ts';

export const easings=['Linear','Ease In','Ease Out','Ease In Out','Bounce','Elastic'] as const;
export type Easing=typeof easings[number];
export const boundaries=['Hold','Fade','From left','From right','From below','From above'] as const;
export const presetsV2=['Still','Breathe','Hover','Slide','Turn','Reach','React','Swim','Walk (flat)','Run (flat)'] as const;
export const effectsV2=['Fog','Rain','Snow','Embers','Particles','Glow','Shake'] as const;
export type Transform={x:number;y:number;scale:number;rotation:number;opacity:number;anchorX:number;anchorY:number;visible:boolean};
export type Keyframe={id:string;time:number;easing:Easing;transform:Transform};
export type Clip={id:string;start:number;end:number;intro:typeof boundaries[number];outro:typeof boundaries[number];entrance:number;exit:number;loop:boolean;speed:number;intensity:number;keys:Keyframe[]};
export type Track={id:string;target:string;name:string;hidden:boolean;locked:boolean;clips:Clip[]};
export type Effect={id:string;effect:typeof effectsV2[number];start:number;end:number;seed:number;intensity:number;speed:number;angle:number;opacity:number;color:string;plane:'back'|'front'};
export type AnimationSpec={seconds:number;fps:24|30;tracks:Track[];effects:Effect[]};
export type AnimationRecord={doc:AnimationSpec;version:number;composition:Composition;visualVersion:number;artApproved:boolean;approvedVersion:number|null;stale:boolean;
  sceneOffset:number;suggestions:{target:string;name:string;preset:typeof presetsV2[number];start:number;end:number;entrance:number;exit:number;intensity:number;speed:number;loop:boolean}[];history:{version:number;created:number;approved:boolean}[];audio:{voice?:string;offset:number;bed?:string;effect?:string;voiceGain:number;bedGain:number;effectGain:number;mute:boolean;ducking:number}};
export const neutral:Transform={x:0,y:0,scale:1,rotation:0,opacity:1,anchorX:0,anchorY:0,visible:true};
const uuid=()=>crypto.randomUUID();
export const defaultKey=(time:number,transform:Transform=neutral):Keyframe=>({id:uuid(),time,easing:'Ease In Out',transform:{...transform}});
export const defaultClip=(seconds:number):Clip=>({id:uuid(),start:0,end:seconds,intro:'Hold',outro:'Hold',entrance:0,exit:0,loop:false,speed:1,intensity:1,keys:[defaultKey(0)]});
export const defaultTimeline=(seconds:number):AnimationSpec=>({seconds,fps:30,tracks:[],effects:[]});
export const clamp=(n:number,a=0,b=1)=>Math.max(a,Math.min(b,n));
export function easing(id:Easing,t:number){
  const x=clamp(t);
  if(id==='Ease In')return x*x;
  if(id==='Ease Out')return 1-(1-x)**2;
  if(id==='Ease In Out')return x*x*(3-2*x);
  if(id==='Bounce'){
    const n=7.5625,d=2.75;
    if(x<1/d)return n*x*x;
    if(x<2/d)return n*(x-1.5/d)**2+.75;
    if(x<2.5/d)return n*(x-2.25/d)**2+.9375;
    return n*(x-2.625/d)**2+.984375;
  }
  if(id==='Elastic')return x===0||x===1?x:2**(-10*x)*Math.sin((x-.075)*2*Math.PI/.3)+1;
  return x;
}
const numeric=['x','y','scale','rotation','opacity','anchorX','anchorY'] as const;
export function transformsAt(clip:Clip,clock:number):Transform{
  const length=clip.end-clip.start,elapsed=clamp(clock-clip.start,0,length);
  const last=clip.keys.at(-1),cycle=last?.time??0;
  const playing=elapsed*clip.speed;
  const timer=clip.loop&&cycle>0?playing%cycle:playing;
  const first=clip.keys[0],b=clip.keys.find(k=>k.time>timer)??last;
  const ahead=clip.keys.findIndex(k=>k.time>timer);
  const a=ahead>0?clip.keys[ahead-1]:ahead===0?first:last;
  if(!a||!b)return {...neutral};
  const mix=b.time>a.time?easing(b.easing,(timer-a.time)/(b.time-a.time)):0;
  const out:Transform={...neutral,visible:a.transform.visible};
  for(const k of numeric){
    const interpolated=a.transform[k]+(b.transform[k]-a.transform[k])*mix;
    out[k]=neutral[k]+(interpolated-neutral[k])*clip.intensity;
  }
  const apply=(mode:Clip['intro'],delta:number)=>{
    if(mode==='Fade')out.opacity*=1-delta;
    if(mode==='From left')out.x-=delta;
    if(mode==='From right')out.x+=delta;
    if(mode==='From above')out.y-=delta;
    if(mode==='From below')out.y+=delta;
  };
  if(clip.entrance>0)apply(clip.intro,1-easing('Ease In Out',elapsed/clip.entrance));
  if(clip.exit>0)apply(clip.outro,1-easing('Ease In Out',(length-elapsed)/clip.exit));
  return out;
}
export function poseTrack(track:Track|undefined,t:number):Transform{
  if(!track)return neutral;
  if(track.hidden)return {...neutral,visible:false};
  const clip=track.clips.find(c=>t>=c.start&&t<c.end)??track.clips.find(c=>Math.abs(t-c.end)<.00001);
  return clip?transformsAt(clip,t):neutral;
}
export function composePose(doc:Composition,animation:AnimationSpec,t:number,aspect=1,solo?:string):Composition{
  const active=new Map(animation.tracks.map(track=>[track.target,track])),camera=poseTrack(active.get('camera'),t);
  const rotation=camera.visible?camera.rotation*Math.PI/180:0,zoom=camera.visible?clamp(camera.scale,.15,7):1;
  return {layers:doc.layers.map(l=>{
    const move=poseTrack(active.get(l.id),t);
    const dx=l.x+move.x-.5,dy=l.y+move.y-.5;
    const x=dx*Math.cos(rotation)-dy*Math.sin(rotation)/aspect;
    const y=dx*Math.sin(rotation)*aspect+dy*Math.cos(rotation);
    const parallax=1+clamp(l.depth,-1,1)*.5;
    return {...l,x:.5+x*zoom+(camera.visible?camera.x*parallax:0),y:.5+y*zoom+(camera.visible?camera.y*parallax:0),
      scale:clamp(l.scale*move.scale*zoom,.02,35),rotation:l.rotation+move.rotation+(camera.visible?camera.rotation:0),
      opacity:clamp(l.opacity*move.opacity),anchorX:clamp(l.anchorX+move.anchorX),anchorY:clamp(l.anchorY+move.anchorY),
      visible:l.visible&&move.visible&&(!solo||solo===l.id||l.kind==='Background'||l.kind==='Environment')};
  })};
}
function rand(seed:number,i:number){
  let t=(seed+Math.imul(i+1,0x6d2b79f5))|0;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);
  return ((t^(t>>>14))>>>0)/4294967296;
}
function drawV2Effect(ctx:CanvasRenderingContext2D,e:Effect,time:number,w:number,h:number){
  if(time<e.start||time>=e.end||e.effect==='Shake')return;
  const t=(time-e.start)*e.speed, count=Math.round(8+e.intensity*62);
  ctx.save();ctx.fillStyle=e.color;ctx.strokeStyle=e.color;ctx.globalAlpha=clamp(e.opacity*e.intensity,.0,.85);
  if(e.effect==='Glow'||e.effect==='Fog'){
    const x=w*(.5+Math.sin(t*.31)*.23),y=h*(e.effect==='Fog'?.67:.43);
    const g=ctx.createRadialGradient(x,y,0,x,y,Math.max(w,h)*(e.effect==='Fog'?.75:.42));
    g.addColorStop(0,e.color);g.addColorStop(1,e.color+'00');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);ctx.restore();return;
  }
  ctx.beginPath();ctx.lineWidth=Math.max(1,w/1000);
  for(let i=0;i<count;i++){
    const fall=e.effect==='Rain'?.56:e.effect==='Snow'?.13:-.13;
    const vx=Math.sin(e.angle*Math.PI/180)*.16;
    const x=((rand(e.seed,i*3)+t*vx)%1+1)%1*w;
    const y=((rand(e.seed,i*3+1)+t*fall*(.55+rand(e.seed,i*3+2)))%1+1)%1*h;
    if(e.effect==='Rain'){ctx.moveTo(x,y);ctx.lineTo(x-vx*50,y-h*.035);}
    else{const r=(.9+rand(e.seed,i*3+2)*2.7)*h/720;ctx.moveTo(x+r,y);ctx.arc(x,y,r,0,6.2832);}
  }
  if(e.effect==='Rain')ctx.stroke();else ctx.fill();ctx.restore();
}
type Art=CanvasImageSource&{width:number;height:number};
export function drawAnimationV2(ctx:CanvasRenderingContext2D,doc:Composition,spec:AnimationSpec,images:ReadonlyMap<string,Art>,w:number,h:number,t:number,solo?:string){
  const composition=composePose(doc,spec,t,w/h,solo);
  const shake=spec.effects.filter(e=>e.effect==='Shake'&&t>=e.start&&t<e.end).reduce((out,e)=>{
    out.x+=Math.sin((t-e.start)*e.speed*73+e.seed)*e.intensity*.014;
    out.y+=Math.cos((t-e.start)*e.speed*54+e.seed)*e.intensity*.01;return out;
  },{x:0,y:0});
  if(shake.x||shake.y)composition.layers=composition.layers.map(l=>({...l,x:l.x+shake.x,y:l.y+shake.y}));
  renderComposition(ctx,composition,images,w,h,(position,index)=>{
    if(position==='after'&&index===0)for(const e of spec.effects.filter(x=>x.plane==='back'))drawV2Effect(ctx,e,t,w,h);
  });
  for(const e of spec.effects.filter(x=>x.plane==='front'))drawV2Effect(ctx,e,t,w,h);
}
export function applyPreset(name:typeof presetsV2[number],length:number):Keyframe[]{
  const k=(time:number,patch:Partial<Transform>)=>defaultKey(Math.round(time*length*1000)/1000,{...neutral,...patch});
  if(name==='Still')return [k(0,{})];
  if(name==='Slide')return [k(0,{x:-.32,opacity:0}),k(.32,{x:0}),k(1,{x:.18})];
  if(name==='Turn')return [k(0,{rotation:-10}),k(.6,{rotation:20}),k(1,{rotation:0})];
  if(name==='Reach'||name==='React')return [k(0,{}),k(.5,{x:.06,rotation:12,scale:1.08}),k(1,{})];
  if(name==='Swim'||name==='Walk (flat)'||name==='Run (flat)'){
    const jump=name==='Run (flat)'?-.045:-.023;
    return [k(0,{x:-.22}),k(.25,{x:-.1,y:jump,rotation:3}),k(.5,{}),k(.75,{x:.12,y:jump,rotation:-3}),k(1,{x:.24})];
  }
  return [k(0,{}),k(.25,{scale:1.03,y:name==='Hover'?-.06:-.012}),k(.55,{}),k(.77,{scale:1.03,y:name==='Hover'?-.06:-.012}),k(1,{})];
}
export function inspectAnimation(doc:Composition,spec:AnimationSpec){
  const samples=Array.from({length:61},(_,i)=>composePose(doc,spec,i*spec.seconds/60));
  return doc.layers.map((l,i)=>{
    const pts=samples.map(s=>s.layers[i]!);
    const range=(key:'x'|'y'|'scale'|'rotation'|'opacity')=>Math.max(...pts.map(p=>p[key]))-Math.min(...pts.map(p=>p[key]));
    const track=spec.tracks.find(x=>x.target===l.id),visible=pts.filter(p=>p.visible&&p.opacity>.03&&p.x+p.width*p.scale/2>0&&p.y+p.height*p.scale/2>0&&p.x-p.width*p.scale/2<1&&p.y-p.height*p.scale/2<1).length;
    return {id:l.id,name:l.title,position:Math.hypot(range('x'),range('y')),rotation:range('rotation'),scale:range('scale'),opacity:range('opacity'),
      visible,total:samples.length,active:track&&!track.hidden?track.clips.reduce((n,c)=>n+c.end-c.start,0):0};
  });
}
