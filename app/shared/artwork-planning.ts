import type {Draft} from './creative.ts';
import {visualStateDescription} from './sequences.ts';
export const requiredAppearanceFields=['Age','Hair','Clothing','Physical appearance'] as const;
// A deterministic placeholder check, not a semantic or artistic assessment.
export function concreteVisualDescription(value:unknown):boolean{
  if(typeof value!=='string')return false;
  const normalized=value.trim().toLowerCase().replace(/[.!?]+$/,'').replace(/\s+/g,' ');
  return !!normalized&&!/^(?:static(?: composition| shot| pose)?|still(?: image| shot| composition| pose)?|same(?: as (?:before|previous|above))?|unchanged|no change|n\/?a|none|tbd|todo|placeholder|pending(?: scene planning)?|awaiting shot planning|action|pose|unknown|not specified|unspecified|complete full-frame illustration for .+)$/.test(normalized);
}
export function missingAppearance(fields:Record<string,string>|undefined){
  return requiredAppearanceFields.filter(key=>!concreteVisualDescription(fields?.[key]));
}
export function invalidArtworkStates(draft:Draft|null|undefined){
  const issues:{sceneId:string;shotId:string;sequenceId:string;index:number;description:string;message:string}[]=[];
  for(const scene of draft?.scenes??[])for(const shot of scene.production?.shots??[])for(const sequence of shot.sequences??[]){
    if(!sequence.fullFrame||!['static','frames'].includes(sequence.method))continue;
    // stateDirections.state is a lookup key; a still's actual artwork is sequence.description.
    const states=sequence.method==='static'?[sequence.description]:(sequence.poses??[]).map(visualStateDescription);
    states.forEach((description,index)=>{
      if(!concreteVisualDescription(description))issues.push({sceneId:scene.production!.id,shotId:shot.id,sequenceId:sequence.id,index,description,message:scene.title+' / '+shot.title+' / state '+(index+1)+': describe the visible subject, pose, action or concrete still result.'});
    });
  }
  return issues;
}
