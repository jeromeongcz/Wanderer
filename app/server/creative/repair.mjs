import {safeBackground} from '../../shared/scene-plan-repair.ts';
import { assetKinds, cameraMoves } from '../../shared/creative-v2.ts';
import { sequenceKinds, sequenceMethods } from '../../shared/sequences.ts';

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

export function repairShot(raw,{cast=[],props=[],environment='',complete=false,subjectAliases={}}={}){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return raw;
  const seconds=Math.round(fit(raw.seconds,1,600,3));
  const characterIds=new Set((Array.isArray(raw.characterIds)?raw.characterIds:[]).filter(id=>cast.includes(id)));
  const objectIds=new Set((Array.isArray(raw.objectIds)?raw.objectIds:[]).filter(id=>props.includes(id)));
  const resolve=(value,category)=>subjectAliases[category]?.[String(value).trim().toLowerCase()]??value;
  const repairedSequences=Array.isArray(raw.sequences)?raw.sequences.map(s=>{
    const category=characterKinds.includes(s.kind)?'character':s.kind==='object'?'object':placeKinds.includes(s.kind)?'environment':s.kind;
    const subjectId=resolve(s.subjectId,category);
    const actions=Array.isArray(s.actions)?s.actions.map(a=>{
      const subjectId=resolve(a.subjectId,a.category);
      if(a.category==='character'&&cast.includes(subjectId))characterIds.add(subjectId);
      if(a.category==='object'&&props.includes(subjectId))objectIds.add(subjectId);
      return {...a,subjectId};
    }):s.actions;
    return {...s,subjectId,...(actions===undefined?{}:{actions})};
  }):raw.sequences;
  // A real character or prop that is referred to but not listed on the shot joins the shot.
  const join=id=>{if(cast.includes(id))characterIds.add(id);else if(props.includes(id))objectIds.add(id);else return false;return true;};
  const dialogue=rows(raw.dialogue,12).filter(d=>cast.includes(d.speakerId)&&clip(d.line,500).trim()).map(d=>{characterIds.add(d.speakerId);return {speakerId:d.speakerId,line:clip(d.line,500)};});
  const motions=rows(raw.motions,16).filter(m=>typeof m.capability==='string'&&typeof m.action==='string'&&join(m.subjectId)).map(m=>{
    m={...m,capability:clip(m.capability,120),action:clip(m.action,120)};
    const start=fit(m.start,0,seconds),end=fit(m.end,start,seconds,seconds);
    return {...m,start,end,entranceSeconds:fit(m.entranceSeconds,0,start),exitSeconds:fit(m.exitSeconds,0,seconds-end),intensity:fit(m.intensity,0,100,35),speed:fit(m.speed,.1,8,1),loop:!!m.loop};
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
    let start=fit(intent.start,0,seconds),end=fit(intent.end,start,seconds,seconds);
    if(end<=start){start=0;end=seconds;}
    const rawId=typeof intent.id==='string'?intent.id.trim():'';
    let id=/^[\w-]{1,80}$/.test(rawId)?rawId:`motion-${String(raw.id??'shot').replace(/[^\w-]/g,'').slice(0,48)||'shot'}-${i+1}`;
    const base=id;
    for(let suffix=2;intentIds.has(id);suffix++)id=`${base.slice(0,72)}-${suffix}`;
    intentIds.add(id);
    const clipped=(value,max)=>clip(value,max).trim();
    const type=clipped(intent.type,120)||'movement';
    return {...intent,id,subjectId,type,visible:clipped(intent.visible,500)||type,evidence:clipped(intent.evidence,700)||'Shot direction',start,end,
      actionIds:Array.isArray(intent.actionIds)?intent.actionIds.filter(x=>typeof x==='string'&&/^[\w-]{1,80}$/.test(x)).slice(0,32):[]};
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
    const poses=(Array.isArray(s.poses)?s.poses:[]).map(p=>clip(p,200).trim()).filter(Boolean).slice(0,24);
    const name=clip(s.name,100).trim()||kind;
    let start=fit(s.start,0,seconds),end=fit(s.end,start,seconds,seconds);
    if(end<=start){start=0;end=seconds;}
    const loop=!!s.loop,actions=Array.isArray(s.actions)?s.actions:[];
    let actionCycle=s.actionCycle;
    if(loop&&actions.length){
      const fallbackDuration=Math.max(.001,Math.min(1,end-start)),cycle=actionCycle&&typeof actionCycle==='object'&&!Array.isArray(actionCycle)?actionCycle:{};
      const duration=fit(cycle.duration,.001,600,fallbackDuration);
      actionCycle={duration,phase:fit(cycle.phase,0,Math.max(0,duration-.001),0),
        finalBehavior:['truncate','exit','continue'].includes(cycle.finalBehavior)?cycle.finalBehavior:'truncate'};
    }else if(actionCycle===null)actionCycle=undefined;
    return {id:/^[\w-]{1,80}$/.test(s.id)?s.id:`seq-${raw.id??'shot'}-${i+1}`.replace(/[^\w-]/g,'').slice(0,80),name,kind,fullFrame:s.fullFrame===true,subjectId,
      track:clip(s.track,60).trim()||kind,start,end,speed:fit(s.speed,.1,8,1),loop,hold:!!s.hold,method,
      perspective:clip(s.perspective,160),description:clip(s.description,500).trim()||name,action:clip(s.action,160),positive:clip(s.positive,650),
      negative:clip(s.negative,400),alpha:!!s.alpha,poses,frameHint:Math.round(fit(s.frameHint,0,24)),continuity:clip(s.continuity,400),reuseKey:clip(s.reuseKey,80),
      ...(Object.hasOwn(s,'actions')?{actions:s.actions}:{}),...(Object.hasOwn(s,'actionSchemaVersion')?{actionSchemaVersion:s.actionSchemaVersion}:{}),
      ...(actionCycle!==undefined?{actionCycle}:{})};
  });
  if(complete&&Array.isArray(sequences)){
    const bg=safeBackground({id:String(raw.id??'shot'),seconds,fields:Array.isArray(raw.fields)?Object.fromEntries(raw.fields.filter(f=>f&&f.key==='Background').map(f=>[f.key,f.value])):raw.fields,sequences},environment);
    if(bg)sequences.unshift(bg);
  }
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

/** Two shots or sequences with the same ID get distinct ones. */
export function uniqueIds(scenes){
  const used={shot:new Set(),sequence:new Set()};
  const own=(set,id)=>{let next=id,n=1;while(set.has(next))next=`${id.slice(0,74)}-${++n}`;set.add(next);return next;};
  for(const scene of scenes)for(const shot of scene.production.shots){
    shot.id=own(used.shot,shot.id);
    for(const q of shot.sequences??[])q.id=own(used.sequence,q.id);
  }
}
