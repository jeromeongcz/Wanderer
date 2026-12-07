import type {Sequence} from './sequences.ts';
import type {ShotSpec} from './creative-v2.ts';
import type {StructuredAction,ActionTiming} from './actions.ts';
import {actionOccurrences} from './action-occurrences.ts';
import {actionTimeFitsSequence,actionWallMilliseconds} from './actions.ts';

type Entry={seq:Sequence;action:StructuredAction;id:string;start:number;end:number};
export type ScheduleEdit={sequenceId:string;actionId:string;name:string;before:ActionTiming;after:ActionTiming};
const same=(a:Entry,b:Entry)=>a.action.subjectId!==''&&a.action.subjectId===b.action.subjectId&&a.action.channel===b.action.channel;
const overlap=(a:Entry,b:Entry)=>a.start<b.end&&b.start<a.end;
const entriesFor=(sequences:Sequence[])=>{
 const entries:Entry[]=[];
 for(const seq of sequences){
   if(!Array.isArray(seq.actions)||seq.actionSchemaVersion!==1)continue;
   if(!Number.isFinite(seq.start)||!Number.isFinite(seq.end)||!Number.isFinite(seq.speed)||seq.start<0||seq.end<=seq.start||seq.speed<=0)continue;
   // Limit historical cyclic data before evaluating occurrences.
   if(seq.actionCycle&&(!Number.isFinite(seq.actionCycle.duration)||seq.actionCycle.duration<.001||((seq.end-seq.start)*seq.speed+seq.actionCycle.phase)/seq.actionCycle.duration*seq.actions.length>10000))continue;
   try{
     const actions=new Map(seq.actions.map(a=>[a.id,a]));
     for(const o of actionOccurrences(seq)){
       const action=actions.get(o.actionId);
       if(action&&o.type==='interval'&&o.startMs!==undefined&&o.endMs!==undefined)entries.push({seq,action,id:action.id,start:o.startMs,end:o.endMs});
     }
   }catch{/* Invalid clocks are reported by the structural validator. */}
 }
 return entries;
};
/** Read-only conflicts, based on the actual half-open playback occurrences. */
export function overlappingActionPairs(sequences:Sequence[]){
 const entries=entriesFor(sequences).sort((a,b)=>a.start-b.start),pairs=new Map<string,[Entry,Entry]>();
 for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length&&entries[j]!.start<entries[i]!.end;j++){
   const a=entries[i]!,b=entries[j]!;
   if(a.id===b.id||!a.action.subjectId||a.action.subjectId!==b.action.subjectId||!overlap(a,b))continue;
   const key=JSON.stringify([a.id,b.id].sort());
   if(!pairs.has(key))pairs.set(key,[a,b]);
 }
 return [...pairs.values()];
}
export function movementConflicts(sequences:Sequence[]){return overlappingActionPairs(sequences).filter(([a,b])=>same(a,b)||a.action.dependencies?.conflicts?.includes(b.id)||b.action.dependencies?.conflicts?.includes(a.id));}
const problem=(reason:string,conflicts:string[])=>({edits:[] as ScheduleEdit[],reason,conflicts});
/**
 * Forward-only earliest feasible schedule. Only explicit previous/next edges
 * establish temporal order; requires is not assumed to mean "finish before".
 * Preserve local interval length, speed and elapsed visual-state timestamps.
 * Never resize the shot/sequence, infer order from array order, or retime
 * artwork/intent/cue dependencies that are not represented by this clock.
 */
