import type {Sequence} from './sequences.ts';
import {fullFrameCompositionIssue,hasBackgroundCoverage,sequenceMethodCapability} from './production-capabilities.ts';
import {plannedFrames,visualStateDescription} from './sequences.ts';
import {poseDurations} from './image-generation-v2.ts';

export function effectKind(s:Pick<Sequence,'kind'|'action'|'description'>){
  const text=(s.action+' '+s.description).toLowerCase();
  return /\b(?:fog|mist|smoke)\b/.test(text)?'fog':/\brain\b/.test(text)?'rain':/\bsnow\b/.test(text)?'snow':
    /\b(?:embers?|particles)\b/.test(text)?'embers':/\b(?:water|ripples)\b/.test(text)?'water':/\b(?:fire|flame)\b/.test(text)?'fire':
    /\bshadows?\b/.test(text)?'shadow':s.kind==='lighting'||/\blighting\b/.test(text)?'light':/\b(?:wind|foliage)\b/.test(text)?'wind':null;
}

export function sequenceReadiness(shot:{seconds:number;sequences?:Sequence[]},quality:string,fps=30){
  const issues:{text:string;sequenceId?:string;missingBackground?:true;blocking?:true;poseTiming?:true}[]=[],sequences=shot.sequences??[];
  const issue=(text:string,s?:Sequence,blocking=false)=>issues.push({text,sequenceId:s?.id,...(blocking?{blocking:true as const}:{})});
  if(!hasBackgroundCoverage(shot.seconds,sequences))
    issues.push({text:'Add a complete shot image or background sequence covering the entire shot.',missingBackground:true});
  const compositionIssue=fullFrameCompositionIssue(sequences);
  if(compositionIssue)issue(compositionIssue,sequences.find(s=>s.fullFrame));
  const cameras=sequences.filter(s=>s.kind==='camera');
  if(cameras.length>1)issue('Use one camera sequence per supported shot.');
  for(const s of sequences){
    if(sequenceMethodCapability(s.method)==='unsupported'){issue(s.name+' uses '+s.method+' motion, which this sequence workflow cannot render. Choose a supported sequence method.',s);continue;}
    if(s.kind==='camera'&&s.method!=='procedural'){issue(s.name+' needs the procedural camera method.',s);continue;}
    if(s.method==='procedural'&&s.kind!=='camera'&&(!['environment','lighting'].includes(s.kind)||!effectKind(s))){
      issue(s.name+' does not describe a supported procedural effect. Use fog, rain, snow, wind, water, fire, particles, shadows or lighting, or choose artwork.',s);continue;
    }
    if(s.method==='frames'){
      const poses=s.fullFrame?[...new Map(s.poses.map(p=>[visualStateDescription(p).toLowerCase(),p])).values()]:[...new Set(s.poses)], count=plannedFrames(s,quality).count;
      if(s.fullFrame&&poses.length<2){issue(s.name+' needs at least two distinct complete visual states.',s,true);continue;}
      if(s.fullFrame&&poses.length!==s.poses.length){issue(s.name+' contains repeated visual-state descriptions. Describe each timed occurrence distinctly until stable state IDs are available; no state will be silently dropped.',s,true);continue;}
      try{
        const timed=poseDurations(poses,count,s.start,s.end);
        if(s.fullFrame){
          const lengths=timed??poses.map(()=>((s.end-s.start)/poses.length));
          let at=s.start;
          for(const length of lengths){
            const end=at+length;
            const first=Math.ceil(at*fps-1e-8),after=Math.ceil(end*fps-1e-8);
            if(after<=first)throw new Error('A complete visual state is too short to appear at '+fps+' fps.');
            at=end;
          }
        }
      }
      catch(e){issues.push({text:s.name+': '+(e as Error).message,sequenceId:s.id,blocking:true,...(s.fullFrame?{poseTiming:true as const}:{})});}
    }
  }
  return issues;
}
