export const motionTypes=['walk','run','stair-descent','climb','turn','reach','speak','react','blink','idle','lift','interact','environment-motion','other'] as const;
export type MotionType=typeof motionTypes[number];
export type MotionIntent={
  /** Open-ended creative direction; executable actions retain their own verified method taxonomy. */
  id:string; subjectId:string; type:string; visible:string; start:number; end:number;
  evidence:string; importance:'required'|'optional'; actionIds:string[]; sequenceIds?:string[];
  coverage:'covered'|'unresolved'; reason:string;
};
