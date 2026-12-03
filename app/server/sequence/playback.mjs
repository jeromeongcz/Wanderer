/** Shared, deterministic playback. Preview does not depend on frame capture order. */
export function frameAt(sequence,time){
  if(time<sequence.start||time>=sequence.end)return null;
  let elapsed=(time-sequence.start)*sequence.speed+(sequence.phase??0);
  const total=sequence.frames.reduce((t,f)=>t+f.duration,0);
  if(!total)return null;
  if(sequence.loop)elapsed=((elapsed%total)+total)%total;
  if(elapsed>=total)return sequence.hold?sequence.frames.at(-1):null;
  let edge=0;
  for(const f of sequence.frames){edge+=f.duration;if(elapsed<edge)return f;}
  return sequence.frames.at(-1);
}

export function assembleShots(draft,prepared,{fps=24}={}){
  if(!Number.isInteger(fps)||fps<=0)throw new Error('Invalid output frame rate.');
  let start=0;
  const phases=new Map();
  const order={background:0,midground:10,character:30,expression:31,object:32,foreground:60};
  return draft.scenes.flatMap(scene=>(scene.production?.shots??[]).map(shot=>{
    const layers=[],effects=[];
    for(const s of shot.sequences??[]){
      if(s.method==='audio')continue;
      if(s.method==='procedural'){effects.push(s);continue;}
      if(s.method==='unsupported')throw new Error('Unsupported sequence: '+s.name);
      const entry=prepared[s.id];
      if(!entry?.frames?.length||entry.frames.some(f=>!f.src||!Number.isFinite(f.duration)||f.duration<=0))throw new Error('Missing prepared frames: '+s.name);
      let phase=0;
      const key=s.loop&&s.reuseKey?JSON.stringify([s.kind,s.subjectId,s.reuseKey,s.perspective,entry.frames]):null;
      if(key){
        const prior=phases.get(key);
        if(prior&&Math.abs(prior.end-(start+s.start))<1e-6)phase=prior.phase;
        phases.set(key,{end:start+s.end,phase:phase+(s.end-s.start)*s.speed});
      }
      layers.push({...s,...entry,phase,z:entry.z??order[s.kind]??45});
    }
    const result={id:shot.id,start,end:start+shot.seconds,seconds:shot.seconds,fps,layers:layers.sort((a,b)=>a.z-b.z),effects,actionEvents:[],actionWarnings:[]};
    start=result.end;
    return result;
  }));
}
