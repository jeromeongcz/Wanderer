import type {MotionIntent} from './motion-intent.ts';
import type {Sequence} from './sequences.ts';
import {visualStateDescription,stateDirectionAt} from './sequences.ts';
import {poseDurations} from './image-generation-v2.ts';
import {effectKind} from './sequence-readiness.ts';
import {sequenceMethodCapability} from './production-capabilities.ts';
import {actionOccurrences} from './action-occurrences.ts';
import {scheduleActionOccurrence,type ActionOccurrence} from './action-playback.ts';
import {roundHalfUpMilliseconds} from './actions.ts';

export const unresolvedMotionReason='Link a matching action or full-frame animated sequence with visible state changes over the required time range.';
type Intent=Pick<MotionIntent,'subjectId'|'type'|'start'|'end'|'actionIds'|'sequenceIds'>;
const frameAt=(seconds:number,fps:number)=>Math.ceil(seconds*fps-1e-8);

/** A change is evidence of temporal coverage, not of semantic or artistic correctness.
 * Use the same half-open frame windows as full-frame assembly. */
export function fullFrameDepictsChange(sequence:Sequence,intent:Pick<Intent,'start'|'end'>&Partial<Pick<Intent,'subjectId'>>,fps=30){
  if(!sequence.fullFrame||sequence.method!=='frames'||sequence.start>intent.start||sequence.end<intent.end||!Array.isArray(sequence.poses))return false;
  const states=sequence.poses.map(value=>visualStateDescription(String(value)).toLowerCase());
  if(states.some(s=>!s)||new Set(states).size<2)return false;
  let durations:number[];
  try{durations=poseDurations(sequence.poses,states.length,sequence.start,sequence.end)??sequence.poses.map(()=>(sequence.end-sequence.start)/states.length);}
  catch{return false;}
  let at=sequence.start,changed=false;
  for(const [index,duration] of durations.entries()){
    const first=frameAt(at,fps),after=frameAt(at+duration,fps);
    if(after<=first)return false;
    if(index>0&&states[index]!==states[index-1]&&first>=frameAt(intent.start,fps)&&first<frameAt(intent.end,fps)){
      const before=stateDirectionAt(sequence,index-1)?.visibleSubjectIds,after=stateDirectionAt(sequence,index)?.visibleSubjectIds;
      // A subject explicitly absent from both sides cannot be evidenced by
      // this transition. Unknown legacy visibility and entry/exit remain valid.
      if(!intent.subjectId||!before||!after||before.includes(intent.subjectId)||after.includes(intent.subjectId))changed=true;
    }
    at+=duration;
  }
  return changed;
}

/** Recompute from authored links and the current schedule; never trust cached coverage.
 * The existing one-candidate full-frame inference remains optional for plan normalization.
 * No input mutation, AI, or image/asset readiness checks. */
export function evaluateMotionCoverage(intent:Intent,sequences:Sequence[],fps=30,inferFullFrame=false):{coverage:MotionIntent['coverage'];reason:string;sequenceIds:string[]}{
  let sequenceIds=[...new Set((intent.sequenceIds??[]).filter(id=>sequences.some(s=>s.id===id)))];
  if(inferFullFrame&&!intent.sequenceIds?.length&&!sequenceIds.length){
    const candidates=sequences.filter(s=>fullFrameDepictsChange(s,intent,fps));
    if(candidates.length===1)sequenceIds=[candidates[0]!.id];
  }
  const unresolved=()=>({coverage:'unresolved' as const,reason:unresolvedMotionReason,sequenceIds});
  if(!Array.isArray(intent.actionIds)||!Number.isFinite(intent.start)||!Number.isFinite(intent.end)||intent.end<=intent.start||intent.start<0||![24,30].includes(fps))return unresolved();
  const spans:[number,number][]=[];
  for(const sequence of sequences){
    if(sequenceIds.includes(sequence.id)&&fullFrameDepictsChange(sequence,intent,fps))
      spans.push([roundHalfUpMilliseconds(intent.start),roundHalfUpMilliseconds(intent.end)]);
    if(sequence.fullFrame||sequence.actionSchemaVersion!==1||!Array.isArray(sequence.actions)||!sequence.actions.some(a=>intent.actionIds.includes(a.id)))continue;
    if(!Number.isFinite(sequence.start)||!Number.isFinite(sequence.end)||sequence.start<0||sequence.end<=sequence.start||!Number.isFinite(sequence.speed)||sequence.speed<=0)continue;
    const cycle=sequence.actionCycle;
    if(cycle&&(!Number.isFinite(cycle.duration)||cycle.duration<.001||!Number.isFinite(cycle.phase)||cycle.phase<0||cycle.phase>=cycle.duration))continue;
    // Historical malformed drafts must not freeze the browser. Bound the
    // number of potential loop iterations before calling the shared evaluator.
    if(cycle&&((sequence.end-sequence.start)*sequence.speed+cycle.phase)/cycle.duration*sequence.actions.length>10000)continue;
    let occurrences:ActionOccurrence[];
    try{occurrences=[...actionOccurrences(sequence)];}catch{continue;}
    for(const a of sequence.actions){
      if(!intent.actionIds.includes(a.id)||a.subjectId!==intent.subjectId||a.motionType!==intent.type||
        sequenceMethodCapability(a.productionMethod)!=='supported'||sequenceMethodCapability(sequence.method)!=='supported')continue;
      const nativeFrames=a.productionMethod==='frames'&&sequence.method==='frames'&&sequence.kind===a.category&&['character','object'].includes(a.category);
      const nativeEffect=a.productionMethod==='procedural'&&sequence.method==='procedural'&&['environment','lighting'].includes(sequence.kind)&&a.category==='environment'&&effectKind(sequence);
      if(!nativeFrames&&!nativeEffect)continue;
      if(nativeFrames&&new Set((a.visualStates??[]).map(state=>state.description.trim().toLowerCase()).filter(Boolean)).size<2)continue;
      for(const o of occurrences){
        if(o.type!=='interval'||o.actionId!==a.id||o.startMs===undefined||o.endMs===undefined)continue;
        if(nativeFrames){
          if(!Number.isFinite(a.speed)||a.speed<=0)continue;
          try{
            const scheduled=scheduleActionOccurrence(a,o,fps);
            if(scheduled.warnings.length||scheduled.states.length<2)continue;
          }catch{continue;}
        }
        spans.push([o.startMs,o.endMs]);
      }
    }
  }
  let cursor=roundHalfUpMilliseconds(intent.start);
  const end=roundHalfUpMilliseconds(intent.end);
  for(const [from,to] of spans.sort((a,b)=>a[0]-b[0])){
    if(from>cursor)break;
    cursor=Math.max(cursor,to);
    if(cursor>=end)break;
  }
  return end>roundHalfUpMilliseconds(intent.start)&&cursor>=end?{coverage:'covered',reason:'',sequenceIds}:unresolved();
}

