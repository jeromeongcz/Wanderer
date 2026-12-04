export const motionTypes=['walk','run','stair-descent','climb','turn','reach','speak','react','blink','idle','lift','interact','environment-motion','other'] as const;
export type MotionType=typeof motionTypes[number];
export type MotionIntent={
  id:string; subjectId:string; type:MotionType; visible:string; start:number; end:number;
  evidence:string; importance:'required'|'optional'; actionIds:string[];
  coverage:'covered'|'unresolved'; reason:string;
};
