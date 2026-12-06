import {motionTypes} from '../../shared/motion-intent.ts';
import {randomUUID} from 'node:crypto';
import {actionCategories,actionChannels,actionEventKinds,actionSchemaVersion,roundHalfUpMilliseconds} from '../../shared/actions.ts';
import {sequenceMethods} from '../../shared/sequences.ts';
import {CreativeError,collectValidation,throwValidation} from './providers.mjs';

const fail=message=>{throw new CreativeError(400,message,'validation');};
const categoryChannels={
  character:['root','body','legs','arms','hands','head','eyes','face','mouth','clothing','hair'],
  object:['object'],
  environment:['environment','background','midground','foreground','particles','atmosphere','lighting'],
  camera:['camera'],
  audio:['audio','narration','dialogue','music','ambience','sound'],
};
export const actionDetailKeys={
  character:['bodyPosture','limbPositions','headOrientation','eyeDirection','facialExpression','handGesture','weightTransfer','balance','groundContact','clothingBehavior','hairBehavior','interaction'],
  object:['position','orientation','rotation','scale','attachment','contact','manipulation','interactionState'],
  environment:['targetLayer','direction','speed','parallax','atmosphere','particleBehavior','density','lightingChange'],
  camera:['initialFraming','finalFraming','cameraPosition','trackingDirection','zoom','rotation','subjectFocus','transitionBehavior'],
  audio:['sourceId','speakerId','emotionalDelivery','volumeChanges','synchronization','pauses'],
};
export const actionTransparency=['','opaque','transparent','partial','native-alpha','procedural'];
const asObject=(value,label)=>{if(!value||typeof value!=='object'||Array.isArray(value))fail('Invalid '+label+'.');return value;};
const asText=(value,label,max=800,required=false)=>{
  if(typeof value!=='string'||value.length>max||value.includes('\0')||(required&&!value.trim()))fail('Invalid '+label+'.');
  return value.trim();
};
const asNumber=(value,label,min,max)=>{if(!Number.isFinite(value)||value<min||value>max)fail('Invalid '+label+'.');return value;};
const asId=(value,label)=>{if(typeof value!=='string'||! /^[\w-]{1,100}$/.test(value))fail('Invalid '+label+' ID.');return value;};
const textList=(value,label,maxItems=40,maxLength=180)=>{
  if(!Array.isArray(value)||value.length>maxItems)fail('Invalid '+label+'.');
  return value.map((x,i)=>asText(x,label+' '+(i+1),maxLength,true));
};
const clone=value=>structuredClone(value);
const versionSupported=value=>value===actionSchemaVersion;
const secMs=(seconds,label)=>{
  try{return roundHalfUpMilliseconds(seconds);}catch{fail('Invalid '+label+'.');}
};
const msSeconds=ms=>ms/1000;
const normalizeSeconds=(value,label)=>msSeconds(secMs(value,label));

// Rebase only when the entire collection fits the shot window, and the
// documented sequence-local interpretation is impossible. Never move states
// that already use elapsed action time.
function rebaseShotActions(actions,sequence){
  const {start,end,speed}=sequence, limit=(end-start)*speed;
  if(sequence.loop||sequence.actionCycle||!Number.isFinite(start)||start<=0||!Number.isFinite(limit)||limit<=0)return actions;
  const points=actions.flatMap(a=>a.timing?.type==='interval'?[a.timing.start,a.timing.end]:a.timing?.type==='event'?[a.timing.at]:[NaN]);
  if(!points.some(x=>x>limit+1e-7)||!points.every(x=>Number.isFinite(x)&&x>=start-1e-7&&x<=end+1e-7))return actions;
  const time=x=>normalizeSeconds(Math.max(0,x-start)*speed,'generated action time');
  return actions.map(a=>{
    const t=a.timing;
    if(t.type==='event')return {...a,timing:{...t,at:time(t.at)}};
    const phase=entries=>{
      if(!Array.isArray(entries))return entries;
      const duration=t.end-t.start;
      const useShot=entries.some(x=>x?.at>duration+1e-7)&&entries.every(x=>Number.isFinite(x?.at)&&x.at>=t.start-1e-7&&x.at<=t.end+1e-7);
      return entries.map(x=>!Number.isFinite(x?.at)?x:{...x,at:normalizeSeconds(Math.max(0,x.at-(useShot?t.start:0))*speed,'generated state time')});
    };
    return {...a,timing:{...t,start:time(t.start),end:time(t.end)},progression:phase(a.progression),visualStates:phase(a.visualStates)};
  });
}

