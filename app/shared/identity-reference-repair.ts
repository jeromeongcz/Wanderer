import type {Draft,Shot} from './creative.ts';
import type {ShotSpec} from './creative-v2.ts';

type Member={name:string;id?:string;identity?:{id:string}};
const memberId=(m:Member)=>m.identity?.id??m.id;
const key=(value:string)=>value.trim().toLowerCase();

/** Provider output may also use a registered ID's conventional prefix-free alias.
 * Saved drafts use only exact names or IDs (case/whitespace differences allowed). */
export function identityAliases(members:Member[],provider=false):Record<string,string>{
  const candidates=new Map<string,Set<string>>(),counts=new Map<string,number>();
  for(const member of members){
    const id=memberId(member);
    if(typeof id!=='string'||!id)continue;
    counts.set(id,(counts.get(id)??0)+1);
    const values=[id,member.name,...(provider?[id.replace(/^(?:char(?:acter)?|prop|obj(?:ect)?|env(?:ironment)?)[_-]/i,'')]:[])];
    for(const alias of values){
      if(typeof alias!=='string'||!key(alias))continue;
      const ids=candidates.get(key(alias))??new Set<string>();
      ids.add(id);candidates.set(key(alias),ids);
    }
  }
  return Object.fromEntries([...candidates].flatMap(([alias,ids])=>{
    const id=[...ids][0];
    return ids.size===1&&id&&counts.get(id)===1?[[alias,id]]:[];
  }));
}
export function resolveIdentityAlias(value:string,aliases:Record<string,string>,allowed:readonly string[],allIds:readonly string[]=allowed):string|null{
  if(typeof value!=='string'||!value.trim())return null;
  if(allowed.includes(value))return value;
  // A real ID outside the role's scope is not a misspelling of a different identity.
  if(allIds.includes(value))return null;
  const k=key(value),id=Object.hasOwn(aliases,k)?aliases[k]:undefined;
  return id&&allowed.includes(id)?id:null;
}

export type ReferenceEdit={index:number;field:string;before:string;after:string};
export type ReferenceFinding={field:string;value:string};
const characterKinds=new Set(['character','expression','face','mouth','dialogue']);
const placeKinds=new Set(['background','midground','foreground','environment']);
const shown=(v:unknown)=>JSON.stringify(v)??String(v);

/** Reconcile references, never identities. No new roster member, guessed name, category
 * conversion, fuzzy matching or change to a registered identity ID is permitted. */
export function inspectShotIdentityReferences(draft:Draft,scene:Shot,source:ShotSpec){
  const shot=structuredClone(source),edits:ReferenceEdit[]=[],unresolved:ReferenceFinding[]=[];
  const members:Member[]=[...draft.characters,...draft.environments,...(draft.props??[])];
  const allIds=members.map(memberId).filter((id):id is string=>typeof id==='string'&&!!id);
  const aliases=identityAliases(members);
  const rosterUnique=new Set(allIds).size===allIds.length;
  const cast=draft.characters.filter(c=>(scene.characters??[]).includes(c.name)).map(memberId).filter((id):id is string=>!!id);
  const props=(draft.props??[]).map(p=>p.id);
  const places=draft.environments.filter(e=>e.name===scene.environment).map(memberId).filter((id):id is string=>!!id);
  const unique=(values:string[])=>[...new Set(values)];
  const resolve=(field:string,value:string,allowed:string[],optional=false):string=>{
    if(optional&&value==='')return value;
    if(typeof value!=='string'||allowed.includes(value))return value;
    const id=rosterUnique?resolveIdentityAlias(value,aliases,allowed,allIds):null;
    if(!id){unresolved.push({field,value:shown(value)});return value;}
    edits.push({index:edits.length,field,before:shown(value),after:shown(id)});
    return id;
  };
  // Do not introduce new cast or props into a shot implicitly. A membership
  // alias already written in its own array is explicit evidence of membership.
  const memberList=(field:string,values:string[],allowed:string[])=>{
    if(!Array.isArray(values))return values;
    const start=edits.length,next=values.map((v,i)=>resolve(field+' '+(i+1),v,allowed));
    // Preserve list positions and duplicate entries. The validator's normal
    // set semantics can deduplicate them on later ordinary approval.
    return edits.length>start?next:values;
  };
  shot.characterIds=memberList('Shot character',shot.characterIds,cast);
  shot.objectIds=memberList('Shot object',shot.objectIds,props);
  const chars=unique((shot.characterIds??[]).filter(id=>cast.includes(id)));
  const objects=unique((shot.objectIds??[]).filter(id=>props.includes(id)));
  for(const [i,line] of (shot.dialogue??[]).entries())line.speakerId=resolve('Dialogue '+(i+1)+' speaker',line.speakerId,chars);
  for(const [i,motion] of (shot.motions??[]).entries())motion.subjectId=resolve('Motion '+(i+1)+' subject',motion.subjectId,[...chars,...objects]);
  for(const [i,seq] of (shot.sequences??[]).entries()){
    const field='Sequence '+(i+1)+' ('+seq.name+')';
    if(characterKinds.has(seq.kind))seq.subjectId=resolve(field+' subject',seq.subjectId,chars);
    else if(seq.kind==='object')seq.subjectId=resolve(field+' subject',seq.subjectId,objects);
    else if(placeKinds.has(seq.kind))seq.subjectId=resolve(field+' subject',seq.subjectId,places,true);
    if(seq.actionSchemaVersion===1&&Array.isArray(seq.actions))for(const [j,a] of seq.actions.entries()){
      const label=field+' action '+(j+1)+' ('+a.name+') subject';
      if(a.category==='character')a.subjectId=resolve(label,a.subjectId,chars);
      else if(a.category==='object')a.subjectId=resolve(label,a.subjectId,objects);
      else if(a.category==='environment')a.subjectId=resolve(label,a.subjectId,places,true);
    }
  }
  for(const [i,intent] of (shot.motionIntents??[]).entries())intent.subjectId=resolve('Motion intent '+(i+1)+' subject',intent.subjectId,[...chars,...objects,...places]);
  // If another reference in the same shot is still unresolved, this group
  // remains manual rather than promising a fix that may expose a new error.
  return {shot,edits,unresolved};
}
