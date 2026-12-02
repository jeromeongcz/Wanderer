/** Sequence v1 extends V2 shots without changing stored legacy plans. All times are shot-relative seconds. */
export const sequenceKinds=['background','midground','foreground','character','expression','face','mouth','object','environment','camera','lighting','narration','dialogue','music','ambience','sound'] as const;
export const sequenceMethods=['static','frames','procedural','layered','rig','audio','unsupported'] as const;
export type SequenceKind=typeof sequenceKinds[number];
export type SequenceMethod=typeof sequenceMethods[number];
export type Sequence={
  id:string; name:string; kind:SequenceKind; subjectId:string; track:string;
  start:number; end:number; speed:number; loop:boolean; hold:boolean;
  method:SequenceMethod; perspective:string; description:string; action:string;
  positive:string; negative:string; alpha:boolean; poses:string[]; frameHint:number;
  continuity:string; reuseKey:string;
};
export const wantsSequences=(fields?:Record<string,string>)=>fields?.['Production plan format']?.trim().toLowerCase()==='sequences';
export const newSequence=(seconds:number):Sequence=>({id:crypto.randomUUID(),name:'Background',kind:'background',subjectId:'',track:'background',start:0,end:seconds,speed:1,loop:false,hold:false,method:'static',perspective:'',description:'',action:'',positive:'',negative:'',alpha:false,poses:[],frameHint:1,continuity:'',reuseKey:''});
export function cutSequences(sequences:Sequence[]|undefined,start:number,end:number,copy=false){
  return sequences?.filter(s=>s.start<end&&s.end>start).map(s=>({...s,...(copy?{id:crypto.randomUUID()}:{}),start:Math.max(s.start,start)-start,end:Math.min(s.end,end)-start}));
}

// How many still images one sequence asks for. The server plans with this same rule, so Shot Planning shows the real number.
export const qualityCaps:Record<string,number>={Draft:4,Cinematic:8,Premium:12};
const actionFrames=(s:Sequence)=>/walk|run/.test(s.action.toLowerCase())?8:/idle|breathe/.test(s.action.toLowerCase())?4:6;
export function plannedFrames(s:Sequence,quality:string):{count:number;why:string}{
  if(s.method==='static')return {count:1,why:'A static sequence uses one image.'};
  if(s.method!=='frames')return {count:0,why:s.method==='unsupported'?'This method cannot be produced here.':`The ${s.method} method asks for no separate frame images.`};
  const poses=new Set(s.poses).size,cap=qualityCaps[quality]??8,asked=s.frameHint||actionFrames(s),length=Math.max(2,Math.ceil((s.end-s.start)*s.speed*8));
  const count=Math.min(Math.max(2,poses),cap,Math.max(2,asked),length);
  const why=count===Math.max(2,poses)&&count<Math.max(2,asked)?(poses<2?'Add one different pose line per image (two images is the minimum).':`Limited by your ${poses} different pose lines. Identical lines count once.`)
    :count===cap&&cap<asked?`Limited to ${cap} by ${quality} quality.`
    :count===length&&length<asked?`Limited by the sequence length: about 8 images per second.`
    :s.frameHint?'Matches your suggested number of images.':'Based on the action, because Suggested images is 0.';
  return {count,why};
}