// AI sometimes writes shot-relative action times inside a shorter authored loop.
// Fit the whole collection together so concurrent phases retain their relative timing.
function fitGeneratedActionTimes(actions,sequence,cycle){
  const limit=cycle?.duration??(sequence.end-sequence.start)*sequence.speed;
  const last=Math.max(0,...actions.map(a=>a?.timing?.type==='interval'?a.timing.end:a?.timing?.at));
  if(!Number.isFinite(last)||!Number.isFinite(limit)||limit<=0||last<=limit)return actions;
  const scale=limit/last;
  return actions.map(action=>{
    const timing=action.timing;
    const time=value=>Number.isFinite(value)?normalizeSeconds(value*scale,'generated action time'):value;
    return {...action,timing:timing.type==='interval'?{...timing,start:time(timing.start),end:time(timing.end)}:{...timing,at:time(timing.at)},
      progression:Array.isArray(action.progression)?action.progression.map(p=>({...p,at:time(p.at)})):action.progression,
      visualStates:Array.isArray(action.visualStates)?action.visualStates.map(p=>({...p,at:time(p.at)})):action.visualStates,
      ...(action.transition?{transition:{...action.transition,duration:time(action.transition.duration)}}:{})};
  });
}

// A full-shot composition can have a small duration drift in AI output.
// Fit its complete interval schedule together, preserving order, overlaps and
// state timing. Larger mismatches, events and partial-shot clocks need review.
function fitFullFrameSchedule(actions,sequence){
  if(!sequence.fullFrame||sequence.loop||sequence.start!==0||!actions.length)return actions;
  const limit=(sequence.end-sequence.start)*sequence.speed;
  if(!Number.isFinite(limit)||limit<=0||!actions.every(a=>a.timing?.type==='interval'&&
    Number.isFinite(a.timing.start)&&Number.isFinite(a.timing.end)&&a.timing.start>=0&&a.timing.end>a.timing.start))return actions;
  const first=Math.min(...actions.map(a=>a.timing.start)),last=Math.max(...actions.map(a=>a.timing.end));
  if(first!==0||last<=limit||last>limit*1.2)return actions;
  if(!actions.every(a=>typeof a.description==='string'))return actions;
  const fitted=fitGeneratedActionTimes(actions,sequence);
  return fitted.map(a=>({...a,description:a.description+
    ` [Review: fitted AI action schedule from ${last}s to ${limit}s; review pacing.]`}));
}

function validateTiming(raw,sequence,cycle){
  const v=asObject(raw,'action timing'),durationMs=cycle?secMs(cycle.duration,'cycle duration'):secMs(sequence.end-sequence.start,'sequence duration');
  const speed=sequence.speed;
  if(v.type==='interval'){
    const startMs=secMs(asNumber(v.start,'action start',0,600),'action start');
    const endMs=secMs(asNumber(v.end,'action end',0,600),'action end');
    if(endMs<=startMs)fail('Positive-duration action collapsed or has no duration after millisecond normalization.');
    if(cycle){
      if(endMs>durationMs)fail('Action interval exceeds its authored cycle.');
    }else if(endMs/speed>durationMs+1e-7){
      fail('Action playback exceeds its scheduled sequence.');
    }
    const effectiveStartMs=secMs((sequence.start??0)+(startMs/1000)/speed,'effective action start');
    const effectiveEndMs=secMs((sequence.start??0)+(endMs/1000)/speed,'effective action end');
    if(effectiveEndMs<=effectiveStartMs)fail('Positive-duration action collapsed to zero after playback-speed evaluation.');
    return {type:'interval',start:msSeconds(startMs),end:msSeconds(endMs)};
  }
  if(v.type==='event'){
    const atMs=secMs(asNumber(v.at,'action event time',0,600),'action event time');
    if(!actionEventKinds.includes(v.eventKind))fail('Invalid action event kind.');
    if(cycle){
      if(atMs>durationMs)fail('Action event exceeds its authored cycle.');
    }else if(atMs/speed>durationMs+1e-7){
      fail('Action event exceeds its scheduled sequence.');
    }
    const wallMs=secMs((sequence.start??0)+(atMs/1000)/speed,'effective action event time');
    const sequenceEndMs=secMs(sequence.end,'sequence end');
    if(wallMs===sequenceEndMs&&!['exit','transition'].includes(v.eventKind))fail('An event at the sequence endpoint must be an explicit exit or transition.');
    return {type:'event',at:msSeconds(atMs),eventKind:v.eventKind};
  }
  fail('Action timing type must be interval or event.');
}

