/**
 * Unsaved Creative Studio edits, one working copy per project, so they survive leaving the planner and reloading.
 * Memory covers in-app navigation; browser storage covers reloads. Nothing here is saved to the project until the user saves it.
 */
export type PlanStash<Config=unknown,Draft=unknown>={
  /** The saved version the edits started from. */
  version:number;
  baseConfig:Config;baseDraft:Draft|null;
  config:Config;draft:Draft|null;editJson:string|null;
};
type Storage=Pick<globalThis.Storage,'getItem'|'setItem'|'removeItem'>;

export function createPlanStash(storage:()=>Storage|undefined){
  const memory=new Map<string,PlanStash>(),unstored=new Set<string>();
  const name=(project:string)=>'wanderer.planEdits.'+project;
  return {
    /** The working copy for a project, unless the saved plan is older than the one it was based on. */
    read<Config,Draft>(project:string,savedVersion:number):PlanStash<Config,Draft>|null{
      let found=memory.get(project)??null;
      if(!found)try{found=JSON.parse(storage()?.getItem(name(project))??'null') as PlanStash|null;}catch{found=null;}
      if(!found||!Number.isSafeInteger(found.version)||found.version>savedVersion||!found.config)return null;
      return found as PlanStash<Config,Draft>;
    },
    write(project:string,value:PlanStash){
      memory.set(project,value);
      try{
        const target=storage();if(!target)throw new Error('No storage');
        target.setItem(name(project),JSON.stringify(value));unstored.delete(project);
      }catch{
        unstored.add(project);
        // Do not leave an older copy behind that a reload would present as the latest edits.
        try{storage()?.removeItem(name(project));}catch{/* storage unavailable */}
      }
    },
    drop(project:string){
      memory.delete(project);unstored.delete(project);
      try{storage()?.removeItem(name(project));}catch{/* storage unavailable */}
    },
    /** True when a reload would lose edits because the browser could not store them. */
    atRisk:()=>unstored.size>0,
  };
}

export const planStash=createPlanStash(()=>typeof localStorage==='undefined'?undefined:localStorage);
if(typeof window!=='undefined')window.addEventListener('beforeunload',event=>{if(planStash.atRisk())event.preventDefault();});
