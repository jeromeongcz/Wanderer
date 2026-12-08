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
export type MotionDiagnosticCode='invalid-interval'|'unsupported-rate'|'missing-link'|'stale-link'|'missing-composition'|'still-composition'|'duplicate-states'|'invalid-state-timing'|'no-presentation-frame'|'outside-sequence'|'transition-outside-interval'|'subject-not-visible'|'unverified-action-coverage'|'ambiguous-link'|'covered';
const diagnosticText:Record<MotionDiagnosticCode,string>={
 'invalid-interval':'Movement start and end must form a positive interval within the shot.',
 'unsupported-rate':'Motion coverage is verified at 24 and 30 fps.',
 'missing-link':'Link the intended movement to its complete visual progression.',
 'stale-link':'A linked sequence or action no longer exists. Review the intended link.',
 'missing-composition':'No complete visual composition is linked.',
 'still-composition':'The linked composition is a still. Add ordered visual changes or revise the movement intention.',
 'duplicate-states':'The linked composition needs distinct, nonempty visual states.',
 'invalid-state-timing':'Review the authored visual-state timestamps.',
 'no-presentation-frame':'At least one state has no presentation frame at this export rate.',
 'outside-sequence':'The linked composition does not span the intended movement interval.',
 'transition-outside-interval':'No distinct state transition falls inside the movement interval. Review the state and movement timestamps.',
 'subject-not-visible':'The intended subject is explicitly absent on both sides of each relevant transition. Review visibility and composition.',
 'unverified-action-coverage':'Linked structured actions do not establish supported, continuous movement coverage.',
 'ambiguous-link':'Multiple complete compositions could cover this movement. Choose the intended sequence.',
 'covered':''
};
function fullFrameDiagnostic(sequence:Sequence,intent:Pick<Intent,'start'|'end'>&Partial<Pick<Intent,'subjectId'>>,fps=30):MotionDiagnosticCode{
 if(!sequence.fullFrame)return 'missing-composition';
 if(sequence.method==='static')return 'still-composition';
 if(sequence.method!=='frames'||!Array.isArray(sequence.poses))return 'missing-composition';
 if(sequence.start>intent.start||sequence.end<intent.end)return 'outside-sequence';
 const states=sequence.poses.map(value=>visualStateDescription(String(value)).toLowerCase());
 if(states.some(s=>!s)||new Set(states).size<2)return 'duplicate-states';
 let durations:number[];
 try{durations=poseDurations(sequence.poses,states.length,sequence.start,sequence.end)??sequence.poses.map(()=>(sequence.end-sequence.start)/states.length);}
 catch{return 'invalid-state-timing';}
 let at=sequence.start,changed=false,transition=false;
 for(const [index,duration] of durations.entries()){
   const first=frameAt(at,fps),after=frameAt(at+duration,fps);
   if(!Number.isFinite(duration)||after<=first)return 'no-presentation-frame';
   if(index>0&&states[index]!==states[index-1]&&first>=frameAt(intent.start,fps)&&first<frameAt(intent.end,fps)){
     transition=true;
     const before=stateDirectionAt(sequence,index-1)?.visibleSubjectIds,after=stateDirectionAt(sequence,index)?.visibleSubjectIds;
     if(!intent.subjectId||!before||!after||before.includes(intent.subjectId)||after.includes(intent.subjectId))changed=true;
   }
   at+=duration;
 }
 return changed?'covered':transition?'subject-not-visible':'transition-outside-interval';
}
export function fullFrameDepictsChange(sequence:Sequence,intent:Pick<Intent,'start'|'end'>&Partial<Pick<Intent,'subjectId'>>,fps=30){
 return fullFrameDiagnostic(sequence,intent,fps)==='covered';
}
/** Recompute from authored links and the current schedule; never trust cached coverage.
 * The existing one-candidate full-frame inference remains optional for plan normalization.
 * No input mutation, AI, or image/asset readiness checks. */
