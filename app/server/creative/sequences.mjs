import {creativeTextSafetyMax,creativeTextProblem} from '../../shared/creative-text.ts';
import {motionTypes} from '../../shared/motion-intent.ts';
import {nativeSequenceMethods} from '../../shared/production-capabilities.ts';
import { CreativeError,collectValidation,throwValidation,referenceError } from './providers.mjs';
import { randomUUID } from 'node:crypto';
import { sequenceKinds, sequenceMethods,visualStateDescription,visualChangeMagnitudes,staticVisualState,visualStateId,fullFrameDescriptionMax,fullFramePoseLineMax } from '../../shared/sequences.ts';
import { actionCategories, actionChannels, actionEventKinds } from '../../shared/actions.ts';
import { actionDetailKeys, actionTransparency, validateActionExtension } from './actions.mjs';

const str={type:'string'}, number={type:'number'}, boolean={type:'boolean'};
const providerMethods=[...nativeSequenceMethods,'unsupported'];
const choice=list=>({type:'string',enum:[...list]});
const nullable=type=>({anyOf:[type,{type:'null'}]});
const actionTiming={type:'object',properties:{type:choice(['interval','event']),start:{...number,description:'Sequence-local playback seconds, not a shot timestamp. For a cycle, use cycle-local seconds.'},end:{...number,description:'Same clock as start. For a non-looping sequence, must fit (sequence.end - sequence.start) × sequence.speed.'},at:{...number,description:'Event time in sequence-local playback seconds, or cycle-local seconds for a loop.'},eventKind:choice(actionEventKinds)},required:['type','start','end','at','eventKind'],additionalProperties:false};
const actionDetails={anyOf:Object.values(actionDetailKeys).map(keys=>({type:'object',properties:Object.fromEntries(keys.map(key=>[key,nullable(str)])),required:keys,additionalProperties:false}))};
export const structuredActionSchema={type:'object',properties:{key:str,name:str,category:choice(actionCategories),subjectId:str,channel:choice(actionChannels),timing:actionTiming,
  objective:str,description:str,initialState:str,progression:{type:'array',items:{type:'object',properties:{at:{...number,description:'Elapsed seconds from the action start for a non-repeating interval (0 to end minus start). For repeating actions, use authored cycle seconds (0 to cycle duration). Never use absolute shot timestamps.'},state:str,note:str},required:['at','state','note'],additionalProperties:false}},finalState:str,direction:str,speed:{...number,description:'Playback rate from 0.1 to 8. Use 1 for a static hold; do not use zero.'},intensity:number,
  transition:{type:'object',properties:{duration:number,easing:str},required:['duration','easing'],additionalProperties:false},hold:boolean,productionMethod:choice(providerMethods),motionType:nullable(choice(motionTypes)),keyStates:{type:'array',items:str},
  visualStates:{type:'array',items:{type:'object',properties:{at:{...number,description:'Elapsed seconds from action start for a non-repeating interval; for repeating actions use cycle seconds. Do not use the shot clock.'},description:str,prompt:str},required:['at','description','prompt'],additionalProperties:false}},
  guidance:{type:'object',properties:{positive:str,negative:str,framing:str,perspective:str,lighting:str,transparency:choice(actionTransparency),generationBackground:str,alignment:str},required:['positive','negative','framing','perspective','lighting','transparency','generationBackground','alignment'],additionalProperties:false},
  dependencies:{type:'object',properties:{previous:{type:'array',items:str},next:{type:'array',items:str},concurrent:{type:'array',items:str},requires:{type:'array',items:str},conflicts:{type:'array',items:str}},required:['previous','next','concurrent','requires','conflicts'],additionalProperties:false},
  details:actionDetails},
  required:['key','name','category','subjectId','channel','timing','objective','description','initialState','progression','finalState','direction','speed','intensity','transition','hold','productionMethod','motionType','keyStates','visualStates','guidance','dependencies','details'],additionalProperties:false};
const actionCycle=nullable({type:'object',properties:{duration:number,phase:number,finalBehavior:choice(['truncate','exit','continue'])},required:['duration','phase','finalBehavior'],additionalProperties:false});
const properties={id:str,name:str,kind:choice(sequenceKinds),fullFrame:boolean,subjectId:str,track:str,start:number,end:number,speed:number,loop:boolean,hold:boolean,
  method:choice(providerMethods),perspective:str,description:str,action:str,positive:str,negative:str,alpha:boolean,
  poses:{type:'array',items:str,maxItems:24},frameHint:{type:'integer'},continuity:str,reuseKey:str};
