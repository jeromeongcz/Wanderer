/** User assessment, never an inference from image generation or technical readiness. */
export const visualReviewCriteria=[
 {id:'composition',label:'Correct complete-shot composition',optional:false},
 {id:'state',label:'Current visual state is recognizable',optional:false},
 {id:'identity',label:'Character identity, clothing and proportions',optional:true},
 {id:'environment',label:'Environment, objects and lighting continuity',optional:true},
 {id:'framing',label:'Camera framing and subject placement',optional:false},
 {id:'progression',label:'Meaningful action progression versus preceding state',optional:true},
 {id:'reference',label:'No unwanted reference pose or background replication',optional:true},
 {id:'cropping',label:'No unintended cropping or missing required subjects',optional:false},
 {id:'text',label:'Required visible text or indicator is readable',optional:true},
] as const;
export type VisualReviewChoice='pass'|'issue'|'not-applicable';
export type VisualReview={basis:string;checks:Record<string,VisualReviewChoice>;notes:string;status:'accepted'|'needs-correction';reviewedAt:number;override?:{reason:string;acknowledgedAt:number}};
export function validateVisualReview(value:unknown,requiredCriteria:readonly string[]=[]){
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Review every visual criterion.');
 const record=value as Record<string,unknown>;
 if(Object.keys(record).length!==visualReviewCriteria.length)throw new Error('Review every visual criterion.');
 const checks:Record<string,VisualReviewChoice>={};
 for(const criterion of visualReviewCriteria){
   const choice=record[criterion.id];
   if(choice!=='pass'&&choice!=='issue'&&(choice!=='not-applicable'||!criterion.optional||requiredCriteria.includes(criterion.id)))throw new Error('Review '+criterion.label+'.');
   checks[criterion.id]=choice as VisualReviewChoice;
 }
 return {checks,status:Object.values(checks).includes('issue')?'needs-correction' as const:'accepted' as const};
}
