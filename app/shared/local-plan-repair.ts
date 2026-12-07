import type {Draft} from './creative.ts';
import {proposeFinalPoseRepairs,type PoseTimingChange} from './pose-timing-repair.ts';
import {staticHoldSpeedRepair} from './actions.ts';
import {fullFrameHintRepair} from './sequences.ts';

type TechnicalEdit={index:number;field:string;before:string;after:string};
export type LocalRepairChange=Omit<PoseTimingChange,'edits'|'index'|'from'|'to'>&{edits:(TechnicalEdit|PoseTimingChange['edits'][number])[]};
const display=(v:unknown)=>v===undefined?'Missing':(JSON.stringify(v)??String(v));

/** One selection and apply path for independently safe corrections.
 * Do not change identity IDs or authored motion. Technical fields are eligible
 * only where their value is uniquely determined by existing production rules. */
export function proposeLocalRepairs(source:Draft,selected?:ReadonlySet<string>){
  const {draft,changes:poses}=proposeFinalPoseRepairs(source,selected);
  const changes:LocalRepairChange[]=[...poses];
  const counts=new Map<string,number>();
  const count=(key:string)=>counts.set(key,(counts.get(key)??0)+1);
  for(const scene of draft.scenes){
    if(!scene.production)continue;
    count('scene:'+scene.production.id);
    for(const shot of scene.production.shots){
      count('shot:'+shot.id);
      for(const seq of shot.sequences??[]){
        count('sequence:'+seq.id);
        if(seq.actionSchemaVersion===1&&Array.isArray(seq.actions))for(const action of seq.actions)count('action:'+action.id);
      }
    }
  }
  for(const scene of draft.scenes){
    if(!scene.production||counts.get('scene:'+scene.production.id)!==1)continue;
    const sceneId=scene.production.id;
    for(const shot of scene.production.shots){
      if(counts.get('shot:'+shot.id)!==1)continue;
      for(const seq of shot.sequences??[]){
        if(counts.get('sequence:'+seq.id)!==1)continue;
        const add=(code:string,field:string,before:unknown,after:number,reason:string,apply:()=>void,actionId?:string)=>{
          const id=JSON.stringify([code,sceneId,shot.id,seq.id,...(actionId?[actionId]:[])]);
          if(selected&&!selected.has(id))return;
          const edit={index:0,field,before:display(before),after:String(after)};
          changes.push({id,sceneId,shotId:shot.id,sequenceId:seq.id,scene:scene.title,shot:shot.title,sequence:seq.name,before:edit.before,after:edit.after,edits:[edit],reason});
          apply();
        };
        const hint=fullFrameHintRepair(seq);
        if(hint!==null)add('derived-frame-hint','Suggested images',seq.frameHint,hint,'A complete shot uses every distinct authored visual state (or one still); the image count is unchanged.',()=>{seq.frameHint=hint;});
        if(seq.actionSchemaVersion!==1||!Array.isArray(seq.actions))continue;
        for(const action of seq.actions){
          if(!action.timing||counts.get('action:'+action.id)!==1)continue;
          const speed=staticHoldSpeedRepair(action);
          if(speed!==null)add('static-hold-speed',action.name+' · playback speed',action.speed,speed,'A static held interval does not use motion speed. Restore the valid neutral rate without changing its timing.',()=>{action.speed=speed;},action.id);
        }
      }
    }
  }
  return {draft,changes};
}
