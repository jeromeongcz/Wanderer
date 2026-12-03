import {CreativeError} from '../creative/providers.mjs';
const fail=message=>new CreativeError(400,message);
const finite=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;

export function normalizeComposition(shots,edits){
  if(edits===null)return null;
  if(!Array.isArray(edits)||edits.length!==shots.length)throw fail('The timeline must include every shot once.');
  const byId=new Map(shots.map(q=>[q.id,q])),seen=new Set();
  const result=edits.map(row=>{
    const q=byId.get(row?.id);
    if(!q||seen.has(row.id))throw fail('The timeline must include every shot once.');
    seen.add(row.id);
    const start=row.start??0,end=row.end??q.seconds;
    if(!finite(start,0,q.seconds)||!finite(end,0,q.seconds)||end-start<Math.min(.1,q.seconds)-1e-8)
      throw fail('Keep a valid trim window in '+q.title+'.');
    const hidden=row.hidden??[];
    if(!Array.isArray(hidden)||new Set(hidden).size!==hidden.length||hidden.some(id=>!q.layers.some(l=>l.id===id)))
      throw fail('Choose valid visibility controls for '+q.title+'.');
    if(q.layers.some(l=>l.kind==='background')&&!q.layers.some(l=>l.kind==='background'&&!hidden.includes(l.id)&&l.start<=start&&l.end>=end))
      throw fail('Keep a background visible throughout '+q.title+'.');
    const audio=row.audio??{};
    if(!audio||typeof audio!=='object'||Array.isArray(audio)||Object.entries(audio).some(([key,gain])=>!q.audio.some(t=>t.id===key)||!finite(gain,0,1)))
      throw fail('Choose a valid audio track and volume from 0% to 100%.');
    return {id:q.id,start,end,hidden:[...hidden].sort(),audio:Object.fromEntries(Object.entries(audio).filter(([,gain])=>gain!==1).sort())};
  });
  if(result.every((r,i)=>r.id===shots[i].id&&r.start===0&&r.end===shots[i].seconds&&!r.hidden.length&&!Object.keys(r.audio).length))return null;
  return result;
}

/** Non-destructive playback ranges. The shared canvas keeps source time for motion, while sound/captions use clip time. */
export function applyComposition(shots,edits){
  if(!edits)return shots;
  const byId=new Map(shots.map(q=>[q.id,q]));
  return edits.map(({id,start,end,hidden,audio})=>{
    const q=byId.get(id);
    const a=(s,e)=>[Math.max(s,start),Math.min(e,end)];
    let layers=q.layers.filter(l=>!hidden.includes(l.id));
    // Hide descendants too when their anchor layer is hidden.
    for(;;){const ids=new Set(layers.map(l=>l.id)),next=layers.filter(l=>!l.attach||ids.has(l.attach.parent));if(next.length===layers.length)break;layers=next;}
    return {...q,sourceOffset:start,seconds:end-start,layers,
      audio:q.audio.flatMap(t=>{
        const [s,e]=a(t.start,t.start+t.duration),gain=t.gain*(audio[t.id]??1);
        return e>s&&gain>0?[{...t,start:s-start,duration:e-s,offset:t.offset+s-t.start,gain}]:[];
      }),
      cues:q.cues.flatMap(c=>{const [s,e]=a(c.start,c.end);return e>s?[{...c,start:s-start,end:e-start}]:[];}),
    };
  });
}
