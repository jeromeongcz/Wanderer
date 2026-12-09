import {safeBackground} from '../../shared/scene-plan-repair.ts';
import {resolveIdentityAlias} from '../../shared/identity-reference-repair.ts';
import {CreativeError} from './providers.mjs';
import {proposeFinalPoseTiming} from '../../shared/pose-timing-repair.ts';
import { assetKinds, cameraMoves } from '../../shared/creative-v2.ts';
import { sequenceKinds, sequenceMethods,fullFrameHintRepair } from '../../shared/sequences.ts';

/**
 * The AI follows the plan's shape but sometimes gets a cross-reference or a sum slightly wrong (a sequence naming a subject
 * that isn't in the shot, an exit longer than the time left). One such slip used to throw away a whole paid plan. These
 * repairs apply only to AI output; anything the user types or saves is still checked strictly.
 */
const fit=(value,low,high,fallback=low)=>Math.min(high,Math.max(low,Number.isFinite(value)?value:fallback));
const clip=(value,max)=>(typeof value==='string'?value.replaceAll('\0',''):'').slice(0,max);
const rows=(value,max)=>(Array.isArray(value)?value:[]).filter(x=>x&&typeof x==='object'&&!Array.isArray(x)).slice(0,max);
const characterKinds=['character','expression','face','mouth','dialogue'];
const placeKinds=['background','midground','foreground','environment'];
const audioKinds=['narration','dialogue','music','ambience','sound'];

/** Reconcile named speakers before roster validation; never discard authored dialogue. */
export function repairPlanReferences(raw){
  if(!raw||!Array.isArray(raw.characters)||!Array.isArray(raw.scenes))return raw;
  const out=structuredClone(raw);
  const entries=value=>Array.isArray(value)?value:[];
  const same=(value,member)=>value===member.name||value===member.identity?.id;
  const usedAsCharacter=member=>out.scenes.some(scene=>{
    if(!scene||typeof scene!=='object')return false;
    if(entries(scene.characters).some(value=>same(value,member))||entries(scene.dialogue).some(line=>same(line?.speaker,member)))return true;
    return entries(scene.production?.shots).some(shot=>
      entries(shot?.characterIds).some(value=>same(value,member))||
      entries(shot?.dialogue).some(line=>same(line?.speakerId,member))||
      entries(shot?.sequences).some(sequence=>
        (['character','expression','face','mouth','dialogue'].includes(sequence?.kind)&&same(sequence.subjectId,member))||
        entries(sequence?.actions).some(action=>action?.category==='character'&&same(action.subjectId,member))));
  });
  const otherIdentities=[...(Array.isArray(out.environments)?out.environments:[]).map(x=>({id:x?.identity?.id,name:x?.name})),
    ...(Array.isArray(out.props)?out.props:[]).map(x=>({id:x?.id,name:x?.name}))];
  // Some plans repeat an environment or prop in the character roster with the
  // same ID and name. Drop only an unused duplicate; referenced or ambiguous
  // identities still fail validation rather than changing a subject's role.
  out.characters=out.characters.filter(member=>!otherIdentities.some(x=>x.id&&x.id===member?.identity?.id&&x.name===member?.name)||usedAsCharacter(member));
  const resolve=value=>{
    if(typeof value!=='string')return value;
    const key=value.trim().toLowerCase();
    const matches=out.characters.filter(c=>[c.name,c.identity?.id].some(alias=>typeof alias==='string'&&alias.trim().toLowerCase()===key));
    return matches.length===1?matches[0].name:value;
  };
  for(const scene of out.scenes){
    if(!Array.isArray(scene.characters)||!Array.isArray(scene.dialogue))continue;
    scene.characters=[...new Set(scene.characters.map(resolve))];
    for(const line of scene.dialogue){
      if(!line||typeof line.speaker!=='string')continue;
      const speaker=resolve(line.speaker).trim();
      if(!speaker||speaker.length>70||speaker.includes('\0'))continue;
      if(!out.characters.some(c=>c.name===speaker)){
        if(out.characters.length>=12)continue;
        out.characters.push({name:speaker,description:'Named dialogue speaker. Appearance has not been specified.'});
      }
      line.speaker=speaker;
      if(!scene.characters.includes(speaker)&&scene.characters.length<12)scene.characters.push(speaker);
    }
  }
  return out;
}

