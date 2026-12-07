import type {Draft} from './creative.ts';
import type {Sequence} from './sequences.ts';
import {visualStateDescription} from './sequences.ts';
import {poseDurations} from './image-generation-v2.ts';
import {sequenceFramesAt,type Layer} from './sequence-frame.ts';

const timed=/^(\s*)(\d+(?:\.\d+)?)(\s*s?\s*[-:—]\s*.+)$/;
type PoseSequence=Pick<Sequence,'id'|'kind'|'fullFrame'|'method'|'start'|'end'|'poses'|'loop'>;
export type PoseTimingChange={id:string;sceneId:string;shotId:string;sequenceId:string;scene:string;shot:string;sequence:string;index:number;before:string;after:string;from:number;to:number;edits:PoseFieldChange[];reason:string};

/** Full-frame compilation uses shot-relative durations, speed 1 and a held final frame.
 * Check the actual presentation evaluator at both supported output rates. */
function visible(poses:string[],start:number,end:number){
  let durations:number[]|null;
  try{durations=poseDurations(poses,poses.length,start,end);}catch{return false;}
  if(!durations)return false;
  const crop={x:0,y:0,width:1,height:1,w:1,h:1};
  const layer:Layer={id:'timing-check',kind:'background',subjectId:'',start,end,speed:1,phase:0,loop:false,hold:true,
    frames:durations.map((duration,i)=>({src:String(i),digest:String(i),duration,crop})),z:0,index:0,count:1,zoom:1,scroll:0,travel:0,fit:'cover'};
  return [24,30].every(fps=>{
    let at=start;
    return durations.every((length,i)=>{
      const stop=at+length,first=Math.ceil(at*fps-1e-8),last=Math.ceil(stop*fps-1e-8)-1;
      const ok=last>=first&&[first,last].some(frame=>sequenceFramesAt(layer,frame/fps,fps).some(x=>x.index===i));
      at=stop;return ok;
    });
  });
}

export type PoseFieldChange={index:number;before:string;after:string;from:number;to:number};
const epsilon=1e-7;
export const poseRepairId=(sceneId:string,shotId:string,sequenceId:string)=>JSON.stringify(['pose-timing',sceneId,shotId,sequenceId]);

/** Repair an otherwise ordered explicit pose list. Accept only an exact excluded
 * endpoint or negligible floating-point drift at the first/last boundary.
 * Any actual overrun, ambiguous clock, duplicate description or loop stays for review.
 * One proposal groups all fixes to the same pose list. */
export function proposeFinalPoseTiming(s:PoseSequence){
  if(!s.fullFrame||s.kind!=='background'||s.method!=='frames'||s.loop||!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<0||s.end<=s.start||s.end>600||s.poses.length<2||s.poses.length>24)return null;
  const matches=s.poses.map(p=>timed.exec(p));
  if(matches.some(m=>!m)||new Set(s.poses.map(p=>visualStateDescription(p).toLowerCase())).size!==s.poses.length)return null;
  const times=matches.map(m=>Number(m![2]));
  const index=times.length-1,last=times[index]!,previous=times[index-1]!;
  if(Math.abs(times[0]!-s.start)>epsilon||last>s.end+epsilon)return null;
  const poses=s.poses.slice(),edits:PoseFieldChange[]=[];
  const replace=(i:number,to:number)=>{
    const m=matches[i]!,before=s.poses[i]!,after=m[1]+String(to)+m[3];
    if(after.length>200||!timed.test(after))return false;
    poses[i]=after;edits.push({index:i,before,after,from:times[i]!,to});return true;
  };
  if(times[0]!==s.start&&!replace(0,s.start))return null;
  const priorTimes=[s.start,...times.slice(1,index)];
  if(priorTimes.some((t,i)=>t<s.start||t>=s.end||(i>0&&t<=priorTimes[i-1]!)))return null;
  if(last<s.end){
    if(!edits.length||!visible(poses,s.start,s.end))return null;
    return {poses,...edits[0]!,edits,reason:'Normalize floating-point drift at the first pose boundary without changing authored timing.'};
  }
  const prev=index===1?s.start:previous;
  const first=Math.max(Math.ceil((s.end-.5)*1000),Math.floor(prev*1000)+1);
  for(let ms=first;ms<s.end*1000&&ms<first+501;ms++){
    const to=ms/1000,m=matches[index]!,after=m[1]+String(to)+m[3];
    if(after.length>200)continue;
    const candidate=poses.slice();candidate[index]=after;
    if(visible(candidate,s.start,s.end)){
      const lastEdit={index,before:s.poses[index]!,after,from:last,to};
      return {poses:candidate,...lastEdit,edits:[...edits,lastEdit],reason:'Correct the excluded final pose boundary and any negligible first-boundary drift while preserving visible frames for all states at 24 and 30 fps.'};
    }
  }
  return null;
}

export function proposeFinalPoseRepairs(source:Draft,selected?:ReadonlySet<string>){
  const draft=structuredClone(source),changes:PoseTimingChange[]=[];
  const counts=new Map<string,number>();
  const count=(key:string)=>counts.set(key,(counts.get(key)??0)+1);
  const key=poseRepairId;
  for(const scene of draft.scenes){
    if(!scene.production)continue;
    count('scene:'+scene.production.id);
    for(const shot of scene.production.shots){count('shot:'+shot.id);for(const sequence of shot.sequences??[])count('sequence:'+sequence.id);}
  }
  for(const scene of draft.scenes)for(const shot of scene.production?.shots??[])for(const sequence of shot.sequences??[]){
    const sceneId=scene.production!.id,id=key(sceneId,shot.id,sequence.id);
    if(counts.get('scene:'+sceneId)!==1||counts.get('shot:'+shot.id)!==1||counts.get('sequence:'+sequence.id)!==1||(selected&&!selected.has(id)))continue;
    const fix=proposeFinalPoseTiming(sequence);
    if(!fix)continue;
    sequence.poses=fix.poses;
    const {poses,...values}=fix;
    changes.push({id,sceneId,shotId:shot.id,sequenceId:sequence.id,scene:scene.title,shot:shot.title,sequence:sequence.name,...values});
  }
  return {draft,changes};
}
