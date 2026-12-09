import { OctagonAlert } from 'lucide-react';
import type { Issue } from '../shared/creative-review.ts';

// Plain-language next step for each blocking issue code. The code is the first item of the issue id.
const resolutions:Record<string,string>={
  'story-incomplete':'Fill in the hook and story arc, then Save Script Draft.',
  'factual-script':'Add narration or dialogue to this scene, then save the script.',
  'dialogue-disabled':'Remove this shot’s dialogue, or turn dialogue on in the brief, then save.',
  'character-appearance':'Open Visual Identity, expand the character, and fill the listed fields with concrete visible facts (for example an age range such as “early 30s”). Then Save Visual Identity.',
  'identity-description':'Open Visual Identity, expand the item, write its appearance or description, then Save Visual Identity.',
  'identity-id':'Two entries share an identity, or one has none. Rename or remove the duplicate in Visual Identity, then save.',
  'scene-total':'Change scene lengths in Script Writing so they add up to the brief duration, or change the brief duration in Research & Ideas. Then save.',
  'shot-total':'In Scene & Shot Planning, change this scene’s shot lengths so they equal the scene duration, then save.',
  'directions-incomplete':'In Scene & Shot Planning, complete the beat and the shot, art, motion, transition and audio directions, then save.',
  'reviewed-source':'Cite a verified source for this scene in Script Writing, or verify one in Research & Ideas, then save.',
  'visual-state-description':'In Scene & Shot Planning, replace the placeholder with a concrete description of this visual state, then save.',
  'motion-interval':'In Scene & Shot Planning, move this motion inside the shot’s time range, then save.',
};
function codeOf(issue:Issue){
  try{const parsed=JSON.parse(issue.id??'');return Array.isArray(parsed)&&typeof parsed[0]==='string'?parsed[0]:'';}catch{return '';}
}
// Shows the blocking issues that belong to one tab, with the next step, so the fix is visible where it is made.
export function TabBlockers({issues,area,tab}:{issues:Issue[];area:Issue['area'];tab:string}){
  const blocking=issues.filter(i=>i.severity==='Blocking'&&i.area===area);
  if(!blocking.length)return null;
  return <div className="ready-block tab-blockers" role="alert">
    <h4><OctagonAlert size={15}/> {blocking.length} blocking {blocking.length===1?'issue':'issues'} to fix in {tab}</h4>
    <ul className="scene-block-list">{blocking.map((issue,i)=><li key={i} className="scene-block-row">
      <div className="scene-block-row-main"><strong>{issue.text}</strong><small>How to resolve: {resolutions[codeOf(issue)]??'Fix the item above, then save.'}</small></div>
    </li>)}</ul>
  </div>;
}
