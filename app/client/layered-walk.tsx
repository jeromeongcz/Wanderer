import {useState} from 'react';
import type {AnimationSpec} from '../shared/animation-v2.ts';
import type {Composition} from '../shared/visual-production.ts';
import {applyLayeredWalk,walkBlocker,walkLabels,walkRoles} from '../shared/layered-walk.ts';
import type {WalkRig} from '../shared/layered-walk.ts';

export function LayeredWalk({doc,art,apply}:{doc:AnimationSpec;art:Composition;apply:(value:AnimationSpec)=>void}){
  const [rig,setRig]=useState<WalkRig>({}),[pace,setPace]=useState(1),[strength,setStrength]=useState(1);
  const [message,setMessage]=useState('');
  const layers=art.layers.filter(l=>l.visible&&l.kind==='Character');
  const reason=walkBlocker(doc,art,rig);
  return <details className="soft-details"><summary>Layered walk preset</summary>
    <div className="form">
      <p className="muted">Add a body and two separate legs in Scene Builder. Put each leg’s pivot at the hip, and optional arm pivots at the shoulders. This makes an in-place 2D walk, not a skeleton or automatic foot placement.</p>
      <div className="v2-values">
        {walkRoles.map(role=><label key={role}>{walkLabels[role]}{role.endsWith('Arm')?' (optional)':''}
          <select aria-label={'Walk '+walkLabels[role].toLowerCase()} value={rig[role]??''} onChange={e=>{
            setRig({...rig,[role]:e.target.value});setMessage('');
          }}><option value="">Choose a layer</option>{layers.map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select>
        </label>)}
        <label>Walk pace <output>{pace.toFixed(1)} cycles/s target</output>
          <input aria-label="Walk pace" type="range" value={pace} min=".6" max="1.8" step=".1" onChange={e=>setPace(Number(e.target.value))}/></label>
        <label>Stride strength <output>{Math.round(strength*100)}%</output>
          <input aria-label="Stride strength" type="range" value={strength} min=".4" max="1.4" step=".05" onChange={e=>setStrength(Number(e.target.value))}/></label>
      </div>
      {reason&&<p className="muted">{reason}</p>}
      <button type="button" disabled={!!reason} onClick={()=>{
        apply(applyLayeredWalk(doc,art,rig,pace,strength));setMessage('Walk added. Preview it or edit the generated tracks in Motion Editor.');
      }}>Add layered walk</button>
      {message&&<p role="status">{message}</p>}
    </div>
  </details>;
}
