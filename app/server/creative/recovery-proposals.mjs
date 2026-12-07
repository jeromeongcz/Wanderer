import {createHash} from 'node:crypto';
import {proposeActionSchedule} from '../../shared/action-schedule-repair.ts';

const rows=x=>Array.isArray(x)?x:[];
const unique=values=>new Set(values).size===values.length;
const key=a=>a?.key??a?.id;
const stableId=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0,32);
const full=q=>q?.fullFrame===true&&q.kind==='background';
const field=(key,value)=>({key,value});
const deps=a=>['previous','next','concurrent','requires','conflicts'].flatMap(k=>rows(a.dependencies?.[k]));

/** Only propose a split when one shot contains multiple complete, zero-origin
 * compositions whose durations exactly cover the existing scene. Preserve
 * all sequences and actions, and refuse cross-group dependencies. Camera-only
 * rows immediately preceding a later composition are proposed with that group.
 * This is a review proposal, never an automatic edit or production approval. */
function splitScene(scene,environmentId,used){
 const shots=scene?.production?.shots;
 if(!Array.isArray(shots)||shots.length!==1)return null;
 const shot=shots[0],sequences=rows(shot.sequences),anchors=sequences.filter(full);
 if(anchors.length<2||!anchors.every(q=>q.start===0&&Number.isSafeInteger(q.end)&&q.end>0&&q.speed===1&&!q.loop)||anchors.reduce((n,q)=>n+q.end,0)!==scene.seconds)return null;
 if(!unique(sequences.map(q=>q.id))||sequences.some(q=>typeof q.id!=='string'||!q.id))return null;
 const groups=[];let pending=[];
 for(const q of sequences){
   if(full(q)){groups.push({anchor:q,sequences:[...pending,q]});pending=[];}
   else if(q.kind==='camera'&&q.method==='procedural'&&q.start===0&&!q.loop)pending.push(q);
   else return null; // Unclear ownership of overlays or speech: do not guess.
 }
 if(pending.length||groups.some(g=>g.sequences.length>2||g.sequences.some(q=>q.start<0||q.end>g.anchor.end)))return null;
 const groupActions=groups.map(g=>g.sequences.flatMap(q=>rows(q.actions)));
 const actionKeys=groupActions.flat().map(key);
 if(!unique(actionKeys)||actionKeys.some(x=>typeof x!=='string'||!x))return null;
 for(const actions of groupActions){
   const local=new Set(actions.map(key));
   if(actions.some(a=>deps(a).some(x=>!local.has(x))))return null;
 }
 const intents=groups.map(()=>[]);
 for(const intent of rows(shot.motionIntents)){
   const refs=rows(intent.sequenceIds),actions=rows(intent.actionIds);
   if(!refs.length&&!actions.length)return null;
   const matches=groups.flatMap((g,i)=>refs.every(x=>g.sequences.some(q=>q.id===x))&&actions.every(x=>groupActions[i].some(a=>key(a)===x))?[i]:[]);
   if(matches.length!==1||!Number.isFinite(intent.start)||!Number.isFinite(intent.end)||intent.start<0||intent.end>groups[matches[0]].anchor.end)return null;
   intents[matches[0]].push(intent);
 }
 // Keep original shot-specific prose, legacy motion, dialogue, assets and
 // reuse links with the original first shot for explicit human review. Never
 // duplicate or drop them across newly inferred shots.
 if(rows(shot.motions).some(m=>m.end>anchors[0].end||m.start<0))return null;
 const proposed=groups.map((g,i)=>{
   const first=i===0,cam=g.sequences.find(q=>q.kind==='camera');
   const title=first?shot.title:(cam?.name||g.anchor.name);
   let id=first?shot.id:stableId(scene.production.id,'recovered-shot',g.anchor.id);
   if(!first&&used.has(id))return null;
   used.add(id);
   const fields=first?shot.fields:[field('Objective',g.anchor.description||g.anchor.name),field('Poses',rows(g.anchor.poses).join('; ').slice(0,800)),field('Continuity',g.anchor.continuity??'')].filter(f=>f.value);
   return {...shot,id,title:String(title).slice(0,100),seconds:g.anchor.end,fields,objectIds:rows(shot.objectIds).filter(x=>x!==environmentId),
     dialogue:first?shot.dialogue:[],motions:first?shot.motions:[],assets:first?shot.assets:[],reuseIds:first?shot.reuseIds:[],
     sequences:g.sequences.map(q=>q.kind==='camera'?{...q,subjectId:''}:q),motionIntents:intents[i]};
 });
 if(proposed.some(x=>!x))return null;
 return {shots:proposed,summary:scene.title+': split '+shot.title+' into '+proposed.map(s=>s.title+' ('+s.seconds+'s)').join('; ')+'. Preserved all composition/action rows; confirm the proposed camera grouping, shot-specific directions and dialogue allocation. Original legacy motion, dialogue and asset links remain with the first shot.'};
}

/** A raw provider action key is temporary; map it solely for the shared
 * scheduler. Only write the proposed timing back to the raw candidate. */
function scheduleRawShot(shot){
 const sequences=rows(shot.sequences).map(q=>({...q,actions:rows(q.actions).map(a=>({...a,id:key(a)}))}));
 const result=proposeActionSchedule({...shot,sequences});
 if(!result.edits.length)return null;
 for(const edit of result.edits){
   const q=rows(shot.sequences).find(q=>q.id===edit.sequenceId);
   const action=rows(q?.actions).find(a=>key(a)===edit.actionId);
   if(!action)return null;
   action.timing={...action.timing,...edit.after};
 }
 return result.edits.map(e=>e.name+': '+e.before.start+'–'+e.before.end+'s → '+e.after.start+'–'+e.after.end+'s');
}

export function proposeLegacyRecovery(raw){
 const candidate=structuredClone(raw),corrections=[];
 const used=new Set(rows(candidate?.scenes).flatMap(s=>rows(s.production?.shots).map(q=>q.id)));
 for(const scene of rows(candidate?.scenes)){
   const env=rows(candidate.environments).find(e=>e.name===scene.environment)?.identity?.id;
   const split=splitScene(scene,env,used);
   if(split){scene.production.shots=split.shots;corrections.push(split.summary);}
   for(const shot of rows(scene.production?.shots)){
     const edits=scheduleRawShot(shot);
     if(edits)corrections.push(...edits.map(e=>scene.title+' / '+shot.title+' · '+e));
   }
 }
 return corrections.length?{candidate,corrections:corrections.slice(0,50)}:null;
}

/** Rejected plans may have small timing drift, but a substantial missing
 * positive-duration portion is never recoverable by stretching the story. */
export function missingContentIssue(raw,config){
 const scenes=rows(raw?.scenes);
 if(!scenes.length||scenes.some(s=>!Number.isSafeInteger(s?.seconds)||s.seconds<=0))return null;
 const total=scenes.reduce((n,s)=>n+s.seconds,0),missing=config.duration-total;
 return missing>Math.max(3,Math.round(config.duration*.2))?'Incomplete production content: returned '+total+'s of '+config.duration+'s ('+missing+'s missing). Supply the missing narrative scenes; the existing scenes will not be stretched.':null;
}