const subjectStateProperties={identityId:str,appearance:nullable(str),clothing:nullable(str),pose:nullable(str),placement:nullable(str),expression:nullable(str)};
const stateDirectionProperties={subjectStates:nullable({type:'array',items:{type:'object',properties:subjectStateProperties,required:Object.keys(subjectStateProperties),additionalProperties:false}}),state:str,stateIndex:nullable({type:'integer',description:'Zero-based visual-state occurrence index; required to disambiguate repeated descriptions. Static uses 0.'}),primaryConditioningId:nullable({type:'string',description:'Registered identity this state is conditioned on. It must also be listed in visibleSubjectIds for the same state; null if none.'}),shotDescription:nullable(str),change:choice(visualChangeMagnitudes),preserve:str,visibleSubjectIds:nullable({type:'array',items:str}),focus:str,placement:str,framing:str,visibleText:nullable(str),expression:str,changes:str,composition:nullable(str),foreground:nullable(str),midground:nullable(str),background:nullable(str),lighting:nullable(str),atmosphere:nullable(str),perspective:nullable(str),cameraDirection:nullable(str),continuity:nullable(str)};
const stateDirectionSchema={type:'object',properties:stateDirectionProperties,required:Object.keys(stateDirectionProperties),additionalProperties:false};
const sequenceProperties={...properties,stateDirections:{type:'array',items:stateDirectionSchema,maxItems:24},actions:{type:'array',items:structuredActionSchema},actionSchemaVersion:{type:'integer',enum:[1]},actionCycle};
const sequenceRequired=[...Object.keys(sequenceProperties)];
const sequenceVariant=(methods,poses)=>({type:'object',properties:{...sequenceProperties,method:choice(methods),poses},required:sequenceRequired,additionalProperties:false});
export const sequencesSchema={type:'array',items:{anyOf:[
  // Keep provider output schemas within the supported structured-output subset.
  // Distinctness is enforced by validateSequences, since uniqueItems is not
  // accepted by all strict JSON-schema providers.
  sequenceVariant(['frames'],{...properties.poses,minItems:2}),
  sequenceVariant(providerMethods.filter(method=>method!=='frames'),properties.poses),
]}};
const bad=m=>{throw new CreativeError(400,m,'validation');};

