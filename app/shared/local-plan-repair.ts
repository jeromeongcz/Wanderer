import {safeMotionLink,evaluateMotionAtExportRates,motionLinkRepairId} from './motion-coverage.ts';
import {proposeActionSchedule} from './action-schedule-repair.ts';
import type {Draft} from './creative.ts';
import {proposeFinalPoseRepairs,type PoseTimingChange} from './pose-timing-repair.ts';
import {staticHoldSpeedRepair} from './actions.ts';
import {fullFrameHintRepair} from './sequences.ts';
import {inspectShotIdentityReferences} from './identity-reference-repair.ts';

type TechnicalEdit={index:number;field:string;before:string;after:string};
export type LocalRepairChange=Omit<PoseTimingChange,'edits'|'index'|'from'|'to'>&{edits:(TechnicalEdit|PoseTimingChange['edits'][number])[]};
const display=(v:unknown)=>v===undefined?'Missing':(JSON.stringify(v)??String(v));

/** One selection and apply path for independently safe corrections.
 * Do not change identity IDs or authored motion. Technical fields are eligible
 * only where their value is uniquely determined by existing production rules. */
export function proposeLocalRepairs(source:Draft,selected?:ReadonlySet<string>){
  const {draft,changes:poses}=proposeFinalPoseRepairs(source,selected);
  const changes:LocalRepairChange[]=[...poses];
  const manual:{id:string;sceneId:string;shotId?:string;sequenceId?:string;text:string}[]=[];
  const reported=new Set<string>();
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
  const duplicate=(kind:string,id:string,sceneId:string,shotId?:string,sequenceId?:string)=>{
    const key=kind+':'+id;
    if((counts.get(key)??0)<=1||reported.has(key))return false;
    reported.add(key);manual.push({id:JSON.stringify(['duplicate-id',kind,id]),sceneId,shotId,sequenceId,text:'Duplicate '+kind+' ID '+id+'. Existing artwork and action links may share this identifier; review the affected entries before changing it.'});
    return true;
  };
  for(const scene of draft.scenes){
    if(!scene.production)continue;
    duplicate('scene',scene.production.id,scene.production.id);
    for(const shot of scene.production.shots){
      duplicate('shot',shot.id,scene.production.id,shot.id);
      const intents=new Set<string>();
      for(const intent of shot.motionIntents??[]){
        if(intents.has(intent.id)){
          const id=JSON.stringify(['duplicate-motion-intent',scene.production.id,shot.id,intent.id]);
          if(!reported.has(id)){reported.add(id);manual.push({id,sceneId:scene.production.id,shotId:shot.id,text:'Duplicate motion intent ID '+intent.id+'. Review both authored movement entries before choosing a distinct identifier.'});}
        }
        intents.add(intent.id);
      }
      for(const seq of shot.sequences??[]){
        duplicate('sequence',seq.id,scene.production.id,shot.id,seq.id);
        if(seq.actionSchemaVersion===1&&Array.isArray(seq.actions))for(const a of seq.actions)duplicate('action',a.id,scene.production.id,shot.id,seq.id);
      }
    }
  }
  for(const scene of draft.scenes){
    if(!scene.production||counts.get('scene:'+scene.production.id)!==1)continue;
    const sceneId=scene.production.id;
    for(const shot of scene.production.shots){
      if(counts.get('shot:'+shot.id)!==1)continue;
      const identity=inspectShotIdentityReferences(draft,scene,shot);
      const groupId=JSON.stringify(['identity-references',sceneId,shot.id]);
      const ambiguousScope=(shot.sequences??[]).some(seq=>counts.get('sequence:'+seq.id)!==1||(seq.actionSchemaVersion===1&&Array.isArray(seq.actions)&&seq.actions.some(a=>counts.get('action:'+a.id)!==1)));
      if(identity.unresolved.length||ambiguousScope){
        if(identity.unresolved.length||identity.edits.length)manual.push({id:groupId,sceneId,shotId:shot.id,text:scene.title+': '+shot.title+' · identity references require review: '+[...identity.unresolved.map(x=>x.field+' '+x.value),...(ambiguousScope?['duplicate sequence/action scope']:[]),...identity.edits.map(x=>x.field+' has a possible registered match')].join('; ')});
      }else if(identity.edits.length&&(!selected||selected.has(groupId))){
        changes.push({id:groupId,sceneId,shotId:shot.id,sequenceId:'',scene:scene.title,shot:shot.title,sequence:'Identity references',before:identity.edits[0]!.before,after:identity.edits[0]!.after,edits:identity.edits,reason:'Resolve exact, unique registered identity aliases in their existing scene and shot scope. No identity, role or reference artwork is replaced.'});
        Object.assign(shot,identity.shot);
      }
      const schedule=proposeActionSchedule(shot);
      const scheduleId=JSON.stringify(['action-schedule',sceneId,shot.id]);
      if(schedule.conflicts.length){
        if(ambiguousScope||!schedule.edits.length)manual.push({id:scheduleId,sceneId,shotId:shot.id,text:scene.title+' / '+shot.title+': '+schedule.conflicts.join('; ')+'. '+(ambiguousScope?'Duplicate sequence/action scope.':schedule.reason)});
        else if(!selected||selected.has(scheduleId)){
          const edits=schedule.edits.map((e,index)=>({index,field:e.name+' · scheduled interval',before:display(e.before),after:display(e.after)}));
          changes.push({id:scheduleId,sceneId,shotId:shot.id,sequenceId:'',scene:scene.title,shot:shot.title,sequence:'Action scheduling',before:edits[0]!.before,after:edits[0]!.after,edits,reason:schedule.reason});
          for(const e of schedule.edits){const action=shot.sequences?.find(s=>s.id===e.sequenceId)?.actions?.find(a=>a.id===e.actionId);if(action)action.timing=e.after;}
        }
      }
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
  return {draft,changes,manual};
}

/** Motion-only repair uses the same receipt/apply contract as local timing fixes.
 * No timing, visibility, creative descriptions or artwork metadata are changed. */
export function proposeMotionLinkRepairs(source:Draft,selected?:ReadonlySet<string>){
 const draft=structuredClone(source),changes:LocalRepairChange[]=[];
 const ids=draft.scenes.flatMap(s=>s.production?[s.production.id,...s.production.shots.flatMap(q=>[q.id,...(q.sequences??[]).map(x=>x.id)])]:[]);
 for(const scene of draft.scenes){
  if(!scene.production||ids.filter(id=>id===scene.production!.id).length!==1)continue;
  for(const shot of scene.production.shots){
   if(ids.filter(id=>id===shot.id).length!==1)continue;
   for(const intent of shot.motionIntents??[]){
    if(shot.motionIntents!.filter(x=>x.id===intent.id).length!==1)continue;
    const sequenceId=safeMotionLink(intent,shot.sequences??[]);
    if(!sequenceId||ids.filter(id=>id===sequenceId).length!==1)continue;
    const id=motionLinkRepairId(scene.production.id,shot.id,intent.id);
    if(selected&&!selected.has(id))continue;
    const edit={index:0,field:'Movement link · '+intent.visible,before:display(intent.sequenceIds??[]),after:display([sequenceId])};
    changes.push({id,sceneId:scene.production.id,shotId:shot.id,sequenceId,scene:scene.title,shot:shot.title,sequence:'Motion intention',before:edit.before,after:edit.after,edits:[edit],reason:'Link the unique complete composition with temporal coverage at both export rates. Creative meaning and actual artwork remain unverified.'});
    intent.sequenceIds=[sequenceId];
    const result=evaluateMotionAtExportRates(intent,shot.sequences??[]);
    intent.coverage=result.coverage;intent.reason=result.reason;
   }
  }
 }
 return {draft,changes,manual:[]};
}
