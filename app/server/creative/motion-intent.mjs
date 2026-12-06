import { effectKind } from '../../shared/sequence-readiness.ts';
import { sequenceMethodCapability } from '../../shared/production-capabilities.ts';
import { actionOccurrences } from './actions.mjs';
import { CreativeError } from './providers.mjs';
import { visualStateDescription } from '../../shared/sequences.ts';

const bad=label=>{throw new CreativeError(400,'Invalid motion intent '+label+'.','validation');};
const anatomical=new Set(['walk','run','stair-descent','climb','turn','reach','speak','blink','lift','interact','react']);
const key=value=>typeof value==='string'&&/^[\w-]{1,80}$/.test(value);
const text=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max&&!value.includes('\0');

export function validateMotionIntents(input,{sequences=[],seconds,subjects,actionRefs,aliases,ai}){
  if(input===undefined)return undefined; // Legacy drafts are not rewritten.
  if(!Array.isArray(input)||input.length>32)bad('collection');
  const actions=new Map(),seen=new Set();
  if(!input.length)return [];
  for(const s of sequences??[]){
    if(!Array.isArray(s.actions))continue;
    const occurrences=new Map();
    let generated=0;
    for(const o of actionOccurrences(s)){
      if(++generated>10000)bad('coverage complexity');
      if(o.type!=='interval')continue;
      const list=occurrences.get(o.actionId)??[];
      list.push(o);occurrences.set(o.actionId,list);
    }
    for(const a of s.actions)actions.set(a.id,{s,a,occurrences:occurrences.get(a.id)??[]});
  }
  return input.map(raw=>{
    if(!raw||!key(raw.id)||seen.has(raw.id))bad('identifier');
    seen.add(raw.id);
    const normalized=String(raw.subjectId).trim().toLowerCase();
    const candidates=ai?[...new Set(Object.values(aliases??{}).map(group=>group[normalized]).filter(x=>subjects.includes(x)))]:[];
    const subjectId=subjects.includes(raw.subjectId)?raw.subjectId:candidates.length===1?candidates[0]:null;
    const type=typeof raw.type==='string'?raw.type.trim():'';
    if(!subjectId)bad('subject');
    if(!text(type,120))bad('type');
    if(!['required','optional'].includes(raw.importance))bad('importance');
    if(!text(raw.visible,500))bad('visible description');
    if(!text(raw.evidence,700))bad('evidence');
    if(!Number.isFinite(raw.start)||!Number.isFinite(raw.end)||raw.start<0||raw.end>seconds||raw.end<=raw.start)bad('timing');
    if(!Array.isArray(raw.actionIds)||raw.actionIds.length>32||raw.actionIds.some(x=>!key(x)))bad('action references');
    const rawSequenceIds=raw.sequenceIds??[];
    if(!Array.isArray(rawSequenceIds)||rawSequenceIds.length>32||rawSequenceIds.some(x=>!key(x)))bad('sequence references');
    const actionIds=[...new Set(raw.actionIds.map(x=>ai?(actionRefs.get(x)??x):x))];
    let sequenceIds=[...new Set(rawSequenceIds.filter(id=>sequences.some(s=>s.id===id)))];
    const depictsChange=sequence=>{
      const states=[...new Set((sequence.poses??[]).map(value=>visualStateDescription(String(value)).toLowerCase()).filter(Boolean))];
      if(!sequence.fullFrame||sequence.method!=='frames'||states.length<2||sequence.start>raw.start||sequence.end<raw.end)return false;
      const parsed=(sequence.poses??[]).map(value=>/^\s*(\d+(?:\.\d+)?)\s*s?\s*[-:—]/.exec(String(value)));
      const hasTimed=parsed.some(Boolean);
      if(hasTimed&&!parsed.every(Boolean))return false;
      const starts=hasTimed?parsed.map(m=>Number(m[1])):(sequence.poses??[]).map((_,i)=>sequence.start+(sequence.end-sequence.start)*i/(sequence.poses?.length??1));
      return starts.slice(1).some(at=>at>=raw.start-1e-9&&at<raw.end-1e-9);
    };
    if(!sequenceIds.length){
      const candidates=sequences.filter(depictsChange);
      if(candidates.length===1)sequenceIds=[candidates[0].id];
    }
    const spans=[];
    for(const id of actionIds){
      const entry=actions.get(id);
      if(!entry)continue;
      const {a,s,occurrences}=entry;
      if(a.subjectId!==subjectId||a.motionType!==type||
        sequenceMethodCapability(a.productionMethod)!=='supported'||sequenceMethodCapability(s.method)!=='supported')continue;
      const needsFrames=anatomical.has(type)&&['character','object'].includes(a.category);
      if(needsFrames&&(a.productionMethod!=='frames'||s.method!=='frames'))continue;
      if(a.productionMethod==='frames'&&new Set((a.visualStates??[]).map(state=>state.description.trim().toLowerCase()).filter(Boolean)).size<2)continue;
      const nativeFrames=a.productionMethod==='frames'&&s.method==='frames'&&s.kind===a.category&&['character','object'].includes(a.category);
      const nativeEffect=a.productionMethod==='procedural'&&s.method==='procedural'&&['environment','lighting'].includes(s.kind)&&a.category==='environment'&&effectKind(s);
      if(!(nativeFrames||nativeEffect))continue;
      spans.push(...occurrences.map(o=>[o.startMs,o.endMs]));
    }
    const linkedFrames=sequenceIds.map(id=>sequences.find(s=>s.id===id)).filter(Boolean);
    for(const sequence of linkedFrames)if(depictsChange(sequence))spans.push([Math.round(raw.start*1000),Math.round(raw.end*1000)]);
    let cursor=Math.round(raw.start*1000);
    const end=Math.round(raw.end*1000);
    for(const [from,to] of spans.sort((a,b)=>a[0]-b[0])){
      if(from>cursor)break;
      cursor=Math.max(cursor,to);
      if(cursor>=end)break;
    }
    const coverage=end>Math.round(raw.start*1000)&&spans.length&&cursor>=end?'covered':'unresolved';
    return {id:raw.id,subjectId,type,visible:raw.visible.trim(),start:raw.start,end:raw.end,evidence:raw.evidence.trim(),
      importance:raw.importance,actionIds,sequenceIds,coverage,reason:coverage==='covered'?'':'Link a matching action or full-frame animated sequence with visible state changes over the required time range.'};
  });
}
