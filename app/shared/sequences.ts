import {creativeTextSafetyMax} from './creative-text.ts';
import type {ActionCycle, StructuredAction} from './actions.ts';
/** Sequence v1 extends V2 shots without changing stored legacy plans. All times are shot-relative seconds. */
export const sequenceKinds=['background','midground','foreground','character','expression','face','mouth','object','environment','camera','lighting','narration','dialogue','music','ambience','sound'] as const;
export const sequenceMethods=['static','frames','procedural','layered','rig','audio','unsupported'] as const;
export type SequenceKind=typeof sequenceKinds[number];
export type SequenceMethod=typeof sequenceMethods[number];
export const visualChangeMagnitudes=['unknown','subtle','structural','new-composition'] as const;
export const staticVisualState='Static composition';
/** Complete composition descriptions are distinct from their stored timestamp prefix. */
export const fullFrameDescriptionMax=creativeTextSafetyMax;
export const fullFramePoseLineMax=fullFrameDescriptionMax+32;
export type SubjectStateOverride={identityId:string;appearance?:string;clothing?:string;pose?:string;placement?:string;expression?:string};
export type VisualStateDirection={subjectStates?:SubjectStateOverride[];state:string;stateId?:string;primaryConditioningId?:string;manualOverride?:boolean;shotDescription?:string;change:typeof visualChangeMagnitudes[number];preserve:string;visibleSubjectIds?:string[];focus?:string;placement?:string;framing?:string;visibleText?:string;expression?:string;changes?:string;composition?:string;foreground?:string;midground?:string;background?:string;lighting?:string;atmosphere?:string;perspective?:string;cameraDirection?:string;continuity?:string};
export type Sequence={
  id:string; name:string; kind:SequenceKind; subjectId:string; track:string;
  /** A background-kind sequence whose images contain the complete shot composition. */
  fullFrame?:boolean;
  start:number; end:number; speed:number; loop:boolean; hold:boolean;
  method:SequenceMethod; perspective:string; description:string; action:string;
  positive:string; negative:string; alpha:boolean; poses:string[]; frameHint:number;
  continuity:string; reuseKey:string;
  /** Optional persistent occurrence IDs, scoped to this sequence. Legacy plans use deterministic occurrence IDs. */
  visualStateIds?:string[];
  /** Directions prefer occurrence IDs; legacy unique descriptions remain compatible. */
  stateDirections?:VisualStateDirection[];
  /** Optional structured-action v1 extension. Omitted for legacy sequences. */
  actionSchemaVersion?:number; actions?:StructuredAction[]; actionCycle?:ActionCycle;
};
export const wantsSequences=(fields?:Record<string,string>)=>fields?.['Production plan format']?.trim().toLowerCase()==='sequences';
export const newSequence=(seconds:number):Sequence=>({id:crypto.randomUUID(),name:'Background',kind:'background',subjectId:'',track:'background',start:0,end:seconds,speed:1,loop:false,hold:false,method:'static',perspective:'',description:'',action:'',positive:'',negative:'',alpha:false,poses:[],frameHint:1,continuity:'',reuseKey:''});
const timedLine=/^\s*(\d+(?:\.\d+)?)\s*s?\s*[-:—]\s*(.+)$/;
export const visualStateDescription=(pose:string)=>pose.trim().replace(timedLine,'$2').trim();
export const visualStateId=(s:Sequence,index:number)=>s.visualStateIds?.[index]??'state-'+(index+1);
export function stateDirectionAt(s:Sequence,index:number){
 const state=s.method==='static'?staticVisualState:visualStateDescription(s.poses[index]??'');
 const explicit=s.stateDirections?.find(d=>d.stateId===visualStateId(s,index));
 if(explicit)return explicit;
 const matches=s.method==='static'?1:s.poses.filter(p=>visualStateDescription(p)===state).length;
 return matches===1?s.stateDirections?.find(d=>!d.stateId&&d.state===state):undefined;
}
export function ambiguousStateDirections(s:Sequence){
 return s.method==='frames'&&!!s.stateDirections?.some(d=>!d.stateId&&s.poses.filter(p=>visualStateDescription(p)===d.state).length>1);
}
/** Edit one occurrence without guessing identity from mutable prose. New rows get fresh IDs. */
export function editVisualState(s:Sequence,index:number,pose:string|null,makeId:()=>string=()=>crypto.randomUUID()):Partial<Sequence>{
 const ids=s.poses.map((_,i)=>visualStateId(s,i)),poses=s.poses.slice();
 const directions=s.poses.flatMap((_,i)=>{const d=stateDirectionAt(s,i);return d?[{...d,stateId:ids[i]!}]:[];});
 if(index===poses.length&&pose!==null){poses.push(pose);ids.push(makeId());}
 else if(index>=0&&index<poses.length){
   const id=ids[index];
   if(pose===null){poses.splice(index,1);ids.splice(index,1);}
   else poses[index]=pose;
   const dir=directions.find(d=>d.stateId===id);
   if(dir&&pose!==null)dir.state=visualStateDescription(pose);
 }
 return {poses,visualStateIds:ids,stateDirections:directions.filter(d=>ids.includes(d.stateId))};
}
export function stateProgression(s:Sequence){
 const states=s.poses.map(visualStateDescription);return states.map((state,i)=>{const match=s.poses[i]?.match(timedLine);const direction=stateDirectionAt(s,i);return {state,index:i,stateId:visualStateId(s,i),role:i===0?'initial':i===states.length-1?'final':'intermediate',at:match?Number(match[1]):s.start+(s.end-s.start)*i/Math.max(states.length,1),change:i===0?'new-composition':direction?.change??'unknown',preserve:direction?.preserve??''};});
}
export function trimSequence(s:Sequence,from:number,to:number,offset=0):Sequence{
  const first=Math.max(s.start,from),last=Math.min(s.end,to);
  const clip={...s,start:first-offset,end:last-offset};
  if(s.actionSchemaVersion===1&&s.actions){
    const shift=(first-s.start)*s.speed,limit=(last-s.start)*s.speed;
    if(s.actionCycle){const duration=s.actionCycle.duration;clip.actionCycle={...s.actionCycle,phase:((s.actionCycle.phase+shift)%duration+duration)%duration};}
    else clip.actions=s.actions.flatMap((action):StructuredAction[]=>{
      if(action.timing.type==='event')return action.timing.at>=shift&&action.timing.at<limit?
        [{...action,timing:{...action.timing,at:action.timing.at-shift}}]:[];
      const start=Math.max(action.timing.start,shift),end=Math.min(action.timing.end,limit);
      return end>start?[{...action,timing:{...action.timing,start:start-shift,end:end-shift}}]:[];
    });
  }
  if(s.method!=='frames'||!s.poses.length)return clip;
  const keys=s.poses.map(p=>p.match(timedLine)).map((m,index)=>m?{at:+m[1]!,pose:m[2]!,index}:null);
  if(!keys.every(k=>k!==null))return clip;
  if(keys[0]!.at!==s.start||keys.some((k,i)=>k.at>=s.end||i>0&&k.at<=keys[i-1]!.at))return clip;
  const active=keys.filter(k=>k.at<=first).at(-1)!;
  const retained=[{...active,at:first},...keys.filter(k=>k.at>first&&k.at<last)];
  const keepIds=!!s.visualStateIds||!!s.stateDirections?.some(d=>d.stateId);
  const ids=retained.map(k=>visualStateId(s,k.index));
  const directions=retained.flatMap(k=>{const d=stateDirectionAt(s,k.index);return d?[{...d,...(keepIds?{stateId:visualStateId(s,k.index)}:{})}]:[];});
  if(retained.length===1)return {...clip,...(keepIds?{visualStateIds:ids}:{}),stateDirections:s.stateDirections?directions.map(d=>({...d,state:staticVisualState})):undefined,method:'static',frameHint:1,poses:[active.pose],
    positive:[active.pose,s.positive].filter(Boolean).join(', ').slice(0,650),loop:false};
  return {...clip,...(keepIds?{visualStateIds:ids}:{}),poses:retained.map(k=>`${k.at-offset}s - ${k.pose}`),frameHint:retained.length,...(s.stateDirections?{stateDirections:directions}:{})};
}
export function cutSequences(sequences:Sequence[]|undefined,start:number,end:number,copy=false,remapped?:Map<string,string>){
  const clips=sequences?.filter(s=>s.start<end&&s.end>start).map(s=>trimSequence(s,start,end,start));
  if(!clips||!copy)return clips;
  const actionIds=new Map<string,string>();
  for(const s of clips)if(s.actionSchemaVersion===1)for(const action of s.actions??[])actionIds.set(action.id,crypto.randomUUID());
  for(const [before,after] of actionIds)remapped?.set(before,after);
  return clips.map(clipped=>{
    if(clipped.actionSchemaVersion!==1||!clipped.actions)return {...clipped,id:crypto.randomUUID()};
    const actions=clipped.actions.map(action=>({...structuredClone(action),id:actionIds.get(action.id)!,dependencies:Object.fromEntries(
      Object.entries(action.dependencies).map(([kind,ids])=>[kind,(ids as string[]).map(id=>actionIds.get(id)??id)])
    ) as StructuredAction['dependencies']}));
    return {...clipped,id:crypto.randomUUID(),actions};
  });
}