function validateGuidance(raw){
  const v=asObject(raw,'action visual guidance');
  const transparency=v.transparency??'';
  if(!actionTransparency.includes(transparency))fail('Invalid action transparency requirement.');
  return {
    positive:asText(v.positive??'','positive action guidance'),negative:asText(v.negative??'','negative action guidance'),
    framing:asText(v.framing??'','action framing',240),perspective:asText(v.perspective??'','action perspective',240),
    lighting:asText(v.lighting??'','action lighting',240),transparency,
    generationBackground:asText(v.generationBackground??'','action generation background',240),
    alignment:asText(v.alignment??'','action alignment',240),
  };
}

function validateDetails(raw,category){
  const v=asObject(raw,'category-specific action details'),allowed=new Set(actionDetailKeys[category]);
  for(const key of Object.keys(v))if(!allowed.has(key))fail('Action detail '+key+' does not apply to '+category+' actions.');
  return Object.fromEntries(Object.entries(v).filter(([,value])=>value!==null&&value!==undefined).map(([k,value])=>[k,asText(value,'action detail '+k,500)]));
}

function validateAction(raw,{sequence,cycle,ai,existingIdsByKey,actionsById}){
  const v=asObject(raw,'structured action');
  let category=v.category;
  if(!actionCategories.includes(category))fail('Invalid action category.');
  let channel=asId(v.channel,'movement channel');
  const reconciliation=[];
  if(ai&&['object','environment'].includes(category)&&actionChannels.includes(channel)){
    const memberships=Object.entries({character:sequence.characters??[],object:sequence.objects??[],environment:sequence.environments??[]})
      .filter(([,ids])=>v.subjectId&&ids.includes(v.subjectId)).map(([kind])=>kind);
    // Reconcile only a uniquely registered object/environment subject. Never
    // invent a door identity or reinterpret a character as scenery.
    if(memberships.length===1&&['object','environment'].includes(memberships[0])){
      if(category!==memberships[0]){
        reconciliation.push(`category ${category} → ${memberships[0]}`);
        category=memberships[0];
      }
      if(!categoryChannels[category].includes(channel)&&['object','environment'].includes(channel)){
        reconciliation.push(`channel ${channel} → ${category}`);
        channel=category;
      }
    }
  }
  if(!actionChannels.includes(channel)||!categoryChannels[category].includes(channel))fail('Movement channel does not apply to this action category.');
  const temporaryKey=ai?asId(v.key,'temporary action key'):null;
  if(ai&&Object.hasOwn(v,'id'))fail('AI output cannot assign persistent action IDs.');
  if(!ai&&Object.hasOwn(v,'key'))fail('Temporary action keys cannot be persisted.');
  const id=ai?(existingIdsByKey?.[temporaryKey]??randomUUID()):asId(v.id,'action');
  if(actionsById.has(id))fail('Duplicate action ID.');
  const timing=validateTiming(v.timing,sequence,cycle);
  const maximum=cycle?.duration??(timing.type==='interval'?timing.end-timing.start:Math.max(0,(sequence.end-sequence.start)*sequence.speed));
  let progressionInput=v.progression;
  if(ai&&Array.isArray(progressionInput)&&progressionInput.length&&progressionInput.every(p=>Number.isFinite(p?.at)&&p.at>=0)){
    const last=Math.max(...progressionInput.map(p=>p.at));
    if(last>maximum+1e-7){
      const absoluteInterval=!cycle&&timing.type==='interval'&&progressionInput.every(p=>p.at>=timing.start&&p.at<=timing.end+1e-7);
      progressionInput=progressionInput.map(p=>({...p,at:absoluteInterval?Math.max(0,p.at-timing.start):p.at*maximum/last}));
    }
  }
  const progression=Array.isArray(progressionInput)?progressionInput.map((item,i)=>{
    const p=asObject(item,'action progression');
    const at=normalizeSeconds(asNumber(p.at,'progression time',0,600),'progression time');
    if(at>maximum+1e-7)fail('Action progression exceeds its timeline.');
    return {at,state:asText(p.state,'progression state',500,true),note:asText(p.note??'','progression note',300)};
  }):fail('Action progression must be an array.');
  const transition=asObject(v.transition,'action transition');
  const deps=asObject(v.dependencies,'action dependencies');
  const dependencyKeys=['previous','next','concurrent','requires','conflicts'];
  const references=Object.fromEntries(dependencyKeys.map(key=>[key,textList(deps[key]??[],'action '+key+' dependencies',32,100)]));
  const rawDetails=asObject(v.details,'category-specific action details');
  const misplaced=ai?Object.entries(rawDetails).filter(([key,value])=>
    value!=null&&!actionDetailKeys[category].includes(key)&&Object.values(actionDetailKeys).some(keys=>keys.includes(key))):[];
  const details=validateDetails(ai?Object.fromEntries(Object.entries(rawDetails).filter(([key])=>
    !misplaced.some(([moved])=>moved===key))):rawDetails,category);
  const description=asText(asText(v.description,'action description',800,true)+(misplaced.length?' '+misplaced.map(([key,value])=>
    key+': '+asText(value,'action detail '+key,500)).join('; '):'')+
    (reconciliation.length?' [Review: registered subject reconciliation: '+reconciliation.join('; ')+'.]':''),'action description',800,true);
  const subjectId=asText(v.subjectId??'','action subject',100);
  const members=category==='character'?sequence.characters:category==='object'?sequence.objects:category==='environment'?sequence.environments:null;
  if(members&&subjectId&&!members.includes(subjectId))fail('Action “'+asText(v.name,'action name',100,true)+'” uses subject “'+subjectId+'” outside its '+category+' category. Use a registered '+category+' subject.');
  if(category==='character'&&!subjectId)fail('Character actions require a subject.');
  if(category==='object'&&!subjectId)fail('Object actions require a subject.');
  if(category==='audio'&&!subjectId&&!details.sourceId&&!details.speakerId)fail('Audio actions require a speaker or source.');
  const method=v.productionMethod;
  if(v.motionType!==undefined&&v.motionType!==null&&!motionTypes.includes(v.motionType))fail('Invalid motion type.');
  if(!sequenceMethods.includes(method))fail('Invalid structured action production method.');
  if(ai&&['rig','layered','unsupported'].includes(method))fail('Generated action '+v.name+' uses '+method+', which this production workflow cannot render.');
  // Playback speed does not change a static image's hold. Do not apply
  // this default to frame, procedural, audio, or otherwise moving actions.
  const proposedSpeed=ai&&method==='static'&&timing.type==='interval'&&v.hold===true&&v.speed===0?1:v.speed??1;
  if(!Number.isFinite(proposedSpeed)||proposedSpeed<.1||proposedSpeed>8)
    fail('Invalid action speed: '+JSON.stringify(proposedSpeed)+' (expected 0.1–8).');
  const speed=proposedSpeed,intensity=asNumber(v.intensity??50,'action intensity',0,100);
  const finalState=asText(v.finalState??'','final action state',500);
  const initialState=asText(v.initialState??'','initial action state',500);
  if(timing.type==='interval'&&(!initialState||!finalState))fail('Duration-based actions need initial and final states.');
  // Recover an AI frame action only when it already describes both endpoints.
  // Keep manual edits strict and never invent a missing movement description.
  let proposedStates=v.visualStates??[];
  if(ai&&method==='frames'&&Array.isArray(v.visualStates)&&proposedStates.length===0&&
    timing.type==='interval'&&initialState&&finalState&&initialState!==finalState&&maximum>=.067){
    const beats=progression.filter(p=>p.state&&p.state!==initialState&&p.state!==finalState);
    const lastVisible=normalizeSeconds(maximum-Math.min(.1,maximum/4),'visual state time');
    const availableMs=secMs(lastVisible,'visual state time');
    if(availableMs>=beats.length+1){
      // These are inferred display times; keep the authored descriptions and
      // order while leaving the final pose visible before the action ends.
      proposedStates=[{at:0,description:initialState},...beats.map((p,i)=>({
        at:msSeconds(Math.round((i+1)*availableMs/(beats.length+1))),
        description:p.state})),{at:lastVisible,description:finalState}];
    }
  }
  if(!Array.isArray(proposedStates)||proposedStates.length>48)fail('An action needs at most 48 visual states.');
  // AI sometimes uses shot-relative timestamps for states of an action that
  // begins later in the shot. Rebase only when every state fits that action's
  // absolute interval and the final state exceeds its relative duration.
  const absoluteStates=ai&&!cycle&&timing.type==='interval'&&proposedStates.length>0&&
    proposedStates.every(state=>Number.isFinite(state?.at)&&state.at>=timing.start&&state.at<=timing.end+1e-7)&&
    proposedStates.some(state=>state.at>maximum+1e-7);
  const visualStates=proposedStates.map(state=>{
    const entry=asObject(state,'visual state');
    const time=absoluteStates?entry.at-timing.start:entry.at;
    if(!Number.isFinite(time)||time<0||time>maximum+1e-7)
      fail('Invalid visual state time: '+(JSON.stringify(time)??'missing')+' (expected 0–'+Number(maximum.toFixed(6))+'s).');
    const at=normalizeSeconds(Math.min(time,maximum),'visual state time');
    return {id:entry.id===undefined?randomUUID():asId(entry.id,'visual state'),at,
      description:asText(entry.description,'visual state description',500,true),prompt:asText(entry.prompt??'','visual state prompt',1200),
      ...(entry.anchor==null?{}:{anchor:{x:asNumber(asObject(entry.anchor,'visual state anchor').x,'anchor x',0,1),
        y:asNumber(entry.anchor.y,'anchor y',0,1),
        ...(entry.anchor.contactX==null?{}:{contactX:asNumber(entry.anchor.contactX,'source contact x',0,1)}),
        ...(entry.anchor.contactY==null?{}:{contactY:asNumber(entry.anchor.contactY,'source contact y',0,1)})}})};
  });
  if(ai&&method==='frames'&&timing.type==='interval'&&visualStates.length>1){
    const last=visualStates.at(-1),earlier=visualStates.at(-2);
    if(last.at===normalizeSeconds(maximum,'visual state time')){
      const visibleAt=normalizeSeconds(maximum-Math.min(.1,maximum/4),'visual state time');
      if(visibleAt>earlier.at)last.at=visibleAt;
    }
  }
  if(new Set(visualStates.map(x=>x.id)).size!==visualStates.length||visualStates.some((x,i)=>i>0&&x.at<=visualStates[i-1].at))fail('Visual states need unique IDs and increasing times.');
  if(method==='frames'&&v.visualStates!==undefined&&visualStates.length<2)fail('Frame-based actions need at least two visual states.');
  const common={id,name:asText(v.name,'action name',100,true),category,subjectId,channel,timing,
    objective:asText(v.objective,'action objective',500,true),description,
    initialState,progression,finalState,direction:asText(v.direction??'','action direction',240),speed,intensity,
    transition:{duration:normalizeSeconds(asNumber(transition.duration??0,'transition duration',0,60),'transition duration'),easing:asText(transition.easing??'linear','action easing',80,true)},
    hold:v.hold===undefined?false:v.hold,productionMethod:method,keyStates:textList(v.keyStates??[],'action key states'),
    guidance:validateGuidance(v.guidance),dependencies:references,details,
    ...(v.visualStates===undefined&&visualStates.length===0?{}:{visualStates}),...(v.motionType?{motionType:v.motionType}:{})};
  if(typeof common.hold!=='boolean')fail('Invalid action hold behavior.');
  if(temporaryKey)common.key=temporaryKey;
  return common;
}

