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
