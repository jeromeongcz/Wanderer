import {useEffect,useRef,useState} from 'react';
import type {LocalRepairChange} from '../shared/local-plan-repair.ts';
import type {Repairability} from '../shared/creative-review.ts';

export type TimingRepairPreview={version:number;scope?:'blockers'|'motion';proposal:string;changes:LocalRepairChange[];total:number;repairable:number;unresolved:{id:string;text:string;repairability:Repairability}[]};
export function TimingRepairDialog({preview,busy,stale,onCancel,onApply}:{preview:TimingRepairPreview;busy:boolean;stale:boolean;onCancel:()=>void;onApply:(ids:string[])=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const [selected,setSelected]=useState(()=>preview.changes.map(c=>c.id));
  const selectAllRef=useRef<HTMLInputElement>(null);
  useEffect(()=>{if(selectAllRef.current)selectAllRef.current.indeterminate=selected.length>0&&selected.length<preview.changes.length;},[selected.length,preview.changes.length]);
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  return <dialog ref={ref} className="ai-confirm timing-repair-dialog" aria-labelledby="timing-repair-title" onCancel={e=>{e.preventDefault();if(!busy)onCancel();}}>
    <div className="dialog-title"><h2 id="timing-repair-title">{preview.scope==='motion'?'Preview safe local motion repairs':'Fix All Blockers'}</h2></div>
    <p>{preview.repairable} of {preview.total} {preview.scope==='motion'?'motion concerns':'blockers'} have safe local corrections. {preview.total-preview.repairable} require other review.</p>
    <p className="muted">Only the listed fields change. Shot lengths, pose descriptions and stored media are preserved. Corrected identity links may affect which artwork is required; affected playback and composition will need review. A repair that cannot be verified against the current draft will be rejected without saving. 0 AI requests · 0 AI tokens.</p>
    {stale&&<p role="alert">The draft changed. Cancel and check the current findings again.</p>}
    <label className="checkline"><input ref={selectAllRef} type="checkbox" checked={preview.changes.length>0&&selected.length===preview.changes.length} disabled={busy||stale||!preview.changes.length}
      onChange={e=>setSelected(e.target.checked?preview.changes.map(c=>c.id):[])}/> Select all safe fixes</label>
    <ul className="ai-confirm-list">{preview.changes.map(c=><li key={c.id}>
      <label className="checkline"><input type="checkbox" checked={selected.includes(c.id)} disabled={busy||stale}
        onChange={e=>setSelected(ids=>e.target.checked?[...ids,c.id]:ids.filter(id=>id!==c.id))}/>{c.scene} · {c.shot} · {c.sequence}</label>
      {c.edits.map(edit=><p key={edit.index}>{'field' in edit?edit.field:'Pose '+(edit.index+1)}: {edit.before} → {edit.after}</p>)}<small>{c.reason}</small>
    </li>)}</ul>
    {!!preview.unresolved.length&&<details className="soft-details"><summary>Not automatically changed ({preview.unresolved.length})</summary><ul>{preview.unresolved.map((issue,i)=><li key={issue.id+':'+i}>{issue.text} <small>{issue.repairability==='creative'?'Creative decision':issue.repairability==='dependency'?'Missing required input':'Manual review'}</small></li>)}</ul></details>}
    {!preview.changes.length&&<p>No safe local corrections are available. Review the remaining findings individually.</p>}
    <div className="inline ai-confirm-actions"><button type="button" disabled={busy} autoFocus onClick={onCancel}>Cancel</button>
      <button type="button" className="primary" disabled={busy||stale||!selected.length} onClick={()=>onApply(selected)}>{busy?'Applying…':'Apply '+selected.length+' safe fixes'}</button></div>
  </dialog>;
}
