// Targeted speech and timing replanning, as one bounded request. The provider adapter and route checks are the existing ones.
// Nothing is saved from the model's answer until it passes local validation and the user applies it.
import {buildReplanRequest,validateReplanProposal,applyReplanProposal} from './speech-replan.mjs';
import {CreativeError} from './providers.mjs';

/** The shape the model must return: shot durations only. */
export const replanSchema={type:'object',properties:{scenes:{type:'array',items:{type:'object',properties:{sceneId:{type:'string'},shots:{type:'array',items:{type:'object',properties:{shotId:{type:'string'},seconds:{type:'integer',minimum:1,maximum:600}},required:['shotId','seconds'],additionalProperties:false}}},required:['sceneId','shots'],additionalProperties:false}}},required:['scenes'],additionalProperties:false};

export const replanInstruction='You revise only shot durations so that the estimated speech in each shot fits its time. Do not change any wording, speaker, shot identity or order, scene length, or visual description. Keep each scene’s shot durations summing exactly to the scene length. Return only the JSON proposal.';

/** The confirmation facts shown before any request: scope, targets, route and the number of requests. */
export function replanPreview(draft,sceneIndexes,route){
  const request=buildReplanRequest(draft,sceneIndexes);
  return {
    scope:sceneIndexes.map(i=>draft.scenes[i].title),
    affectedShots:request.scenes.reduce((n,s)=>n+s.shots.length,0),
    existingWarnings:request.scenes.filter(s=>s.speechSeconds>s.seconds).map(s=>s.title),
    route:route?{provider:route.provider,model:route.model,reasoning:route.reasoning}:null,
    requests:1,
    protected:request.protected,
    unchanged:['scene durations','approved wording','speakers','visual descriptions','receipts and script approval'],
  };
}

/** Run one bounded request through the adapter and validate the answer. Failures are recorded, never retried automatically. */
export async function runReplan({adapter,route,draft,sceneIndexes,signal}){
  if(!adapter?.generate)throw new CreativeError(409,'The configured provider cannot run this request.','validation');
  const request=buildReplanRequest(draft,sceneIndexes);
  const input=replanInstruction+'\n'+JSON.stringify(request);
  let answer;
  try{answer=await adapter.generate(route,input,replanSchema,null,signal);}
  catch(error){return {status:'failed',detail:error.message??'The provider request failed.',proposal:null,issues:[],usage:null,actualModel:null};}
  const raw=typeof answer.result==='string'?answer.result:JSON.stringify(answer.result);
  let proposal;
  try{proposal=JSON.parse(raw);}catch{return {status:'rejected',detail:'The response was not a JSON proposal.',proposal:null,issues:['Not JSON.'],usage:answer.usage??null,actualModel:answer.actualModel??null};}
  const issues=validateReplanProposal(proposal,draft,sceneIndexes);
  return {status:issues.length?'rejected':'ready',detail:issues.length?'The proposal failed local validation and was not applied.':'Ready for review.',proposal:issues.length?null:proposal,issues,usage:answer.usage??null,actualModel:answer.actualModel??null};
}

export {applyReplanProposal};
