import type {Draft} from './creative.ts';
import type {Sequence} from './sequences.ts';
import {newSequence} from './sequences.ts';

export type ScenePlanRepair={draft:Draft;backgrounds:number;motions:number};

/** Repair only the two sequence-readiness failures that have a lossless local fix. */
export function repairScenePlan(source:Draft):ScenePlanRepair{
  const draft=structuredClone(source);
  let backgrounds=0,motions=0;
  for(const scene of draft.scenes){
    const environment=draft.environments.find(item=>item.name===scene.environment);
    for(const shot of scene.production?.shots??[]){
      const sequences=shot.sequences??[];
      if(!sequences.some(s=>s.kind==='background'&&s.start===0&&s.end===shot.seconds&&['static','frames'].includes(s.method))){
        const background=newSequence(shot.seconds);
        background.subjectId=environment?.identity?.id??'';
        background.description=(shot.fields.Background?.trim()||environment?.description?.trim()||scene.environment||'Shot setting').slice(0,500);
        let track='background-base',suffix=1;
        while(sequences.some(s=>s.track===track))track=`background-base-${++suffix}`;
        background.track=track;
        sequences.unshift(background);
        backgrounds++;
      }
      shot.sequences=sequences.map(sequence=>{
        if(!['rig','layered'].includes(sequence.method))return sequence;
        const states=sequence.actions?.flatMap(action=>action.visualStates?.map(state=>state.description.trim()).filter(Boolean)??[])??[];
        const poses=[...new Set((sequence.poses.length>=2?sequence.poses:states).map(pose=>pose.trim()).filter(Boolean))];
        if(poses.length<2)return sequence;
        motions++;
        return {...sequence,method:'frames',poses:poses.slice(0,24),frameHint:Math.max(2,sequence.frameHint),
          actions:sequence.actions?.map(action=>['rig','layered'].includes(action.productionMethod)?{...action,productionMethod:'frames'}:action)} as Sequence;
      });
    }
  }
  return {draft,backgrounds,motions};
}