export function proposeActionSchedule(shot:Pick<ShotSpec,'seconds'|'sequences'|'motionIntents'|'motions'>){
 const sequences=shot.sequences??[];
 const conflicts=movementConflicts(sequences);
 const labels=conflicts.map(([a,b])=>a.action.name+' / '+b.action.name);
 if(!conflicts.length)return problem('',[]);
 const entries=entriesFor(sequences);
 if(entries.length>256||sequences.reduce((n,s)=>n+(s.actions?.length??0),0)!==entries.length)return problem('Too many occurrences for a bounded local repair.',labels);
 if(sequences.some(s=>s.actions?.length&&(s.loop||s.actionCycle)))return problem('Cyclic schedules require manual playback review.',labels);
 if(sequences.some(s=>s.actions?.some(a=>a.timing.type!=='interval')))return problem('Event-linked schedules require manual cue review.',labels);
 if(new Set(entries.map(e=>e.id)).size!==entries.length)return problem('Duplicate action identifiers require review.',labels);
 const byId=new Map(entries.map(e=>[e.id,e]));
 const before=new Map<string,Set<string>>(entries.map(e=>[e.id,new Set<string>()]));
 for(const e of entries){
   const deps=e.action.dependencies;
   if(!deps||['previous','next','concurrent','requires','conflicts'].some(k=>!Array.isArray(deps[k as keyof typeof deps])))return problem('Incomplete dependency metadata.',labels);
   if([...deps.previous,...deps.next,...deps.concurrent,...deps.requires,...deps.conflicts].some(x=>!byId.has(x)||x===e.id))return problem('Unresolved or self-referential dependencies.',labels);
   for(const id of deps.previous)before.get(e.id)!.add(id);
   for(const id of deps.next)before.get(id)!.add(e.id);
 }
 const ordered:Entry[]=[],done=new Set<string>();
 while(ordered.length<entries.length){
   const next=entries.find(e=>!done.has(e.id)&&[...before.get(e.id)!].every(x=>done.has(x)));
   if(!next)return problem('Circular action-order dependencies.',labels);
   ordered.push(next);done.add(next.id);
 }
 const ancestors=new Map<string,Set<string>>();
 for(const e of ordered)ancestors.set(e.id,new Set([...before.get(e.id)!].flatMap(x=>[x,...ancestors.get(x)!])));
 for(const [a,b] of conflicts)if(!ancestors.get(a.id)!.has(b.id)&&!ancestors.get(b.id)!.has(a.id))return problem('Overlapping movements have no explicit relative order.',labels);
 const conflictIds=new Set(conflicts.flatMap(([a,b])=>[a.id,b.id]));
 const moved=new Map<string,Entry>(),edits:ScheduleEdit[]=[],shifted=new Set<string>();
 for(const e of ordered){
   const predecessors=[...before.get(e.id)!];
   // Do not repair unrelated ordering problems as a side effect of a collision
   // proposal. Propagate only from an actually shifted predecessor.
   if(!conflictIds.has(e.id)&&!predecessors.some(id=>shifted.has(id))){moved.set(e.id,e);continue;}
   const target=Math.max(e.start,...predecessors.map(x=>moved.get(x)!.end));
   if(target===e.start){moved.set(e.id,e);continue;}
   const {seq,action}=e;
   if(action.timing.type!=='interval')return problem('Unsupported cue timing.',labels);
   if(seq.fullFrame||shot.motions?.some(m=>m.subjectId===action.subjectId)||shot.motionIntents?.some(m=>m.subjectId===action.subjectId||m.actionIds.includes(e.id)||m.sequenceIds?.includes(seq.id)))return problem('Retiming would affect authored full-frame artwork or motion intentions. Review them together.',labels);
   if(action.dependencies.concurrent.length||entries.some(x=>x.action.dependencies.concurrent.includes(e.id)))return problem('Retiming would change an explicit concurrent relationship.',labels);
   const lengthMs=Math.round((action.timing.end-action.timing.start)*1000);
   let startMs=Math.max(Math.round(action.timing.start*1000),Math.ceil((target/1000-seq.start)*seq.speed*1000-1e-7));
   while(actionWallMilliseconds(seq,startMs/1000)<target)startMs++;
   const endMs=startMs+lengthMs;
   if(lengthMs<=0||endMs>600000||!actionTimeFitsSequence(seq,endMs))return problem('No feasible non-overlapping interval within the existing sequence duration.',labels);
   const start=actionWallMilliseconds(seq,startMs/1000),end=actionWallMilliseconds(seq,endMs/1000);
   if(end>Math.round(shot.seconds*1000)||end<=start)return problem('Repaired interval would exceed the shot or collapse.',labels);
   const after:ActionTiming={type:'interval',start:startMs/1000,end:endMs/1000};
   edits.push({sequenceId:seq.id,actionId:e.id,name:action.name,before:action.timing,after});
   moved.set(e.id,{...e,start,end});shifted.add(e.id);
 }
 const evaluated=[...moved.values()];
 for(let i=0;i<evaluated.length;i++)for(let j=i+1;j<evaluated.length;j++){
   const a=evaluated[i]!,b=evaluated[j]!;
   if(overlap(a,b)&&(same(a,b)||a.action.dependencies.conflicts.includes(b.id)||b.action.dependencies.conflicts.includes(a.id)))return problem('Rescheduling would leave or introduce a conflicting interval.',labels);
 }
 return {edits,reason:edits.length?'Explicit dependency order can be restored without shortening actions, changing their internal states or extending the shot.':'No eligible timing correction.',conflicts:labels};
}