// How many still images one sequence asks for. The server plans with this same rule, so Shot Planning shows the real number.
export const qualityCaps:Record<string,number>={Draft:4,Cinematic:8,Premium:12};
const actionFrames=(s:Sequence)=>/walk|run/.test(s.action.toLowerCase())?8:/idle|breathe/.test(s.action.toLowerCase())?4:6;
/** Complete-shot artwork count is derived from authored visual states, never a hint.
 * Repair only a missing or invalid hint; retain every valid explicit setting. */
export function fullFrameHintRepair(s:Pick<Sequence,'fullFrame'|'kind'|'method'|'poses'|'frameHint'>):number|null{
  if(!s.fullFrame||s.kind!=='background'||(Number.isInteger(s.frameHint)&&s.frameHint>=0&&s.frameHint<=24))return null;
  if(s.method==='static')return 1;
  if(s.method!=='frames'||!Array.isArray(s.poses)||s.poses.some(p=>typeof p!=='string'||!visualStateDescription(p)))return null;
  const count=new Set(s.poses.map(p=>visualStateDescription(p).toLowerCase())).size;
  return count>=2&&s.poses.length<=24?s.poses.length:null;
}
export function plannedFrames(s:Sequence,quality:string):{count:number;why:string}{
  if(s.method==='static')return {count:1,why:'A static sequence uses one image.'};
  if(s.method!=='frames')return {count:0,why:s.method==='unsupported'?'This method cannot be produced here.':`The ${s.method} method asks for no separate frame images.`};
  if(s.fullFrame){
    return {count:s.poses.length,why:'A complete shot uses every authored visual-state occurrence.'};
  }
  const poses=new Set(s.poses).size,cap=qualityCaps[quality]??8,asked=s.frameHint||actionFrames(s),length=Math.max(2,Math.ceil((s.end-s.start)*s.speed*8));
  const count=Math.min(Math.max(2,poses),cap,Math.max(2,asked),length);
  const why=count===Math.max(2,poses)&&count<Math.max(2,asked)?(poses<2?'Add one different pose line per image (two images is the minimum).':`Limited by your ${poses} different pose lines. Identical lines count once.`)
    :count===cap&&cap<asked?`Limited to ${cap} by ${quality} quality.`
    :count===length&&length<asked?`Limited by the sequence length: about 8 images per second.`
    :s.frameHint?'Matches your suggested number of images.':'Based on the action, because Suggested images is 0.';
  return {count,why};
}
