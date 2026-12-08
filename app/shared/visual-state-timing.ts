/** Shared half-open presentation windows for full-frame creative states. */
export const visualStateFrame=(seconds:number,fps:number)=>Math.ceil(seconds*fps-1e-8);
export const creativeExportRates=[24,30] as const;
export function visualStateTimingProblem(times:readonly number[],start:number,end:number,rates:readonly number[]=[]):string|null{
 if(!times.length||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return 'A visual progression needs a positive duration and at least one state.';
 if(times.at(-1)===end)return 'The final pose starts at '+end+'s, exactly when this sequence ends, so it has no screen time. Move it earlier while preserving the shot duration.';
 if(times[0]!==start||times.some((t,i)=>!Number.isFinite(t)||t<start||t>=end||(i>0&&t<=times[i-1]!)))return 'Pose times must start at the sequence start, increase and stay before its end.';
 for(const fps of rates)for(const [i,at] of times.entries()){
  const next=times[i+1]??end;
  if(visualStateFrame(next,fps)<=visualStateFrame(at,fps))return 'Visual state '+(i+1)+' at '+at+'s has no presentation frame at '+fps+' fps.';
 }
 return null;
}
