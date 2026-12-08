import {creativeTextProblem} from '../../shared/creative-text.ts';
import { evaluateMotionAtExportRates } from '../../shared/motion-coverage.ts';
import { CreativeError } from './providers.mjs';

const bad=label=>{throw new CreativeError(400,'Invalid motion intent '+label+'.','validation');};
const key=value=>typeof value==='string'&&/^[\w-]{1,80}$/.test(value);
const checkText=(value,label)=>{const problem=creativeTextProblem(value,label);if(problem)throw new CreativeError(400,problem,'validation');};

export function validateMotionIntents(input,{sequences=[],seconds,subjects,actionRefs,aliases,ai}){
  if(input===undefined)return undefined; // Legacy drafts are not rewritten.
  if(!Array.isArray(input)||input.length>32)bad('collection');
  const seen=new Set();
  return input.map(raw=>{
    if(!raw||!key(raw.id)||seen.has(raw.id))bad('identifier');
    seen.add(raw.id);
    const normalized=String(raw.subjectId).trim().toLowerCase();
    const candidates=ai?[...new Set(Object.values(aliases??{}).map(group=>group[normalized]).filter(x=>subjects.includes(x)))]:[];
    const subjectId=subjects.includes(raw.subjectId)?raw.subjectId:candidates.length===1?candidates[0]:null;
    const type=typeof raw.type==='string'?raw.type.trim():'';
    if(!subjectId)bad('subject');
    checkText(raw.type,'Movement type');
    if(!['required','optional'].includes(raw.importance))bad('importance');
    checkText(raw.visible,'Visible movement description');
    checkText(raw.evidence,'Movement supporting evidence');
    if(!Number.isFinite(raw.start)||!Number.isFinite(raw.end)||raw.start<0||raw.end>seconds||raw.end<=raw.start)bad('timing');
    if(!Array.isArray(raw.actionIds)||raw.actionIds.length>32||raw.actionIds.some(x=>!key(x)))bad('action references');
    const rawSequenceIds=raw.sequenceIds??[];
    if(!Array.isArray(rawSequenceIds)||rawSequenceIds.length>32||rawSequenceIds.some(x=>!key(x)))bad('sequence references');
    const actionIds=[...new Set(raw.actionIds.map(x=>ai?(actionRefs.get(x)??x):x))];
    const {sequenceIds,coverage,reason}=evaluateMotionAtExportRates({...raw,subjectId,type,actionIds,sequenceIds:rawSequenceIds},sequences,true);
    return {id:raw.id,subjectId,type,visible:raw.visible.trim(),start:raw.start,end:raw.end,evidence:raw.evidence.trim(),
      importance:raw.importance,actionIds,sequenceIds,coverage,reason};
  });
}
