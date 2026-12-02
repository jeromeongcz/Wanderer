import { useState } from 'react';
import type { Draft, Profile } from '../shared/creative.ts';
import { artFields, emptyVisual, identityFields, newIdentity, referenceUses } from '../shared/creative-v2.ts';
import type { IdentityKind, PlanHistory, Prop, VisualSpec } from '../shared/creative-v2.ts';
import type { LibraryEntry } from '../shared/model.ts';
import { Fields, ReusePicker, Selection } from './creative-story-v2.tsx';
import type { RefineTarget } from './creative-story-v2.tsx';

function VisualFields({spec,keys,library,change}:{spec:VisualSpec;keys:readonly string[];library:LibraryEntry[];change:(next:VisualSpec)=>void}){
  return <>
    <fieldset disabled={spec.locked} className="form"><legend>Design specification</legend>
      <Fields keys={keys} value={spec.fields} onChange={fields=>change({...spec,fields})}/>
      <ReusePicker label="Reference images from the approved library" library={library} value={spec.referenceIds} change={referenceIds=>change({...spec,referenceIds})}/>
    </fieldset>
  </>;
}
function VisualControls({spec,change,requestRefine}:{spec:VisualSpec;change:(patch:Partial<VisualSpec>)=>void;requestRefine?:()=>void}){
  return <div className="inline"><small>Revision {spec.revision} · {spec.approved?'Approved':'Draft'}{spec.locked?' · Locked':''}</small>
    {spec.locked?<button type="button" onClick={()=>change({locked:false})}>Unlock identity or style</button>:<>
      <button type="button" onClick={()=>change({approved:!spec.approved})}>{spec.approved?'Revoke visual approval':'Approve visual specification'}</button>
      <button type="button" disabled={!spec.approved} onClick={()=>change({locked:true})}>Lock identity or style</button>
      {requestRefine&&!spec.approved&&<button type="button" onClick={requestRefine}>Refine visual guidance with AI</button>}
    </>}
  </div>;
}
type VisualKey='characters'|'environments'|'props'|'artDirection';
function VisualHistory({history,restore,locked}:{history:PlanHistory[];restore:(v:number)=>void;locked:boolean}){
  return <details className="soft-details"><summary>Restore visual guidance from a saved version</summary>
    <small>Only this specification is restored. A version must contain the same identity ID. Unlock and save first if the specification is locked.</small>
    <label>Restore from<select value="" disabled={locked} onChange={e=>dispatchRestore(e.target.value,restore)}>
      <option disabled value="">Choose saved version</option>{history.map(v=><option value={v.version} key={v.version}>Version {v.version}{v.approved?' (approved snapshot)':''}</option>)}
    </select></label>
  </details>;
}
const dispatchRestore=(value:string,restore:(v:number)=>void)=>{if(value)restore(Number(value));};
export function VisualIdentity({draft,change,library,disabled,refine,history,restore}:{draft:Draft;change:(next:Draft)=>void;library:LibraryEntry[];disabled:boolean;refine:(x:RefineTarget)=>void;history:PlanHistory[];restore:(v:number,key:VisualKey,id?:string)=>void}){
  const [confirm,setConfirm]=useState('');
  const [instruction,setInstruction]=useState('');
  const art=draft.artDirection??emptyVisual();
  const groups=[['character','characters','Character Bible'],['environment','environments','Environment Bible'],['object','props','Object & Prop Bible']] as const;
  const update=(kind:IdentityKind,i:number,fn:(p:Profile|Prop)=>Profile|Prop)=>{
    if(kind==='object')change({...draft,props:(draft.props??[]).map((p,j)=>j===i?fn(p) as Prop:p)});
    else{
      const key=kind==='character'?'characters':'environments';
      const old=draft[key][i]!,next=fn(old) as Profile;
      const scenes=old.name===next.name?draft.scenes:draft.scenes.map(s=>kind==='character'?{...s,characters:s.characters.map(x=>x===old.name?next.name:x),
        dialogue:s.dialogue.map(l=>l.speaker===old.name?{...l,speaker:next.name}:l)}:{...s,environment:s.environment===old.name?next.name:s.environment});
      change({...draft,[key]:draft[key].map((p,j)=>j===i?next:p),scenes});
    }
  };
  return <fieldset className="form" disabled={disabled}><legend>Visual Identity</legend>
    <p className="muted">Define reusable visual references here. Artwork generation stays in Visuals &amp; Animation.</p>
    <label>Visual refinement instruction <small>(optional, used only when you request AI)</small><input maxLength={500} value={instruction} onChange={e=>setInstruction(e.target.value)}/></label>
    {groups.map(([kind,key,title])=>{
      const roster=draft[key]??[];
      return <section className="panel form" key={key}><div className="line"><h3>{title}</h3>
        <button type="button" disabled={roster.length>=(kind==='object'?24:12)} onClick={()=>{
          const name=Array.from({length:40},(_,i)=>'New '+kind+' '+(i+1)).find(n=>!roster.some(x=>x.name===n))!;
          if(kind==='object')change({...draft,props:[...(draft.props??[]),{...newIdentity(),name,description:''}]});
          else change({...draft,[key]:[...roster,{name,description:'',identity:newIdentity()}]});
        }}>Add {kind}</button></div>
        {roster.map((item,i)=>{
          const spec='id' in item?item:item.identity;
          if(!spec)return null;
          const dependencies=draft.scenes.flatMap(scene=>{
            const shots=scene.production?.shots.filter(q=>kind==='object'?q.objectIds.includes(spec.id):kind==='character'?q.characterIds.includes(spec.id):scene.environment===item.name)??[];
            const included=kind==='character'?scene.characters.includes(item.name):kind==='environment'?scene.environment===item.name:shots.length>0;
            return included?[{title:scene.title,shots:shots.map(q=>q.title)}]:[];
          });
          const editSpec=(updateSpec:Partial<VisualSpec>)=>update(kind,i,p=>'id' in p?{...p,...updateSpec}:{...p,identity:{...spec,...updateSpec}});
          return <details key={spec.id} className="soft-details"><summary>{item.name} · {spec.locked?'locked':spec.approved?'approved':'draft'}</summary>
            <fieldset className="form" disabled={spec.locked}><legend>{kind} identity</legend>
              <label>Name<input maxLength={70} value={item.name} onChange={e=>update(kind,i,p=>({...p,name:e.target.value}))}/></label>
              <label>Appearance or description<textarea rows={3} maxLength={600} value={item.description} onChange={e=>update(kind,i,p=>({...p,description:e.target.value}))}/></label>
              <VisualFields spec={spec} keys={identityFields[kind]} library={library} change={editSpec}/>
              <details className="soft-details"><summary>Future reference conditioning</summary><Selection label="Planning metadata only" options={referenceUses.map(id=>({id,name:id}))} value={spec.referenceUses} onChange={uses=>update(kind,i,p=>'id' in p?{...p,referenceUses:uses}:{...p,identity:{...spec,referenceUses:uses}})}/></details>
            </fieldset>
            <VisualControls spec={spec} change={editSpec} requestRefine={()=>refine({type:'identity',kind,id:spec.id,instruction})}/>
            {!!history.length&&<VisualHistory history={history} restore={v=>restore(v,key,spec.id)} locked={spec.locked}/> }
            <small>Stable ID: {spec.id}</small>
            {dependencies.length?<ul>{dependencies.map((d,j)=><li key={j}>{d.title}{d.shots.length?' · '+d.shots.join(', '):''}</li>)}</ul>:<p className="muted">Not linked to a scene.</p>}
            {!dependencies.length&&!spec.locked&&<button type="button" onClick={()=>setConfirm(spec.id)}>Remove {kind}</button>}
            {confirm===spec.id&&!dependencies.length&&!spec.locked&&<div className="message"><p>Remove this visual specification? Saved media is kept.</p>
              <button type="button" onClick={()=>{change({...draft,[key]:roster.filter(x=>x!==item)});setConfirm('');}}>Confirm removal</button>
              <button type="button" onClick={()=>setConfirm('')}>Keep specification</button></div>}
          </details>;
        })}
      </section>;
    })}
    <section className="panel form"><h3>Project Art Direction</h3>
      <p className="muted">Scenes and shots inherit this style unless they explicitly override a property.</p>
      <VisualFields spec={art} keys={artFields} library={library} change={artDirection=>change({...draft,artDirection})}/>
      <VisualControls spec={art} change={patch=>change({...draft,artDirection:{...art,...patch}})} requestRefine={()=>refine({type:'identity',kind:'style',id:'project-style',instruction})}/>
      {!!history.length&&<VisualHistory history={history} restore={v=>restore(v,'artDirection')} locked={art.locked}/> }
      <label>Continuity rules<textarea rows={4} maxLength={1800} value={draft.continuity??''} onChange={e=>change({...draft,continuity:e.target.value})}/></label>
    </section>
  </fieldset>;
}