export function validateSequences(raw,{seconds,characters=[],objects=[],environment='',complete=false,editing=false,ai=false,existingActionIdsByKey={},actionRefs}){
  if(raw===undefined&&!complete)return undefined;
  if(!Array.isArray(raw)||raw.length>32||(complete&&!raw.length))bad('A sequence plan needs 1–32 sequences per shot.');
  // Dependencies may link actions in sibling sequences of the same shot.
  const dependencyIds={};
  for(const input of raw)for(const action of Array.isArray(input?.actions)?input.actions:[]){
    const key=ai?action?.key:action?.id;
    if(typeof key!=='string')continue;
    if(Object.hasOwn(dependencyIds,key))bad('Duplicate action reference in shot: '+key+'.');
    dependencyIds[key]=ai?(existingActionIdsByKey[key]??randomUUID()):key;
  }
  if(actionRefs)for(const [key,id] of Object.entries(dependencyIds))actionRefs.set(key,id);
  const issues=[];
  const out=raw.map((input,i)=>collectValidation(issues,`Sequence ${i+1} (${String(input?.name??'').slice(0,100)})`,()=>{
    if(!input||typeof input!=='object'||Array.isArray(input))bad('Invalid sequence.');
    const text=(k,max)=>{const v=input[k];if(typeof v!=='string'||v.length>max||v.includes('\0'))bad('Invalid sequence '+k+'.');return v.trim();};
    const number=(k,min,max)=>{const v=input[k];if(!Number.isFinite(v)||v<min||v>max)bad('Invalid sequence '+k+'.');return v;};
    const bool=k=>{if(typeof input[k]!=='boolean')bad('Invalid sequence '+k+'.');return input[k];};
    const id=text('id',80),name=text('name',100),kind=text('kind',24),method=text('method',24),subjectId=text('subjectId',80),track=text('track',60);
    if(!/^[\w-]+$/.test(id)||!track||(!editing&&!name)||!sequenceKinds.includes(kind)||!sequenceMethods.includes(method))bad('Invalid sequence identity, category, track or method.');
    const audio=['narration','dialogue','music','ambience','sound'].includes(kind);
    if(!editing&&method!=='unsupported'&&audio!==(method==='audio'))bad('Audio and visual sequence methods are not interchangeable.');
    const members=['character','expression','face','mouth','dialogue'].includes(kind)?characters:kind==='object'?objects:['background','midground','foreground','environment'].includes(kind)?[environment]:[];
    if((subjectId&&!members.includes(subjectId))||(!editing&&!subjectId&&['character','expression','face','mouth','dialogue','object'].includes(kind)))throw referenceError('sequence subject',subjectId||undefined,members,`sequence "${name}"`);
    const start=number('start',0,seconds),end=number('end',start,seconds),speed=number('speed',.1,8),frameHint=number('frameHint',0,24);
    if(start===end||!Number.isInteger(frameHint))bad('Sequences need positive duration and a whole frame suggestion.');
    if(!Array.isArray(input.poses)||input.poses.length>24)bad('Invalid ordered pose list.');
    const fullFrame=input.fullFrame===undefined?false:bool('fullFrame');
    const poses=input.poses.map(x=>{if(typeof x!=='string'||!x.trim()||x.length>(fullFrame?fullFramePoseLineMax:200)||x.includes('\0'))bad('Invalid sequence pose.');if(fullFrame){const problem=creativeTextProblem(visualStateDescription(x),'Complete visual-state description',true,fullFrameDescriptionMax);if(problem)bad(problem);}return x.trim();});
    const description=text('description',fullFrame?fullFrameDescriptionMax:500);
    if(!editing&&(!description||(method==='frames'&&(poses.length<2||new Set(poses.map(p=>visualStateDescription(p).toLowerCase())).size<2))))bad('Describe each sequence and include at least two distinct states for multi-image playback.');
    if(fullFrame&&(kind!=='background'||!['static','frames'].includes(method)||bool('alpha')))bad('A complete shot illustration must be an opaque static or frame-based background sequence.');
    const sequence={id,name,kind,fullFrame,subjectId,track,start,end,speed,loop:bool('loop'),hold:bool('hold'),method,perspective:text('perspective',160),description,
      action:text('action',160),positive:text('positive',650),negative:text('negative',400),alpha:bool('alpha'),poses,frameHint,continuity:text('continuity',fullFrame?creativeTextSafetyMax:400),reuseKey:text('reuseKey',80)};
    if(input.visualStateIds!==undefined){
      const ids=input.visualStateIds;
      if(!fullFrame||!Array.isArray(ids)||ids.length!==(method==='static'?1:poses.length)||new Set(ids).size!==ids.length||ids.some(v=>typeof v!=='string'||!/^\w[\w-]{0,79}$/.test(v)))bad('Invalid persistent visual-state IDs.');
      sequence.visualStateIds=ids.slice();
    }
    // Providers author ordered occurrences, not persistent IDs. Allocate them
    // deterministically on normalization; older manual plans remain readable.
    if(ai&&fullFrame&&!sequence.visualStateIds)sequence.visualStateIds=Array.from({length:method==='static'?1:poses.length},(_,index)=>visualStateId(sequence,index));
    if(input.stateDirections!==undefined){
      if(!Array.isArray(input.stateDirections)||input.stateDirections.length>24)bad('Invalid visual-state direction list.');
      const seen=new Set(),descriptions=method==='static'?[staticVisualState]:poses.map(visualStateDescription);
      const directions=input.stateDirections.map(d=>{
        if(!d||typeof d.state!=='string'||!visualChangeMagnitudes.includes(d.change)||typeof d.preserve!=='string')bad('Visual-state direction must match one distinct authored state, with a valid change magnitude and preservation instruction.');
        const occurrence=d.stateIndex??null;
        if(occurrence!==null&&(!Number.isSafeInteger(occurrence)||occurrence<0||occurrence>=descriptions.length))bad('Invalid visual-state occurrence index.');
        const matches=descriptions.flatMap((description,index)=>description===d.state&&(occurrence===null||occurrence===index)&&(d.stateId===undefined||d.stateId===visualStateId(sequence,index))?[index]:[]);
        if(matches.length!==1||seen.has(matches[0]))bad('Visual-state direction must identify exactly one authored occurrence. Distinguish repeated descriptions by state ID.');
        seen.add(matches[0]);
        const preserveProblem=creativeTextProblem(d.preserve,'Visual-state continuity instruction',false);if(preserveProblem)bad(preserveProblem);
        const result={state:d.state,...(d.stateId!==undefined||ai||occurrence!==null?{stateId:visualStateId(sequence,matches[0])}:{}),change:d.change,preserve:d.preserve.trim()};
        const allowed=new Set([...characters,...objects,environment].filter(Boolean));
        if(!ai&&d.manualOverride===true)result.manualOverride=true;
        if(d.visibleSubjectIds!==undefined&&d.visibleSubjectIds!==null){
          if(!Array.isArray(d.visibleSubjectIds)||d.visibleSubjectIds.length>32||new Set(d.visibleSubjectIds).size!==d.visibleSubjectIds.length||d.visibleSubjectIds.some(id=>typeof id!=='string'||!allowed.has(id)))bad('Visible subjects must be distinct registered shot identity IDs.');
          result.visibleSubjectIds=d.visibleSubjectIds.slice();
        }
        if(d.primaryConditioningId!==undefined&&d.primaryConditioningId!==null){if(typeof d.primaryConditioningId!=='string'||!allowed.has(d.primaryConditioningId)||result.visibleSubjectIds&&!result.visibleSubjectIds.includes(d.primaryConditioningId))bad('Primary conditioning identity must be visible in this state.');result.primaryConditioningId=d.primaryConditioningId;}
        if(d.subjectStates!==undefined&&d.subjectStates!==null){
          if(!Array.isArray(d.subjectStates)||d.subjectStates.length>32)bad('Invalid subject state overrides.');
          const ids=new Set();result.subjectStates=d.subjectStates.map(subject=>{
            if(!subject||typeof subject.identityId!=='string'||!allowed.has(subject.identityId)||ids.has(subject.identityId)||result.visibleSubjectIds&&!result.visibleSubjectIds.includes(subject.identityId))bad('Subject state overrides require distinct visible registered identities.');
            ids.add(subject.identityId);const item={identityId:subject.identityId};
            for(const key of ['appearance','clothing','pose','placement','expression'])if(subject[key]!==undefined&&subject[key]!==null){const problem=creativeTextProblem(subject[key],'Subject state '+key,false);if(problem)bad(problem);item[key]=subject[key].trim();}
            return item;
          });
        }
        for(const key of ['shotDescription','focus','placement','framing','visibleText','expression','changes','composition','foreground','midground','background','lighting','atmosphere','perspective','cameraDirection','continuity']){
          if(d[key]===undefined||d[key]===null)continue;
          const problem=creativeTextProblem(d[key],'Visual state '+key,false);if(problem)bad(problem);
          result[key]=d[key].trim();
        }
        return result;
      });
      if(directions.length&&(!fullFrame||!['static','frames'].includes(method)))bad('Visual-state directions apply only to complete shot sequences.');
      if(directions.length)sequence.stateDirections=directions;
    }
    const actionExtension=validateActionExtension({...input,characters,objects,environments:[environment],...sequence},{ai,existingIdsByKey:ai?dependencyIds:existingActionIdsByKey,dependencyIds});
    return {...sequence,...actionExtension};
  }));
  throwValidation(issues);
  if(ai){
    // Two AI sequences that collide on one track are given separate tracks, which is how parallel action is written.
    const placed=[];
    for(const seq of out){
      const base=seq.track.slice(0,54);let n=1;
      while(placed.some(o=>o.track===seq.track&&seq.start<o.end&&o.start<seq.end))seq.track=`${base}-${++n}`;
      placed.push(seq);
    }
  }
  if(!editing){
    const tracks=new Map();
    for(const seq of out){const track=tracks.get(seq.track)??[];track.push(seq);tracks.set(seq.track,track);}
    for(const [name,track] of tracks){
      track.sort((a,b)=>a.start-b.start);
      if(track.some((s,i)=>i>0&&s.start<track[i-1].end))bad('Overlapping sequences on track '+name+'. Use separate tracks for independent action.');
    }
  }
  return out;
}