export function validateActionCycle(raw,sequence){
  if(raw===undefined||raw===null){
    if(sequence.loop)fail('Structured actions on a repeating sequence require an explicit action cycle.');
    return undefined;
  }
  if(!sequence.loop)fail('Action cycle metadata is only valid on a repeating sequence.');
  const v=asObject(raw,'action cycle'),durationMs=secMs(asNumber(v.duration,'cycle duration',0.001,600),'cycle duration');
  if(durationMs===0)fail('Action cycle duration collapsed to zero after millisecond normalization.');
  const phaseMs=secMs(asNumber(v.phase??0,'cycle phase',0,600),'cycle phase');
  if(phaseMs>=durationMs)fail('Initial cycle phase must be less than the cycle duration.');
  const finalBehavior=v.finalBehavior??'truncate';
  if(!['truncate','exit','continue'].includes(finalBehavior))fail('Invalid final-cycle behavior.');
  return {duration:msSeconds(durationMs),phase:msSeconds(phaseMs),finalBehavior};
}

/** Local-only reconciliation: provider keys select existing local IDs or receive new UUIDs. */
export function validateActionCollection(raw,{sequence,ai=false,existingIdsByKey={},dependencyIds={}}={}){
  if(!Array.isArray(raw)||raw.length>128)fail('A structured action collection must contain 0–128 actions.');
  const checked=raw.map(item=>asObject(item,'structured action'));
  const first=ai?(sequence.actionCycle?fitGeneratedActionTimes(checked,sequence,sequence.actionCycle):
    fitFullFrameSchedule(rebaseShotActions(checked,sequence),sequence)):checked;
  if(ai){
    const keys=first.map(x=>asId(x.key,'temporary action key'));
    if(new Set(keys).size!==keys.length)fail('Temporary action keys must be unique.');
  }
  const ids=new Map();
  const cycle=sequence.actionCycle;
  const issues=[];
  const actions=first.map((v,i)=>collectValidation(issues,`Action ${i+1} (${String(v.name??'').slice(0,100)})`,()=>{
    const action=validateAction(v,{sequence,cycle,ai,existingIdsByKey,actionsById:ids});
    ids.set(action.id,action);
    return action;
  }));
  throwValidation(issues);
  const refs=new Set([...actions.map(x=>ai?x.key:x.id),...Object.keys(dependencyIds)]);
  for(const action of actions){
    const from=ai?new Map(actions.map(x=>[x.key,x.id])):null;
    for(const key of ['previous','next','concurrent','requires','conflicts']){
      let values=action.dependencies[key];
      if(ai&&['previous','next','concurrent'].includes(key)){
        const missing=values.filter(ref=>!refs.has(ref));
        if(missing.length){
          action.description+=' [Review: unresolved '+key+' action reference: '+missing.join(', ')+'.]';
          values=values.filter(ref=>refs.has(ref));
        }
      }
      if(values.some(ref=>!refs.has(ref)))fail('Unknown '+key+' action dependency.');
      action.dependencies[key]=[...new Set(values.map(ref=>from?.get(ref)??dependencyIds[ref]??ref))];
    }
    if(action.dependencies.conflicts.includes(action.id))fail('An action cannot conflict with itself.');
    if(action.dependencies.concurrent.includes(action.id))fail('An action cannot be concurrent with itself.');
  }
  return actions.map(({key,...action})=>action);
}

