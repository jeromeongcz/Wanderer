// The one speech timing analysis. Estimates use the existing 145 words-per-minute rate and are planning approximations,
// not proof that generated speech will fit. Every workspace reads durations and overlaps from here.
import {speakingSeconds} from './creative-v2.ts';

export const speechRate={wordsPerMinute:145} as const;
/** Estimated spoken seconds for a piece of text, rounded up to whole seconds (the same rule used everywhere). */
export const estimateSeconds=(text:string):number=>text.trim()?speakingSeconds(text):0;

export type Timed={start:number;end:number};
export type Deficit={allocated:number;speech:number;surplus:number;deficit:number};
/** Allocated time against estimated speech: a surplus when the speech fits, a deficit when it does not. */
export const compareTiming=(allocated:number,speech:number):Deficit=>({allocated,speech,surplus:Math.max(0,allocated-speech),deficit:Math.max(0,speech-allocated)});

/** Scene-level analysis: narration and dialogue together. */
export function sceneTiming(scene:{seconds:number;narration:string;dialogue:{line:string}[]}):Deficit{
  return compareTiming(scene.seconds,estimateSeconds([scene.narration,...scene.dialogue.map(x=>x.line)].join(' ')));
}

/** Overlap rules, enforced where a timing change is proposed. Allowed overlaps are listed for the planner and the reviewer. */
export const allowedOverlaps=['narration over compatible character movement','narration over environmental movement','narration over camera movement','dialogue over compatible character action','speech over music or ambient audio','speech over a compatible visual-state transition','speech over another subject’s non-speaking reaction'] as const;

export type CueRow={id:string;kind:'narration'|'dialogue';speaker:string|null;start:number;end:number;shotId:string};
export type Overlap={a:string;b:string;reason:string};
/** Speech overlaps that are not allowed by default: narration with dialogue, two dialogue lines at once, or one speaker overlapping themselves. */
export function speechOverlaps(cues:CueRow[]):Overlap[]{
  const out:Overlap[]=[];
  for(let i=0;i<cues.length;i++)for(let j=i+1;j<cues.length;j++){
    const a=cues[i]!,b=cues[j]!;
    if(a.shotId!==b.shotId||a.end<=b.start||b.end<=a.start)continue;
    if(a.kind!==b.kind)out.push({a:a.id,b:b.id,reason:'Narration and dialogue overlap.'});
    else if(a.kind==='dialogue'&&a.speaker===b.speaker)out.push({a:a.id,b:b.id,reason:'The same speaker overlaps.'});
    else if(a.kind==='dialogue')out.push({a:a.id,b:b.id,reason:'Two dialogue lines overlap.'});
    else out.push({a:a.id,b:b.id,reason:'Two narration cues overlap.'});
  }
  return out;
}
