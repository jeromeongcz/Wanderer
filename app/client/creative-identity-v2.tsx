import { useState } from 'react';
import { Check, ChevronDown, Lock, Mountain, Package, Palette, Plus, Sparkles, SwatchBook, Trash2, Unlock, Users } from 'lucide-react';
import type { Draft, Profile } from '../shared/creative.ts';
import { artFields, emptyVisual, identityFields, newIdentity, referenceUses } from '../shared/creative-v2.ts';
import { missingAppearance } from '../shared/artwork-planning.ts';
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
const stateOf=(spec:VisualSpec)=>spec.locked?'locked':spec.approved?'approved':'draft';
function StatePill({spec}:{spec:VisualSpec}){
  const s=stateOf(spec);
  return <span className={'vi-pill '+s}>{s==='locked'?<Lock size={11}/>:s==='approved'?<Check size={11}/>:null}{s}</span>;
}
const groupIcons={character:Users,environment:Mountain,object:Package} as const;
function VisualControls({spec,change,requestRefine}:{spec:VisualSpec;change:(patch:Partial<VisualSpec>)=>void;requestRefine?:()=>void}){
  return <div className="vi-controls"><StatePill spec={spec}/><small className="muted">Revision {spec.revision}</small><span className="vi-spacer"/>
    {spec.locked?<button type="button" onClick={()=>change({locked:false})}><Unlock size={15}/> Unlock identity or style</button>:<>
      {requestRefine&&!spec.approved&&<button type="button" className="ai-button" onClick={requestRefine}><Sparkles size={15}/> Refine visual guidance with AI</button>}
      <button type="button" disabled={!spec.approved} title={spec.approved?undefined:'Approve it first'} onClick={()=>change({locked:true})}><Lock size={15}/> Lock identity or style</button>
      <button type="button" className={spec.approved?'':'primary'} onClick={()=>change({approved:!spec.approved})}><Check size={15}/> {spec.approved?'Revoke visual approval':'Approve visual specification'}</button>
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
  const specs=[...draft.characters.flatMap(c=>c.identity?[c.identity]:[]),...draft.environments.flatMap(c=>c.identity?[c.identity]:[]),...(draft.props??[])];
  return <fieldset className="form vi" disabled={disabled} aria-label="Visual Identity">
    <div className="shots-head"><span className="shots-head-icon" aria-hidden="true"><SwatchBook size={18}/></span><div><h3>Visual Identity</h3><small>Define reusable visual references here. Artwork generation stays in Visuals &amp; Animation.</small></div>
      <span className="vi-spacer"/><span className="chip">{specs.filter(s=>s.approved).length} of {specs.length} approved</span></div>
    <label className="vi-ai"><span><Sparkles size={15}/> Visual refinement instruction <small>(optional, used only when you request AI)</small></span><input maxLength={500} value={instruction} placeholder="For example: warmer colours, older face, heavier cloak" onChange={e=>setInstruction(e.target.value)}/></label>
    {groups.map(([kind,key,title])=>{
      const roster=draft[key]??[];
      const Icon=groupIcons[kind];
      return <section className="vi-group" key={key}><div className="vi-group-head"><span className="asset-group-icon"><Icon size={15}/></span><h3>{title}</h3><span className="chip">{roster.length}</span><span className="vi-spacer"/>
        <button type="button" disabled={roster.length>=(kind==='object'?24:12)} onClick={()=>{
          const name=Array.from({length:40},(_,i)=>'New '+kind+' '+(i+1)).find(n=>!roster.some(x=>x.name===n))!;
          if(kind==='object')change({...draft,props:[...(draft.props??[]),{...newIdentity(),name,description:''}]});
          else change({...draft,[key]:[...roster,{name,description:'',identity:newIdentity()}]});
        }}><Plus size={15}/> Add {kind}</button></div>
        {!roster.length&&<p className="vi-empty"><Icon size={20}/> No {kind==='object'?'objects or props':kind+'s'} yet.</p>}
        <div className="vi-grid">
        {roster.map((item,i)=>{
          const spec='id' in item?item:item.identity;
          if(!spec)return null;
          const dependencies=draft.scenes.flatMap(scene=>{
            const shots=scene.production?.shots.filter(q=>kind==='object'?q.objectIds.includes(spec.id):kind==='character'?q.characterIds.includes(spec.id):scene.environment===item.name)??[];
            const included=kind==='character'?scene.characters.includes(item.name):kind==='environment'?scene.environment===item.name:shots.length>0;
            return included?[{title:scene.title,shots:shots.map(q=>q.title)}]:[];
          });
          const editSpec=(updateSpec:Partial<VisualSpec>)=>update(kind,i,p=>'id' in p?{...p,...updateSpec}:{...p,identity:{...spec,...updateSpec}});
          const picture=library.find(x=>spec.referenceIds.includes(x.id)&&x.mime.startsWith('image/'));
          return <details key={spec.id} className={'vi-card '+stateOf(spec)}><summary>
            <span className="vi-avatar" aria-hidden="true">{picture?<img src={'/api/assets/'+picture.asset_id} alt="" loading="lazy"/>:item.name.trim().charAt(0).toUpperCase()||'?'}</span>
            <span className="vi-title"><strong>{item.name}</strong><small>{item.description||'No description yet'}</small></span>
            {kind==='character'&&!!missingAppearance(spec.fields).length&&<span className="vi-pill missing" title="Review & Approval is blocked until these are filled">Needs {missingAppearance(spec.fields).join(', ')}</span>}
            <StatePill spec={spec}/><ChevronDown size={16} className="vi-chevron"/></summary>
            <div className="vi-body">
            <fieldset className="form" disabled={spec.locked}><legend>{kind} identity</legend>
              <label>Name<input maxLength={70} value={item.name} onChange={e=>update(kind,i,p=>({...p,name:e.target.value}))}/></label>
              <label>Appearance or description<textarea rows={3} maxLength={600} value={item.description} onChange={e=>update(kind,i,p=>({...p,description:e.target.value}))}/></label>
              <VisualFields spec={spec} keys={identityFields[kind]} library={library} change={editSpec}/>
              <details className="soft-details"><summary>Future reference conditioning</summary><Selection label="Planning metadata only" options={referenceUses.map(id=>({id,name:id}))} value={spec.referenceUses} onChange={uses=>update(kind,i,p=>'id' in p?{...p,referenceUses:uses}:{...p,identity:{...spec,referenceUses:uses}})}/></details>
            </fieldset>
            <VisualControls spec={spec} change={editSpec} requestRefine={()=>refine({type:'identity',kind,id:spec.id,instruction})}/>
            {!!history.length&&<VisualHistory history={history} restore={v=>restore(v,key,spec.id)} locked={spec.locked}/> }
            <div className="vi-used"><small className="muted">Used in</small>{dependencies.length?dependencies.map((d,j)=><span className="chip" key={j} title={d.shots.join(', ')}>{d.title}{d.shots.length?` · ${d.shots.length} shot${d.shots.length===1?'':'s'}`:''}</span>):<small className="muted">Not linked to a scene.</small>}</div>
            <div className="vi-foot"><small className="muted">Stable ID: {spec.id}</small>
            {!dependencies.length&&!spec.locked&&<button type="button" className="subtle" onClick={()=>setConfirm(spec.id)}><Trash2 size={14}/> Remove {kind}</button>}</div>
            {confirm===spec.id&&!dependencies.length&&!spec.locked&&<div className="message"><p>Remove this visual specification? Saved media is kept.</p>
              <button type="button" onClick={()=>{change({...draft,[key]:roster.filter(x=>x!==item)});setConfirm('');}}>Confirm removal</button>
              <button type="button" onClick={()=>setConfirm('')}>Keep specification</button></div>}
            </div>
          </details>;
        })}
        </div>
      </section>;
    })}
    <section className="vi-group form"><div className="vi-group-head"><span className="asset-group-icon"><Palette size={15}/></span><h3>Project Art Direction</h3></div>
      <p className="muted">Scenes and shots inherit this style unless they explicitly override a property.</p>
      <VisualFields spec={art} keys={artFields} library={library} change={artDirection=>change({...draft,artDirection})}/>
      <VisualControls spec={art} change={patch=>change({...draft,artDirection:{...art,...patch}})} requestRefine={()=>refine({type:'identity',kind:'style',id:'project-style',instruction})}/>
      {!!history.length&&<VisualHistory history={history} restore={v=>restore(v,'artDirection')} locked={art.locked}/> }
      <label>Continuity rules<textarea rows={4} maxLength={1800} value={draft.continuity??''} onChange={e=>change({...draft,continuity:e.target.value})}/></label>
    </section>
  </fieldset>;
}
