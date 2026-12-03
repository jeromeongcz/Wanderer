import type {ShotSpec} from './creative-v2.ts';

const keyframe=/^\s*(\d+(?:\.\d+)?)\s*s?\s*[-:—]\s*(.+)$/;
const round=(n:number)=>Math.round(n*1e6)/1e6;

/** Retimes declared shot-relative cues without changing text, IDs, assets, or relative order. */
function resize<T extends ShotSpec>(q:T,seconds:number):T{
  if(q.seconds===seconds)return q;
  const time=(t:number)=>round(t/q.seconds*seconds);
  return {...q,seconds,
    ...(Array.isArray(q.sequences)?{sequences:q.sequences.map(s=>({...s,start:time(s.start),end:time(s.end),
      poses:Array.isArray(s.poses)?s.poses.map(p=>{
        const m=typeof p==='string'?p.match(keyframe):null;
        return m?`${time(Number(m[1]))}s - ${m[2]}`:p;
      }):s.poses,
    }))}:{}),
    ...(Array.isArray(q.motions)?{motions:q.motions.map(m=>{
      const start=time(m.start),end=time(m.end);
      return {...m,start,end,entranceSeconds:Math.min(start,time(m.entranceSeconds)),exitSeconds:Math.min(Math.max(0,seconds-end),time(m.exitSeconds))};
    })}:{}),
  };
}

/** Keep every shot at one whole second or more; return null instead of dropping shots. */
export function fitShotsToScene<T extends ShotSpec>(shots:T[],seconds:number):T[]|null{
  if(!Number.isSafeInteger(seconds)||seconds<1||!Array.isArray(shots)||!shots.length||
    shots.length>seconds||shots.some(q=>!Number.isSafeInteger(q?.seconds)||q.seconds<1))return null;
  const sum=shots.reduce((n,q)=>n+q.seconds,0);
  if(sum===seconds)return shots;
  const allocation=shots.map(q=>{const quota=q.seconds/sum*seconds;return {quota,seconds:Math.max(1,Math.floor(quota))};});
  let delta=seconds-allocation.reduce((n,x)=>n+x.seconds,0);
  while(delta){
    const ranked=allocation.map((x,i)=>({i,score:delta>0?x.quota-x.seconds:x.seconds-x.quota,eligible:delta>0||x.seconds>1}))
      .filter(x=>x.eligible).sort((a,b)=>b.score-a.score||a.i-b.i);
    if(!ranked.length)return null;
    const step=delta>0?1:-1;
    allocation[ranked[0]!.i]!.seconds+=step;delta-=step;
  }
  return shots.map((q,i)=>resize(q,allocation[i]!.seconds));
}
