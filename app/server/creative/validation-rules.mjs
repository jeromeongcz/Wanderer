import {throwValidation} from './providers.mjs';
const rows=x=>Array.isArray(x)?x:[];

export function inspectNestedProduction(raw,config){
 const issues=[];
 if(!Array.isArray(raw?.scenes))return issues;
 let nested=false;
 for(const [i,scene] of raw.scenes.entries()){
   const shots=scene?.production?.shots;
   if(!Array.isArray(shots))continue;
   for(const [j,shot] of shots.entries()){
     const full=Array.isArray(shot?.sequences)?shot.sequences.filter(q=>q?.fullFrame===true&&q.kind==='background'):[];
     if(full.length<2)continue;
     const overlap=full.some((a,k)=>full.slice(k+1).some(b=>Number.isFinite(a.start)&&Number.isFinite(a.end)&&Number.isFinite(b.start)&&Number.isFinite(b.end)&&a.start<b.end&&b.start<a.end));
     if(!overlap)continue;
     nested=true;
     issues.push('Scene '+(i+1)+' ('+scene.title+') / Shot '+(j+1)+' ('+shot.title+'): '+full.length+' overlapping complete-shot compositions. Review the shot hierarchy before adjusting individual action timings.');
     const durations=full.map(q=>q.end-q.start);
     if(shots.length===1&&durations.every(n=>Number.isSafeInteger(n)&&n>0)&&durations.reduce((a,b)=>a+b,0)===scene.seconds)issues.push('Possible intended shot grouping: '+full.map((q,k)=>q.name+' ('+durations[k]+'s)').join('; ')+'. Confirm the hierarchy and relocate the linked actions and intentions; no automatic split was applied.');
   }
 }
 const duration=raw.scenes.reduce((n,s)=>n+(Number.isSafeInteger(s?.seconds)&&s.seconds>0?s.seconds:0),0);
 if(nested&&duration<config.duration)issues.unshift('Incomplete production content: returned '+duration+'s of '+config.duration+'s ('+(config.duration-duration)+'s missing). Do not stretch existing scenes to replace missing story content.');
 return issues.slice(0,50);
}

export function missingContentIssue(raw,config){
 const scenes=rows(raw?.scenes);
 if(!scenes.length||scenes.some(s=>!Number.isSafeInteger(s?.seconds)||s.seconds<=0))return null;
 const total=scenes.reduce((n,s)=>n+s.seconds,0),missing=config.duration-total;
 return missing>Math.max(3,Math.round(config.duration*.2))?'Incomplete production content: returned '+total+'s of '+config.duration+'s ('+missing+'s missing). Supply the missing narrative scenes; the existing scenes will not be stretched.':null;
}

/** A single entry point before any legacy AI normalization. Manual work-in-progress
 * drafts are intentionally allowed to retain incomplete production. */
export function validateBeforeNormalization(raw,config){
  throwValidation([...new Set([...inspectNestedProduction(raw,config),missingContentIssue(raw,config)].filter(Boolean))]);
}
