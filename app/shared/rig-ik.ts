export type RigTarget={time:number;x:number;y:number};
export type LimbRig={upper:string;lower:string;tip:string;bend:-1|1;keys:RigTarget[]};
type Point={x:number;y:number};
export function targetAt(keys:RigTarget[],time:number){
  const i=keys.findIndex(k=>k.time>=time);
  if(i<0)return keys.at(-1);
  const b=keys[i]!,a=keys[i-1];
  if(!a)return b;
  const t=(time-a.time)/(b.time-a.time);
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
}
// Solve in square-pixel space. Targets beyond reach are clamped without stretching artwork.
export function solveLimb(first:Point,second:Point,offset:Point,bend:-1|1){
  const a=Math.hypot(first.x,first.y),b=Math.hypot(second.x,second.y);
  if(a<1e-6||b<1e-6)return null;
  const d=Math.hypot(offset.x,offset.y);
  const reach=Math.max(Math.abs(a-b)+1e-7,Math.min(a+b-1e-7,d));
  const axis=d>1e-7?Math.atan2(offset.y,offset.x):Math.atan2(first.y,first.x);
  const cos=Math.max(-1,Math.min(1,(reach*reach-a*a-b*b)/(2*a*b)));
  const joint=bend*Math.acos(cos);
  const upper=axis-Math.atan2(b*Math.sin(joint),a+b*cos);
  const deg=180/Math.PI;
  const u=upper-Math.atan2(first.y,first.x),l=joint+Math.atan2(first.y,first.x)-Math.atan2(second.y,second.x);
  return {upper:u*deg,lower:l*deg};
}