/** Authored plan counts, not generated image counts. Keep legacy action records
 * separate from creative movement intentions and complete-shot occurrences. */
export function shotMotionSummary(shots:import('./creative-v2.ts').ShotSpec[]){
  const sequences=shots.flatMap(shot=>shot.sequences??[]);
  const actions=sequences.flatMap(sequence=>sequence.actions??[]);
  const fullFrames=sequences.filter(s=>s.fullFrame&&s.kind==='background');
  const fullFrameStates=fullFrames.reduce((n,s)=>n+(s.method==='static'?1:s.method==='frames'?s.poses.length:0),0);
  const actionStates=actions.reduce((n,a)=>n+(a.visualStates?.length??0),0);
  const animated=fullFrames.some(s=>s.method==='frames'&&new Set(s.poses.map(p=>visualStateDescription(p).toLowerCase()).filter(Boolean)).size>=2);
  return {sequences:sequences.length,movements:shots.reduce((n,s)=>n+(s.motionIntents?.length??0),0),actions:actions.length,fullFrameStates,actionStates,fullFrame:fullFrames.length>0,animated,
    still:fullFrames.length>0&&fullFrames.every(s=>s.method==='static')};
}
export function motionSummaryLabel(shots:import('./creative-v2.ts').ShotSpec[]){
  const s=shotMotionSummary(shots);
  const legacy=s.actions+' action'+(s.actions===1?'':'s')+' · '+s.actionStates+' action state'+(s.actionStates===1?'':'s');
  if(!s.fullFrame&&!s.movements)return legacy;
  return [s.movements+' movement'+(s.movements===1?'':'s'),s.fullFrameStates+' visual state'+(s.fullFrameStates===1?'':'s'),...(s.actions?[legacy]:[])].join(' · ');
}
/** A deliberately conservative English-language advisory, not a semantic
 * classifier. Never infer a mandatory action or rewrite a still composition.
 * Inspect shot-specific direction, not narration or adjacent scene beats. */
export function missingMotionDirection(shot:import('./creative-v2.ts').ShotSpec[]){
  const s=shotMotionSummary(shot);
  if(!s.fullFrame||s.movements||s.actions)return false;
  const q=shot[0];
  if(!q||shot.length!==1||q.sequences?.some(x=>x.method==='procedural'&&['environment','lighting'].includes(x.kind)))return false;
  const direction=[q.title,q.fields.Objective,q.fields.Poses,q.fields.Expressions,q.fields['Environmental motion']].filter(Boolean).join(' ');
  if(/\b(?:intentional(?:ly)? still|motionless|no (?:visible )?(?:motion|movement)|frozen pose|held still)\b/i.test(direction))return false;
  return /\b(?:walks?|walking|runs?|running|steps? (?:in|out|into|toward|back)|stepping|enters?|entering|exits?|exiting|press(?:es|ing)?|push(?:es|ing)?|pulls?|pulling|turns?|turning|opens?|opening|closes?|closing|shuts?|shutting|reaches?|reaching|grabs?|grabbing|falls?|falling|rises?|rising|retreats?|retreating|sits down|stands up)\b/i.test(direction);
}
