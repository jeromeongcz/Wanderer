import {useState} from 'react';
import {visualReviewCriteria} from '../shared/visual-review.ts';
import type {VisualReview,VisualReviewChoice} from '../shared/visual-review.ts';
import type {ImageGenResult} from '../shared/model.ts';

export function VisualAssessment({basis,review,busy,onSave}:{basis:string;review?:VisualReview|null;busy:boolean;onSave:(payload:{basis:string;checks:Record<string,VisualReviewChoice>;notes:string;confirm:true})=>void}){
 return <VisualAssessmentEditor key={basis+':'+(review?.reviewedAt??'new')} basis={basis} review={review} busy={busy} onSave={onSave}/>;
}
function VisualAssessmentEditor({basis,review,busy,onSave}:{basis:string;review?:VisualReview|null;busy:boolean;onSave:(payload:{basis:string;checks:Record<string,VisualReviewChoice>;notes:string;confirm:true})=>void}){
 const [checks,setChecks]=useState<Partial<Record<string,VisualReviewChoice>>>(review?.checks??{}),[notes,setNotes]=useState(review?.notes??'');
 const complete=visualReviewCriteria.every(c=>!!checks[c.id]);
 return <details className="soft-details visual-assessment"><summary>Visual assessment · {review?.status==='accepted'?'Accepted by you':review?.status==='needs-correction'?'Needs correction':'Not reviewed'}</summary>
 <p className="muted">Inspect this exact image and compare with the planned state and nearby artwork. This records your visual assessment, not technical artwork or shot approval.</p>
 <fieldset className="form" disabled={busy}>
 {visualReviewCriteria.map(c=><label key={c.id}>{c.label}<select aria-label={c.label} value={checks[c.id]??''} onChange={e=>setChecks(old=>({...old,[c.id]:(e.target.value||undefined) as VisualReviewChoice|undefined}))}><option value="">Not reviewed</option><option value="pass">Pass</option><option value="issue">Needs correction</option>{c.optional&&<option value="not-applicable">Not applicable</option>}</select></label>)}
 <label>Visual review notes<textarea aria-label="Visual review notes" rows={3} maxLength={1500} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
 <button type="button" disabled={!complete||busy} onClick={()=>onSave({basis,checks:checks as Record<string,VisualReviewChoice>,notes,confirm:true})}>Save visual assessment</button>
 </fieldset>
 </details>;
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
