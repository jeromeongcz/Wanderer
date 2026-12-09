import {visualStateTimingProblem,creativeExportRates} from '../../shared/visual-state-timing.ts';

/**
 * Deterministic, lossless repairs for an AI shot plan, applied before the strict checks.
 * A repair only runs where the answer would otherwise be rejected, never changes story
 * content (descriptions, narration, dialogue), and leaves a plain note saying what changed.
 * Anything that would mean inventing content stays an error for the checks to report.
 */
const round=(n,places=2)=>Math.round(n*10**places)/10**places;

/** Whole-second durations that sum exactly to `total`, keeping the proportions and at least 1 second each. */
export function rebalanceSeconds(seconds,total){
  if(!seconds.length||seconds.some(s=>!Number.isSafeInteger(s)||s<1)||!Number.isSafeInteger(total)||total<seconds.length)return null;
  const sum=seconds.reduce((n,s)=>n+s,0);
  const exact=seconds.map(s=>s*total/sum),next=exact.map(x=>Math.max(1,Math.floor(x)));
  let left=total-next.reduce((n,s)=>n+s,0);
  // Hand out the remaining seconds by largest remainder; take back by smallest remainder, never below 1 second.
  const order=exact.map((x,i)=>[x-Math.floor(x),i]).sort((a,b)=>b[0]-a[0]||a[1]-b[1]);
  for(let guard=0;left>0&&guard<1000;guard++){next[order[guard%order.length][1]]++;left--;}
  const reverse=[...order].reverse();
  for(let guard=0;left<0&&guard<1000;guard++){const i=reverse[guard%reverse.length][1];if(next[i]>1){next[i]--;left++;}}
  return left===0?next:null;
}

/** State start times that are valid for a shot of `seconds`: the original if it already is, else the same order spread evenly. */
export function fitStateTimes(times,seconds,rates=creativeExportRates){
  if(!Array.isArray(times)||!times.length||!times.every(Number.isFinite))return null;
  if(!visualStateTimingProblem(times,0,seconds,rates))return times;
  const spread=times.map((_,i)=>round(i*seconds/times.length,1));
  return visualStateTimingProblem(spread,0,seconds,rates)?null:spread;
}

/**
 * @param shots   decoded shot records from the AI answer
 * @param ctx     {sceneSeconds, characterIds, propIds, nameOf(id)} for the scene being planned
 * @returns {{shots:object[],notes:string[]}} a repaired copy and what was changed
 */
export function repairShotPlan(shots,{sceneSeconds,characterIds=[],propIds=[],nameOf=id=>id}){
  const notes=[];
  if(!Array.isArray(shots)||shots.some(s=>!s||typeof s!=='object'||Array.isArray(s)))return {shots,notes};
  let plan=shots.map(s=>structuredClone(s));

  // 1. Someone or something a visual state shows belongs in that shot's cast.
  for(const shot of plan){
    if(!Array.isArray(shot.states)||!Array.isArray(shot.characterIds)||!Array.isArray(shot.objectIds))continue;
    const shown=[...new Set(shot.states.flatMap(s=>Array.isArray(s?.visibleSubjectIds)?s.visibleSubjectIds:[]))];
    for(const id of shown){
      if(characterIds.includes(id)&&!shot.characterIds.includes(id)&&shot.characterIds.length<12){shot.characterIds.push(id);notes.push(`${shot.title}: added ${nameOf(id)} to the cast because a visual state shows them.`);}
      else if(propIds.includes(id)&&!shot.objectIds.includes(id)&&shot.objectIds.length<24){shot.objectIds.push(id);notes.push(`${shot.title}: added ${nameOf(id)} to the shot's props because a visual state shows it.`);}
    }
  }

  // 2. Shot lengths must add up to the scene. Rebalance a modest miss in proportion, then refit state times.
  const seconds=plan.map(s=>s.seconds),sum=Array.isArray(seconds)?seconds.reduce((n,s)=>n+s,0):NaN;
  if(Number.isSafeInteger(sceneSeconds)&&Number.isFinite(sum)&&sum!==sceneSeconds){
    const tolerance=Math.max(2,Math.ceil(sceneSeconds*0.2));
    const balanced=Math.abs(sum-sceneSeconds)<=tolerance?rebalanceSeconds(seconds,sceneSeconds):null;
    if(balanced){
      const refit=plan.map((shot,i)=>{
        const times=fitStateTimes((shot.states??[]).map(s=>s?.at),balanced[i]);
        return times?{...shot,seconds:balanced[i],states:shot.states.map((s,k)=>({...s,at:times[k]})),
          movements:Array.isArray(shot.movements)?shot.movements.map(m=>({...m,start:Math.min(round(m.start*balanced[i]/shot.seconds),balanced[i]),end:Math.min(round(m.end*balanced[i]/shot.seconds),balanced[i])})):shot.movements}:null;
      });
      if(refit.every(Boolean)){
        notes.push(`Shot lengths added up to ${sum}s, not the scene's ${sceneSeconds}s. Rebalanced in proportion: ${plan.flatMap((s,i)=>s.seconds===balanced[i]?[]:[`${s.title} ${s.seconds}→${balanced[i]}s`]).join(', ')}.`);
        plan=refit;
      }
    }
  }

  // 3. A state time that is out of order, or that leaves the last state no screen time: keep the order, spread evenly.
  for(const shot of plan){
    if(!Number.isSafeInteger(shot.seconds)||shot.seconds<1||!Array.isArray(shot.states)||!shot.states.length)continue;
    const times=shot.states.map(s=>s?.at);
    const fitted=fitStateTimes(times,shot.seconds);
    if(fitted&&fitted!==times){
      shot.states=shot.states.map((s,i)=>({...s,at:fitted[i]}));
      notes.push(`${shot.title}: visual state times were out of order or left no screen time for the last state, so they were spread evenly through the shot.`);
    }
  }
  return {shots:plan,notes};
}