export function validateActionExtension(sequence,{ai=false,existingIdsByKey={},dependencyIds={}}={}){
  const hasActions=Object.hasOwn(sequence,'actions'),hasVersion=Object.hasOwn(sequence,'actionSchemaVersion');
  if(!hasActions&&!hasVersion){
    if(Object.hasOwn(sequence,'actionCycle'))fail('Action cycle metadata requires a structured-action extension.');
    return {};
  }
  if(hasActions!==hasVersion)fail('Structured actions and actionSchemaVersion must be present together.');
  if(!Number.isSafeInteger(sequence.actionSchemaVersion)||sequence.actionSchemaVersion<1)fail('Invalid action schema version.');
  if(!versionSupported(sequence.actionSchemaVersion)){
    if(ai)fail('The provider returned an unsupported action schema version.');
    return {actionSchemaVersion:sequence.actionSchemaVersion,actions:clone(sequence.actions),...(Object.hasOwn(sequence,'actionCycle')?{actionCycle:clone(sequence.actionCycle)}:{})};
  }
  if(!Array.isArray(sequence.actions))fail('Structured actions must be an array.');
  const shell={...sequence,characters:sequence.characters??[],objects:sequence.objects??[],environments:sequence.environments??[]};
  const actionCycle=sequence.actions.length||Object.hasOwn(sequence,'actionCycle')
    ?validateActionCycle(sequence.actionCycle,shell):undefined;
  const actions=validateActionCollection(sequence.actions,{sequence:shell,ai,existingIdsByKey,dependencyIds});
  return {actionSchemaVersion,actions,...(actionCycle?{actionCycle}:{})};
}

