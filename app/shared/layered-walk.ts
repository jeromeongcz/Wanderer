import {defaultClip,defaultKey,neutral} from './animation-v2.ts';
import type {AnimationSpec,Track} from './animation-v2.ts';
import type {Composition,Layer} from './visual-production.ts';

export const walkRoles=['body','leftLeg','rightLeg','leftArm','rightArm'] as const;
type WalkRole=typeof walkRoles[number];
export type WalkRig=Partial<Record<WalkRole,string>>;
export const walkLabels:Record<WalkRole,string>={body:'Body',leftLeg:'Left leg',rightLeg:'Right leg',leftArm:'Left arm',rightArm:'Right arm'};

export function walkBlocker(doc:AnimationSpec,art:Composition,rig:WalkRig){
  if(!rig.body||!rig.leftLeg||!rig.rightLeg)return 'Choose a body and two separate leg layers.';
  if(doc.seconds<.25)return 'This shot is too short for a walk cycle.';
  const targets=walkRoles.flatMap(role=>rig[role]?[rig[role]!]:[]);
  if(targets.length!==new Set(targets).size)return 'Choose a different layer for each part.';
  const byId=new Map(art.layers.map(l=>[l.id,l])),body=byId.get(rig.body);
  if(!body?.visible||body.kind!=='Character')return 'Choose a visible Character layer for the body.';
  const valid=(l?:Layer)=>l?.visible&&l.kind==='Character'&&(!l.identityId||!body.identityId||l.identityId===body.identityId);
  if(targets.some(id=>!valid(byId.get(id))))return 'Use visible Character layers from the same character.';
  const parents=new Map(doc.character?.attachments.map(a=>[a.child,a.parent]));
  if(parents.has(body.id))return 'Choose an independent body layer, not an attached part.';
  if(targets.slice(1).some(id=>parents.has(id)&&parents.get(id)!==body.id))
    return 'A selected limb has a different parent. Correct its attachment first.';
  const selectedTracks=doc.tracks.filter(t=>targets.includes(t.target));
  if(selectedTracks.some(t=>t.locked||t.hidden||t.clips.length))return 'A selected layer already has motion or a locked or hidden track.';
  if(doc.tracks.length+targets.length-selectedTracks.length>32||doc.tracks.flatMap(t=>t.clips).reduce((sum,c)=>sum+c.keys.length,0)+targets.length*9>1000)
    return 'This shot has reached its track or keyframe limit.';
  const toAttach=targets.slice(1).filter(id=>!parents.has(id)).length;
  if(parents.size+toAttach>31)return 'This shot has reached its attachment limit.';
  return '';
}

export function applyLayeredWalk(doc:AnimationSpec,art:Composition,rig:WalkRig,pace:number,strength:number):AnimationSpec{
  const blocked=walkBlocker(doc,art,rig);
  if(blocked)throw new Error(blocked);
  if(!Number.isFinite(pace)||pace<.6||pace>1.8||!Number.isFinite(strength)||strength<.4||strength>1.4)
    throw new Error('Choose a supported pace and stride strength.');
  const count=Math.max(1,Math.round(doc.seconds*pace)),cycle=doc.seconds/count;
  const setup=doc.character??{attachments:[],poses:[]};
  const attachments=[...setup.attachments],tracks=[...doc.tracks];
  const leg=[-24,-11,3,17,24,11,-3,-17,-24],lift=[0,0,0,0,0,-.012,-.035,-.016,0];
  const bob=[-.008,0,-.022,-.012,-.008,0,-.022,-.012,-.008];
  for(const role of walkRoles){
    const target=rig[role];
    if(!target)continue;
    if(role!=='body'&&!attachments.some(a=>a.child===target))attachments.push({child:target,parent:rig.body!});
    const keys=bob.map((y,i)=>{
      const phase=(role==='rightLeg'||role==='rightArm')?(i+4)%8:i;
      const transform=role==='body'?{...neutral,y,rotation:[0,1.4,2,1.4,0,-1.4,-2,-1.4,0][i]!}:
        {...neutral,rotation:leg[phase]!*(role.endsWith('Arm')?-.62:1),y:role.endsWith('Arm')?0:lift[phase]!};
      return defaultKey(i===8?cycle:i*cycle/8,transform);
    });
    const clip={...defaultClip(doc.seconds),loop:count>1,intensity:strength,keys};
    const index=tracks.findIndex(t=>t.target===target);
    const track:Track=index<0?{id:crypto.randomUUID(),target,name:'Walk · '+walkLabels[role],hidden:false,locked:false,clips:[clip]}:
      {...tracks[index]!,clips:[clip]};
    if(index<0)tracks.push(track);else tracks[index]=track;
  }
  return {...doc,tracks,character:{...setup,attachments}};
}
