export const actions=['Still','Breathe','Swim','Hover','Walk','Run','Gesture','Awaken'] as const;
export const entrances=['Hold','Fade','From left','From right'] as const;
export const cameras=['Locked','Slow push','Drift left','Drift right'] as const;
export type MotionTrack={id:string;source:string;x:number;y:number;size:number;action:typeof actions[number];
  intensity:number;speed:number;intro:typeof entrances[number];outro:typeof entrances[number]};
export type MotionSpec={seconds:number;camera:typeof cameras[number];tracks:MotionTrack[]};
export type MotionRecord={version:number;spec:MotionSpec;approved:number|null;stale:boolean};
export const defaultTrack:MotionTrack={id:'koi',source:'koi',x:.50,y:.55,size:.34,action:'Swim',intensity:.95,speed:1,
  intro:'From right',outro:'From left'};
export const motionDefault:MotionSpec={seconds:4,camera:'Slow push',tracks:[defaultTrack]};
export const bound=(x:number,low=0,high=1)=>Math.max(low,Math.min(high,x));
const ease=(x:number)=>{const a=bound(x);return a*a*(3-2*a);};

export function pose(track:MotionTrack,t:number,seconds:number) {
  const u=bound(t/seconds), phase=t*track.speed*Math.PI*2;
  const start=ease(u/.22), end=ease((1-u)/.22);
  const shift=(edge:typeof entrances[number],value:number)=>edge==='From left'?-.85*value:edge==='From right'?.85*value:0;
  let x=track.x+shift(track.intro,1-start)+shift(track.outro,1-end);
  let y=track.y, scale=1, angle=0;
  const k=track.intensity;
  if(track.action==='Swim'){x+=(.5-u)*.22*k;y+=.035*k*Math.sin(1.5*Math.PI*u);angle=.10*k*Math.cos(phase*.54);}
  if(track.action==='Breathe'){scale+=.022*k*Math.sin(phase*.46);y+=.009*k*Math.sin(phase*.46);}
  if(track.action==='Hover'){y+=.048*k*Math.sin(phase*.44);angle=.075*k*Math.sin(phase*.31);}
  if(track.action==='Walk'||track.action==='Run'){
    const fast=track.action==='Run'?1.8:1;
    x+=(u-.5)*.28*fast*k;y-=Math.abs(Math.sin(phase*fast))*.024*k;angle=.065*k*Math.sin(phase*fast);
  }
  if(track.action==='Gesture'){
    const bend=ease((u-.18)/.25)*ease((.91-u)/.36);
    angle=.32*k*bend;scale+=.06*k*bend;
  }
  if(track.action==='Awaken'){scale+=.17*k*ease(u);y-=.06*k*ease(u);}
  return {x,y,scale,angle,opacity:(track.intro==='Fade'?start:1)*(track.outro==='Fade'?end:1)};
}
export function inspectMotion(spec:MotionSpec){
  return spec.tracks.map(track=>{
    const frames=Array.from({length:61},(_,i)=>pose(track,i*spec.seconds/60,spec.seconds));
    const framed=frames.filter(p=>p.opacity>.05&&p.x>0&&p.x<1&&p.y>0&&p.y<1);
    const bounds=frames.slice(13,48).filter(p=>p.x-track.size/2>=0&&p.x+track.size/2<=1&&p.y-track.size/2>=0&&p.y+track.size/2<=1);
    const [start,end]=[frames[0]!,frames[60]!];
    return {track:track.id,visibleSamples:framed.length,totalSamples:frames.length,
      midSafe:bounds.length===35,travels:Math.hypot(end.x-start.x,end.y-start.y),
      loop:Math.abs(end.x-start.x)<.02&&Math.abs(end.y-start.y)<.02&&Math.abs(end.opacity-start.opacity)<.1&&Math.abs(end.angle-start.angle)<.08};
  });
}
