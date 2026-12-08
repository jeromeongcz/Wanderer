// Targeted speech and timing replanning. The request carries only timing facts and approved wording; the response may only
// change shot durations inside scenes. Every proposal is validated locally before it can be shown or applied.
// No model is called from this module: the caller supplies the response, so the validator is tested with mocked output.
import {sceneTiming,estimateSeconds} from '../../shared/speech-timing.ts';
import {retimeShot,splitSeconds} from './speech-rebalance.mjs';
import {CreativeError} from './providers.mjs';

/** The compact request for the selected scenes. Approved wording is sent for context and must come back unchanged. */
export function buildReplanRequest(draft,sceneIndexes){
  return {
    kind:'speech-timing-replan',
    protected:['approved narration and dialogue wording','speaker identities','total video duration','scene durations unless separately authorized','shot identities and order','visual descriptions','required physical actions'],
    allowed:['revised shot durations inside each scene'],
    scenes:sceneIndexes.map(i=>{const scene=draft.scenes[i];const t=sceneTiming(scene);return {
      sceneId:scene.production?.id,title:scene.title,seconds:scene.seconds,speechSeconds:t.speech,
      narration:scene.narration,dialogue:scene.dialogue,
      shots:(scene.production?.shots??[]).map(q=>({shotId:q.id,title:q.title,seconds:q.seconds,speechSeconds:estimateSeconds([q.fields?.Narration??'',...q.dialogue.map(x=>x.line)].join(' '))}))};})
  };
}

/** Validate a returned proposal: shape, identities, unchanged wording, exact totals. Returns the issues; empty means valid. */
export function validateReplanProposal(proposal,draft,sceneIndexes){
  const issues=[];
  const allowedKeys=new Set(['scenes']),allowedScene=new Set(['sceneId','shots']),allowedShot=new Set(['shotId','seconds']);
  const deepWording=value=>JSON.stringify(value).match(/"(narration|line|description|speaker|speakerId)"/);
  if(!proposal||typeof proposal!=='object'||Array.isArray(proposal))return ['The response is not a timing proposal.'];
  for(const key of Object.keys(proposal))if(!allowedKeys.has(key))issues.push(`Unexpected field "${key}" was rejected.`);
  if(deepWording(proposal))issues.push('The response tried to change wording or speakers. Only shot durations may change.');
  if(!Array.isArray(proposal.scenes))return [...issues,'The proposal must list scenes.'];
  const wanted=new Set(sceneIndexes.map(i=>draft.scenes[i]?.production?.id));
  const seen=new Set();
  for(const entry of proposal.scenes){
    if(!entry||typeof entry!=='object'){issues.push('A scene entry is malformed.');continue;}
    for(const key of Object.keys(entry))if(!allowedScene.has(key))issues.push(`Unexpected scene field "${key}".`);
    if(!wanted.has(entry.sceneId)){issues.push(`Scene ${String(entry.sceneId)} is outside the selected scope.`);continue;}
    if(seen.has(entry.sceneId))issues.push('A scene appears twice.');seen.add(entry.sceneId);
    const scene=draft.scenes.find(s=>s.production?.id===entry.sceneId);
    const shots=scene.production.shots;
    if(!Array.isArray(entry.shots)||entry.shots.length!==shots.length){issues.push(`${scene.title}: every shot must be listed once, in order.`);continue;}
    entry.shots.forEach((row,i)=>{
      for(const key of Object.keys(row??{}))if(!allowedShot.has(key))issues.push(`Unexpected shot field "${key}".`);
      if(row?.shotId!==shots[i].id)issues.push(`${scene.title}: shot ${i+1} must keep its identity and order.`);
      if(!Number.isSafeInteger(row?.seconds)||row.seconds<1)issues.push(`${scene.title}: shot ${i+1} needs a whole number of seconds.`);
    });
    const total=entry.shots.reduce((n,row)=>n+(Number.isSafeInteger(row?.seconds)?row.seconds:0),0);
    if(total!==scene.seconds)issues.push(`${scene.title}: shot durations add up to ${total}s, not ${scene.seconds}s.`);
  }
  return issues;
}

/** Apply a validated proposal. Only shot durations move; sequences are retimed by the shared retimer, and the draft is validated. */
export function applyReplanProposal(draft,proposal,validate){
  const next=structuredClone(draft);
  for(const entry of proposal.scenes){
    const scene=next.scenes.find(s=>s.production?.id===entry.sceneId);
    scene.production.shots=scene.production.shots.map((q,i)=>retimeShot(q,entry.shots[i].seconds));
  }
  validate(structuredClone(next));
  return next;
}