export function repairShot(raw,{cast=[],props=[],environment='',complete=false,subjectAliases={},sourceSeconds}={}){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return raw;
  const seconds=Math.round(fit(raw.seconds,1,600,3));
  const sourceDuration=Number.isFinite(sourceSeconds)&&sourceSeconds>0?sourceSeconds:Number.isFinite(raw.seconds)&&raw.seconds>0?raw.seconds:seconds;
  const timeScale=seconds/sourceDuration,scaleTime=value=>Number.isFinite(value)?Math.round(value*timeScale*1000)/1000:value;
  const registered=[...cast,...props,...(environment?[environment]:[])];
  const resolve=(value,category)=>{
    const allowed=category==='character'?cast:category==='object'?props:category==='environment'?[environment].filter(Boolean):[];
    return resolveIdentityAlias(value,subjectAliases[category]??{},allowed,registered)??value;
  };
  const characterIds=new Set((Array.isArray(raw.characterIds)?raw.characterIds:[]).map(id=>resolve(id,'character')).filter(id=>cast.includes(id)));
  const objectIds=new Set((Array.isArray(raw.objectIds)?raw.objectIds:[]).map(id=>resolve(id,'object')).filter(id=>props.includes(id)));
  const scaleAction=action=>{
    if(!action||typeof action!=='object'||Array.isArray(action))return action;
    const timing=action.timing&&typeof action.timing==='object'?action.timing:null;
    return {...action,...(timing?{timing:timing.type==='interval'?{...timing,start:scaleTime(timing.start),end:scaleTime(timing.end)}:{...timing,at:scaleTime(timing.at)}}:{}),
      ...(Array.isArray(action.progression)?{progression:action.progression.map(x=>({...x,at:scaleTime(x.at)}))}:{}),
      ...(Array.isArray(action.visualStates)?{visualStates:action.visualStates.map(x=>({...x,at:scaleTime(x.at)}))}:{}),
      ...(action.transition&&typeof action.transition==='object'?{transition:{...action.transition,duration:scaleTime(action.transition.duration)}}:{})};
  };
  const repairedSequences=Array.isArray(raw.sequences)?raw.sequences.map(s=>{
    const category=characterKinds.includes(s.kind)?'character':s.kind==='object'?'object':placeKinds.includes(s.kind)?'environment':s.kind;
    const subjectId=resolve(s.subjectId,category);
    const actions=Array.isArray(s.actions)?s.actions.map(a=>{
      const subjectId=resolve(a.subjectId,a.category);
      if(a.category==='character'&&cast.includes(subjectId))characterIds.add(subjectId);
      if(a.category==='object'&&props.includes(subjectId))objectIds.add(subjectId);
      return {...scaleAction(a),subjectId};
    }):s.actions;
    // A state that conditions on a registered primary identity, but whose visible list leaves that identity out, is a slip in the list:
    // the identity is what the state is built around, so it is added to the visible subjects. Other problems stay for the checks.
    const stateDirections=Array.isArray(s.stateDirections)?s.stateDirections.map(d=>{
      const primary=d?.primaryConditioningId;
      if(typeof primary!=='string'||!registered.includes(primary)||!Array.isArray(d.visibleSubjectIds)||d.visibleSubjectIds.includes(primary)||d.visibleSubjectIds.length>=32)return d;
      return {...d,visibleSubjectIds:[...d.visibleSubjectIds,primary]};
    }):s.stateDirections;
    return {...s,subjectId,...(actions===undefined?{}:{actions}),...(Object.hasOwn(s,'stateDirections')?{stateDirections}:{}),...(s.actionCycle&&typeof s.actionCycle==='object'?{actionCycle:{...s.actionCycle,duration:scaleTime(s.actionCycle.duration),phase:scaleTime(s.actionCycle.phase)}}:{})};
  }):raw.sequences;
  // A real character or prop that is referred to but not listed on the shot joins the shot.
  const join=id=>{if(cast.includes(id))characterIds.add(id);else if(props.includes(id))objectIds.add(id);else return false;return true;};
  const dialogue=rows(raw.dialogue,12).map(d=>({...d,speakerId:resolve(d.speakerId,'character')})).filter(d=>cast.includes(d.speakerId)&&clip(d.line,500).trim()).map(d=>{characterIds.add(d.speakerId);return {speakerId:d.speakerId,line:clip(d.line,500)};});
  const motions=rows(raw.motions,16).filter(m=>typeof m.capability==='string'&&typeof m.action==='string'&&join(m.subjectId)).map(m=>{
    m={...m,capability:clip(m.capability,120),action:clip(m.action,120)};
    const start=fit(scaleTime(m.start),0,seconds),end=fit(scaleTime(m.end),start,seconds,seconds);
    return {...m,start,end,entranceSeconds:fit(scaleTime(m.entranceSeconds),0,start),exitSeconds:fit(scaleTime(m.exitSeconds),0,seconds-end),intensity:fit(m.intensity,0,100,35),speed:fit(m.speed,.1,8,1),loop:!!m.loop};
  });
  const intentIds=new Set();
  const repairedMotionIntents=Array.isArray(raw.motionIntents)?raw.motionIntents.map((intent,i)=>{
    if(!intent||typeof intent!=='object'||Array.isArray(intent))return intent;
    const resolveIntentSubject=value=>{
      const key=typeof value==='string'?value.trim().toLowerCase():'';
      const matches=[...new Set(Object.values(subjectAliases).map(group=>group?.[key]).filter(Boolean))];
      return matches.length===1?matches[0]:value;
    };
    const subjectId=resolveIntentSubject(intent.subjectId);
    if(typeof subjectId==='string')join(subjectId);
    let start=fit(scaleTime(intent.start),0,seconds),end=fit(scaleTime(intent.end),start,seconds,seconds);
    if(end<=start){start=0;end=seconds;}
    const rawId=typeof intent.id==='string'?intent.id.trim():'';
    let id=/^[\w-]{1,80}$/.test(rawId)?rawId:`motion-${String(raw.id??'shot').replace(/[^\w-]/g,'').slice(0,48)||'shot'}-${i+1}`;
    const base=id;
    for(let suffix=2;intentIds.has(id);suffix++)id=`${base.slice(0,72)}-${suffix}`;
    intentIds.add(id);
    const clipped=(value,max)=>clip(value,max).trim();
    const type=clipped(intent.type,120)||'movement';
    return {...intent,id,subjectId,type,visible:clipped(intent.visible,500)||type,evidence:clipped(intent.evidence,700)||'Shot direction',start,end,
      importance:intent.importance==='optional'?'optional':'required',
      actionIds:Array.isArray(intent.actionIds)?intent.actionIds.filter(x=>typeof x==='string'&&/^[\w-]{1,80}$/.test(x)).slice(0,32):[],
      sequenceIds:Array.isArray(intent.sequenceIds)?intent.sequenceIds.filter(x=>typeof x==='string'&&/^[\w-]{1,80}$/.test(x)).slice(0,32):[]};
  }):raw.motionIntents;
  const sequences=!Array.isArray(repairedSequences)?repairedSequences:rows(repairedSequences,32).map((s,i)=>{
    let kind=sequenceKinds.includes(s.kind)?s.kind:'environment',subjectId=typeof s.subjectId==='string'?s.subjectId:'';
    const members=characterKinds.includes(kind)?cast:kind==='object'?props:null;
    if(members){
      if(members.includes(subjectId))join(subjectId);
      else{
        const listed=[...(kind==='object'?objectIds:characterIds)];
        if(listed.length===1)subjectId=listed[0];
        else if(kind==='dialogue'){kind='narration';subjectId='';}
        // No way to know who or what was meant: keep the artwork as a layer of the place instead.
        else{kind='foreground';subjectId=environment;}
      }
    }else if(placeKinds.includes(kind))subjectId=subjectId&&environment?environment:'';
    else subjectId='';
    let method=sequenceMethods.includes(s.method)?s.method:'static';
    if(method!=='unsupported'){
      if(audioKinds.includes(kind))method='audio';
      else if(method==='audio')method='static';
    }
    const poses=(Array.isArray(s.poses)?s.poses:[]).map(p=>{
      const value=clip(p,200).trim(),timed=/^\s*(\d+(?:\.\d+)?)\s*s?\s*([-:—]\s*.+)$/.exec(value);
      return timed?`${scaleTime(Number(timed[1]))}s ${timed[2]}`:value;
    }).filter(Boolean).slice(0,24);
    const name=clip(s.name,100).trim()||kind;
    let start=fit(scaleTime(s.start),0,seconds),end=fit(scaleTime(s.end),start,seconds,seconds);
    if(end<=start){start=0;end=seconds;}
    // AI often treats the last pose as an end marker. A pose needs a visible
    // hold, so adjust only an otherwise valid ordered endpoint collection.
    if(s.fullFrame!==true&&method==='frames'&&poses.length>=2){
      const entries=poses.map(p=>/^\s*(\d+(?:\.\d+)?)\s*s?\s*([-:—]\s*.+)$/.exec(p));
      if(entries.every(Boolean)){
        const times=entries.map(p=>Number(p[1]));
        if(times[0]===start&&times.at(-1)===end&&times.every((t,i)=>t>=start&&t<=end&&(!i||t>times[i-1]))){
          const gap=end-times.at(-2),hold=Math.min(.5,gap/2);
          const at=Math.round((end-hold)*1000)/1000;
          if(hold>=.067&&at>times.at(-2)&&at<end)poses[poses.length-1]=`${at}s ${entries.at(-1)[2]}`;
        }
      }
    }
    const loop=!!s.loop,actions=Array.isArray(s.actions)?s.actions:[];
    let actionCycle=s.actionCycle;
    if(loop&&actions.length){
      const sequenceDuration=Math.max(.001,Math.min(600,(end-start)*fit(s.speed,.1,8,1)));
      const authoredTimes=actions.flatMap(action=>[
        action?.timing?.type==='interval'?action.timing.end:action?.timing?.type==='event'?action.timing.at:null,
        ...(Array.isArray(action?.progression)?action.progression.map(p=>p?.at):[]),
        ...(Array.isArray(action?.visualStates)?action.visualStates.map(p=>p?.at):[]),
      ]).filter(Number.isFinite);
      const latestAuthored=Math.max(0,...authoredTimes);
      const fallbackDuration=Math.max(.001,Math.min(sequenceDuration,latestAuthored>0?latestAuthored:sequenceDuration));
      const cycle=actionCycle&&typeof actionCycle==='object'&&!Array.isArray(actionCycle)?actionCycle:{};
      const duration=fit(cycle.duration,.001,600,fallbackDuration);
      actionCycle={duration,phase:fit(cycle.phase,0,Math.max(0,duration-.001),0),
        finalBehavior:['truncate','exit','continue'].includes(cycle.finalBehavior)?cycle.finalBehavior:'truncate'};
    }else if(actionCycle===null)actionCycle=undefined;
    return {id:/^[\w-]{1,80}$/.test(s.id)?s.id:`seq-${raw.id??'shot'}-${i+1}`.replace(/[^\w-]/g,'').slice(0,80),name,kind,fullFrame:s.fullFrame===true,subjectId,
      track:clip(s.track,60).trim()||kind,start,end,speed:fit(s.speed,.1,8,1),loop,hold:!!s.hold,method,
      perspective:clip(s.perspective,160),description:clip(s.description,500).trim()||name,action:clip(s.action,160),positive:clip(s.positive,650),
      negative:clip(s.negative,400),alpha:!!s.alpha,poses,frameHint:fullFrameHintRepair({...s,kind,method,poses})??Math.round(fit(s.frameHint,0,24)),continuity:clip(s.continuity,400),reuseKey:clip(s.reuseKey,80),
      ...(Object.hasOwn(s,'visualStateIds')?{visualStateIds:s.visualStateIds}:{}),...(Object.hasOwn(s,'stateDirections')?{stateDirections:s.stateDirections}:{}),...(Object.hasOwn(s,'actions')?{actions:s.actions}:{}),...(Object.hasOwn(s,'actionSchemaVersion')?{actionSchemaVersion:s.actionSchemaVersion}:{}),
      ...(actionCycle!==undefined?{actionCycle}:{})};
  });
  if(complete&&Array.isArray(sequences)){
    const background=sequences.find(s=>s.kind==='background'&&['static','frames'].includes(s.method));
    if(background){
      background.fullFrame=true;background.alpha=false;
      if(background.name==='Background')background.name='Complete shot';
    }else if(!sequences.length){
      const bg=safeBackground({id:String(raw.id??'shot'),seconds,fields:Array.isArray(raw.fields)?Object.fromEntries(raw.fields.filter(f=>f&&f.key==='Background').map(f=>[f.key,f.value])):raw.fields,sequences},environment,new Set(),{fullFrame:true});
      if(bg)sequences.unshift(bg);
    }
  }
  // Normalize the same unambiguous endpoint error before an AI draft is saved.
  for(const sequence of Array.isArray(sequences)?sequences:[]){const fix=proposeFinalPoseTiming(sequence);if(fix)sequence.poses=fix.poses;}
  return {...raw,seconds,characterIds:[...characterIds],objectIds:[...objectIds],dialogue,motions,sequences,
    ...(repairedMotionIntents===undefined?{}:{motionIntents:repairedMotionIntents}),
    camera:cameraMoves.includes(raw.camera)?raw.camera:'Static',
    assets:rows(raw.assets,24).filter(a=>clip(a.name,100).trim()).map(a=>({kind:assetKinds.includes(a.kind)?a.kind:'other',name:clip(a.name,100)}))};
}