export function actionTimingStatus(sequence){
  if(sequence.actions===undefined)return 'legacy-compatible';
  if(sequence.actionSchemaVersion!==actionSchemaVersion)return 'unsupported-version';
  return sequence.actions.length?'available':'enhancement-required';
}

/** Evaluates action occurrences using authored seconds, quantizing only final boundaries. */
export function* actionOccurrences(sequence){
  const actions=sequence.actions;
  if(!Array.isArray(actions)||sequence.actionSchemaVersion!==actionSchemaVersion)return;
  const sequenceStart=sequence.start,sequenceEnd=sequence.end,duration=sequenceEnd-sequenceStart,speed=sequence.speed;
  const cycle=sequence.actionCycle;
  if(!cycle){
    for(const action of actions){
      if(action.timing.type==='event'){
        const at=roundHalfUpMilliseconds(sequenceStart+action.timing.at/speed);
        const end=roundHalfUpMilliseconds(sequenceEnd);
        if(at<end||(at===end&&['exit','transition'].includes(action.timing.eventKind)))yield {actionId:action.id,type:'event',eventKind:action.timing.eventKind,atMs:at};
      }else{
        const start=roundHalfUpMilliseconds(sequenceStart+action.timing.start/speed),end=roundHalfUpMilliseconds(sequenceStart+action.timing.end/speed);
        if(end>start)yield {actionId:action.id,type:'interval',startMs:start,endMs:end};
      }
    }
    return;
  }
  const cycleMs=roundHalfUpMilliseconds(cycle.duration),phaseMs=cycle.phase*1000;
  const sequenceStartMs=roundHalfUpMilliseconds(sequenceStart),sequenceEndMs=roundHalfUpMilliseconds(sequenceEnd);
  for(const action of actions){
    for(let index=0;;index++){
      if(action.timing.type==='event'){
        const authoredAt=roundHalfUpMilliseconds(action.timing.at);
        // Endpoint events are the next cycle's start. Their first occurrence is cycle 1, never the initial sequence boundary.
        const cycleBoundary=(authoredAt===cycleMs?(index+1)*cycleMs:index*cycleMs);
        const exact=sequenceStart+(cycleBoundary-phaseMs)/1000/speed;
        if(exact<sequenceStart-1e-9)continue;
        const at=roundHalfUpMilliseconds(exact);
        if(at>sequenceEndMs)break;
        if(at===sequenceEndMs&&!['exit','transition'].includes(action.timing.eventKind))break;
        if(at>=sequenceStartMs)yield {actionId:action.id,type:'event',eventKind:action.timing.eventKind,atMs:at,cycle:index};
      }else{
        const exactStart=sequenceStart+(index*cycleMs+action.timing.start*1000-phaseMs)/1000/speed;
        const exactEnd=sequenceStart+(index*cycleMs+action.timing.end*1000-phaseMs)/1000/speed;
        if(exactEnd<=sequenceStart+1e-9)continue;
        const start=exactStart<=sequenceStart?sequenceStartMs:roundHalfUpMilliseconds(exactStart);
        const end=Math.min(sequenceEndMs,roundHalfUpMilliseconds(exactEnd));
        if(start>=sequenceEndMs)break;
        if(end>start)yield {actionId:action.id,type:'interval',startMs:start,endMs:end,cycle:index};
      }
    }
  }
}

