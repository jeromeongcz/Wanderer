import {useState} from 'react';
import {visualReviewCriteria} from '../shared/visual-review.ts';
import type {VisualReview,VisualReviewChoice} from '../shared/visual-review.ts';
import type {ImageGenResult} from '../shared/model.ts';

type ReviewPayload={basis:string;checks:Record<string,VisualReviewChoice>;notes:string;confirm:true};
export const decisionLabel=(review?:VisualReview|null)=>!review?'':review.status==='accepted'?'Accepted by you':review.override?'Issue accepted by you':'Rejected by you';
/** Your own accept or reject of this exact saved picture. The AI review beside it only advises. */
export function VisualDecision({basis,review,busy,onSave,requiredCriteria=[]}:{basis:string;review?:VisualReview|null;busy:boolean;onSave:(payload:ReviewPayload)=>void;requiredCriteria?:string[]}){
 const decide=(choice:'pass'|'issue')=>onSave({basis,confirm:true,notes:review?.notes??'',
   checks:Object.fromEntries(visualReviewCriteria.map(c=>[c.id,c.optional&&!requiredCriteria.includes(c.id)?'not-applicable':choice])) as Record<string,VisualReviewChoice>});
 const rejected=review?.status==='needs-correction'&&!review.override;
 return <div className="visual-decision" role="group" aria-label="Your decision">
  <small>Your decision: <strong>{decisionLabel(review)||'Not decided'}</strong></small>
  <div className="inline">
   <button type="button" aria-pressed={review?.status==='accepted'} disabled={busy||review?.status==='accepted'} onClick={()=>decide('pass')}>Accept picture</button>
   <button type="button" aria-pressed={rejected} disabled={busy||rejected} onClick={()=>decide('issue')}>Reject picture</button>
  </div>
  {rejected&&<small className="warn-text">A rejected picture blocks shot approval while it is in use.</small>}
  {review?.override&&<small className="warn-text">Accepted exception: {review.override.reason}</small>}
  {review?.notes&&<small className="muted">Your note: {review.notes}</small>}
 </div>;
}
export function RecordedGeneration({meta}:{meta?:ImageGenResult['meta']}){
 const [showGraph,setShowGraph]=useState(false);
 if(!meta)return null;
 return <details className="soft-details recorded-generation"><summary>Recorded generation evidence</summary>
 <p>{meta.dispatchEvidence==='confirmed'?'Confirmed dispatched ComfyUI workflow.':'Final dispatched workflow was not recorded for this version.'}</p>
 {meta.checkpoint&&<p>{meta.checkpoint} · {meta.method??'Unknown method'} · seed {meta.seed} · {meta.steps} steps · CFG {meta.cfg} · denoise {meta.denoise??'Unknown'}</p>}
 {meta.continuityDecision&&<p>{meta.continuityDecision.reason}</p>}
 {meta.reference&&<p>Reference {meta.reference.libraryId??meta.reference.asset} · {meta.reference.purpose??'Purpose not recorded'} · weight {meta.reference.weight??'Unknown'} · window {meta.reference.startAt??'Unknown'}–{meta.reference.endAt??'Unknown'}</p>}
 {meta.referenceSelection&&<ul>{meta.referenceSelection.references.map((r,i)=><li key={r.id+':'+i}>{r.name} · {r.selected?'Selected':'Omitted'} · {r.reason}</li>)}</ul>}
 {meta.source&&<p>Source artwork: {meta.source.asset}{meta.source.provisional?' (provisional)':''}</p>}
 <strong>Recorded positive prompt</strong><p>{meta.positive||'Not recorded'}</p>
 <strong>Recorded negative prompt</strong><p>{meta.negative||'None recorded'}</p>
 {meta.dispatchedWorkflow&&<><button type="button" aria-expanded={showGraph} onClick={()=>setShowGraph(s=>!s)}>{showGraph?'Hide':'Show'} exact workflow JSON</button>{showGraph&&<pre>{JSON.stringify(meta.dispatchedWorkflow,null,2)}</pre>}</>}
 </details>;
}