export function evaluateMotionCoverage(intent:Intent,sequences:Sequence[],fps=30,inferFullFrame=false):{coverage:MotionIntent['coverage'];reason:string;sequenceIds:string[];code:MotionDiagnosticCode}{
  let sequenceIds=[...new Set((intent.sequenceIds??[]).filter(id=>sequences.some(s=>s.id===id)))];
  if(inferFullFrame&&!intent.sequenceIds?.length&&!sequenceIds.length){
    const candidates=sequences.filter(s=>fullFrameDepictsChange(s,intent,fps));
    if(candidates.length===1)sequenceIds=[candidates[0]!.id];
  }
  const unresolved=(code:MotionDiagnosticCode)=>({coverage:'unresolved' as const,reason:diagnosticText[code],sequenceIds,code});
  if(!Array.isArray(intent.actionIds)||!Number.isFinite(intent.start)||!Number.isFinite(intent.end)||intent.end<=intent.start||intent.start<0)return unresolved('invalid-interval');
  if(![24,30].includes(fps))return unresolved('unsupported-rate');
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
  if(end>roundHalfUpMilliseconds(intent.start)&&cursor>=end)return {coverage:'covered',reason:'',sequenceIds,code:'covered'};
  const linked=sequences.filter(s=>sequenceIds.includes(s.id)&&s.fullFrame);
  if(linked.length){const code=fullFrameDiagnostic(linked[0]!,intent,fps);return unresolved(code==='covered'?'invalid-interval':code);}
  if((intent.sequenceIds??[]).some(id=>!sequences.some(s=>s.id===id))||intent.actionIds.some(id=>!sequences.some(s=>s.actions?.some(a=>a.id===id))))return unresolved('stale-link');
  if(intent.actionIds.length)return unresolved('unverified-action-coverage');
  const candidates=sequences.filter(s=>s.fullFrame);
  if(candidates.filter(s=>fullFrameDepictsChange(s,intent,fps)).length>1)return unresolved('ambiguous-link');
  return unresolved(candidates.length?'missing-link':'missing-composition');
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
  if(shot.length===1&&shot[0]&&hasConfirmedStill(shot[0]))return false;
  if(!s.fullFrame||s.movements||s.actions)return false;
  const q=shot[0];
  if(!q||shot.length!==1||q.sequences?.some(x=>x.method==='procedural'&&['environment','lighting'].includes(x.kind)))return false;
  const direction=[q.title,q.fields.Objective,q.fields.Poses,q.fields.Expressions,q.fields['Environmental motion']].filter(Boolean).join(' ');
  if(/\b(?:intentional(?:ly)? still|motionless|no (?:visible )?(?:motion|movement)|frozen pose|held still)\b/i.test(direction))return false;
  return /\b(?:walks?|walking|runs?|running|steps? (?:in|out|into|toward|back)|stepping|enters?|entering|exits?|exiting|press(?:es|ing)?|push(?:es|ing)?|pulls?|pulling|turns?|turning|opens?|opening|closes?|closing|shuts?|shutting|reaches?|reaching|grabs?|grabbing|falls?|falling|rises?|rising|retreats?|retreating|sits down|stands up)\b/i.test(direction);
}

/** A link-only proposal must be unique and temporally supported at both
 * export rates. Do not guess stale explicit references or replace actions. */
export function safeMotionLink(intent:Intent,sequences:Sequence[]){
 if(intent.sequenceIds?.length||!Array.isArray(intent.actionIds)||intent.actionIds.length)return null;
 const candidates=sequences.filter(s=>s.fullFrame&&s.kind==='background'&&sequences.filter(x=>x.id===s.id).length===1&&[24,30].every(fps=>evaluateMotionCoverage({...intent,sequenceIds:[s.id]},sequences,fps).coverage==='covered'));
 return candidates.length===1?candidates[0]!.id:null;
}
export function evaluateMotionAtExportRates(intent:Intent,sequences:Sequence[],inferFullFrame=false){
 const inferred=inferFullFrame?safeMotionLink(intent,sequences):null;
 const candidate=inferred?{...intent,sequenceIds:[inferred]}:intent;
 const result24=evaluateMotionCoverage(candidate,sequences,24),result30=evaluateMotionCoverage(candidate,sequences,30);
 const failure=result24.coverage==='unresolved'?{...result24,fps:24}:result30.coverage==='unresolved'?{...result30,fps:30}:null;
 return failure?{...failure,reason:failure.reason+' ('+failure.fps+' fps)'}:{...result30,fps:30};
}
export const motionLinkRepairId=(sceneId:string,shotId:string,intentId:string)=>JSON.stringify(['motion-link',sceneId,shotId,intentId]);

/** A deliberate still decision applies only to the reviewed composition.
 * Changing its direction, duration, subject or visual schedule reopens review. */
function canonicalStillValue(v:unknown):unknown{
  if(Array.isArray(v))return v.map(canonicalStillValue);
  if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonicalStillValue(x)]));
  return v;
}
export function stillDecisionBasis(q:import('./creative-v2.ts').ShotSpec){
  const fields=Object.entries(q.fields??{}).sort(([a],[b])=>a.localeCompare(b));
  return JSON.stringify(canonicalStillValue([q.title,q.seconds,fields,q.camera,q.characterIds,q.objectIds,(q.sequences??[]).filter(s=>s.method!=='audio').map(s=>[s.id,s.start,s.end,s.method,s.description,s.poses,s.visualStateIds??[],s.stateDirections??[]])]));
}
export function canConfirmStill(q:import('./creative-v2.ts').ShotSpec){
  const summary=shotMotionSummary([q]);return summary.still&&!summary.movements&&!summary.actions&&!(q.motions??[]).length&&(q.sequences??[]).filter(s=>s.fullFrame).length===1&&(q.sequences??[]).every(s=>s.method==='static'||s.method==='audio');
}
export function hasConfirmedStill(q:import('./creative-v2.ts').ShotSpec){
  return canConfirmStill(q)&&typeof q.intentionalStill?.reason==='string'&&!!q.intentionalStill.reason.trim()&&q.intentionalStill.basis===stillDecisionBasis(q);
}
export function missingMotionSequence(q:import('./creative-v2.ts').ShotSpec){
  if(!missingMotionDirection([q]))return undefined;
  const frames=(q.sequences??[]).filter(s=>s.fullFrame&&s.kind==='background');
  if(frames.length!==1)return undefined;
  const s=frames[0]!;
  if(!['static','frames'].includes(s.method)||s.actions?.length||s.speed!==1||s.loop||s.start!==0||s.end!==q.seconds||s.stateDirections?.some(d=>d.manualOverride))return undefined;
  if(s.method==='frames'&&(s.poses.length<2||s.poses.length>=24||s.poses.some(p=>!/^\s*\d+(?:\.\d+)?\s*s?\s*[-:—]/.test(p))))return undefined;
  return s;
}