/** Track names are ignored; this reports the real composition requirement for overlapping actions. */
export function analyzeActionCompatibility(sequences){
  const rows=[],entries=sequences.flatMap(sequence=>(sequence.actions??[]).map(action=>({sequence,action})));
  for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
      const {sequence:a,action:aa}=entries[i],{sequence:b,action:bb}=entries[j];
      if(aa.id===bb.id||!aa.subjectId||aa.subjectId!==bb.subjectId)continue;
      if(aa.timing.type!=='interval'||bb.timing.type!=='interval')continue;
      const aStart=a.start+aa.timing.start/a.speed,aEnd=a.start+aa.timing.end/a.speed;
      const bStart=b.start+bb.timing.start/b.speed,bEnd=b.start+bb.timing.end/b.speed;
      if(aStart>=bEnd||bStart>=aEnd)continue;
      let status;
      if(aa.channel===bb.channel)status='conflicting';
      else if(a.method==='frames'&&b.method==='frames')status='requires-combined-pose';
      else if(a.method==='layered'&&b.method==='layered')status='available-but-unverified';
      else status='unverified-compatibility';
      rows.push({firstSequenceId:a.id,firstActionId:aa.id,secondSequenceId:b.id,secondActionId:bb.id,status,tracksSeparated:a.track!==b.track});
  }
  return rows;
}