/** A small drift in lengths is corrected on the last items, never below one second each. A plan that is far off is left to be refused. */
export function repairLengths(shots,total){
  if(!Array.isArray(shots)||!shots.length||shots.length>total)return shots;
  const out=shots.map(s=>({...s,seconds:Math.round(fit(s?.seconds,1,600,1))}));
  let spare=total-out.reduce((n,s)=>n+s.seconds,0);
  if(Math.abs(spare)>Math.max(3,Math.round(total*.2)))return shots;
  for(let i=out.length-1;i>=0&&spare;i--){const next=Math.max(1,out[i].seconds+spare);spare-=next-out[i].seconds;out[i].seconds=next;}
  return out;
}

/** Reconcile AI-authored scene/shot durations to the requested total while preserving their relative pacing. */
export function repairPlanLengths(rows,total){
  if(!Array.isArray(rows)||!rows.length||!Number.isSafeInteger(total)||total<rows.length)return rows;
  const durations=rows.map(row=>Number.isSafeInteger(row?.seconds)&&row.seconds>0&&row.seconds<=600?row.seconds:null);
  const missing=durations.reduce((indices,value,index)=>value===null?(indices.push(index),indices):indices,[]);
  // A zero or absent duration is usually an omitted scene/shot, not evidence that
  // its neighbors should absorb the time. Allocate the unclaimed remainder to
  // those entries first, preserving the durations the model did provide.
  if(missing.length){
    const specified=durations.reduce((sum,value)=>sum+(value??0),0),remainder=total-specified;
    if(remainder>=missing.length){
      const each=Math.floor(remainder/missing.length),extra=remainder%missing.length;
      let offset=0;
      return rows.map((row,index)=>({...row,seconds:durations[index]??(each+(offset++<extra?1:0))}));
    }
  }
  const nearby=missing.length?rows:repairLengths(rows,total);
  if(!missing.length&&nearby.reduce((sum,row)=>sum+row.seconds,0)===total)return nearby;
  const out=rows.map(row=>({...row,seconds:Math.round(fit(row?.seconds,1,600,1))}));
  const extra=total-out.length,weights=out.map(row=>Math.max(1,row.seconds)),weightTotal=weights.reduce((sum,n)=>sum+n,0);
  const shares=weights.map(weight=>extra*weight/weightTotal),allocated=shares.map(Math.floor);
  let left=extra-allocated.reduce((sum,n)=>sum+n,0);
  const order=shares.map((share,index)=>({index,fraction:share-allocated[index]})).sort((a,b)=>b.fraction-a.fraction||a.index-b.index);
  for(let i=0;i<left;i++)allocated[order[i].index]++;
  return out.map((row,index)=>({...row,seconds:1+allocated[index]}));
}

/** Two shots or sequences with the same ID get distinct ones. */
export function uniqueIds(scenes){
  const used={shot:new Set(),sequence:new Set()};
  const own=(set,id)=>{let next=id,n=1;while(set.has(next))next=`${id.slice(0,74)}-${++n}`;set.add(next);return next;};
  for(const scene of scenes)for(const shot of scene.production.shots){
    shot.id=own(used.shot,shot.id);
    const sequenceIds=new Map(),localIds=new Set();
    for(const q of shot.sequences??[]){
      if(localIds.has(q.id)&&(shot.motionIntents??[]).some(intent=>intent.sequenceIds?.includes(q.id)))
        throw new CreativeError(400,'Duplicate sequence ID '+q.id+' has ambiguous motion-intent references. Choose the intended sequence before saving.','validation');
      localIds.add(q.id);
    }
    for(const q of shot.sequences??[]){
      const before=q.id;q.id=own(used.sequence,q.id);
      if(!sequenceIds.has(before))sequenceIds.set(before,q.id);
    }
    for(const intent of shot.motionIntents??[])if(Array.isArray(intent.sequenceIds))
      intent.sequenceIds=[...new Set(intent.sequenceIds.map(id=>sequenceIds.get(id)??id))];
  }
}
