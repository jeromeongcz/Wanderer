import {useState} from 'react';
import {Popup} from './popup.tsx';
import {visualReviewCriteria} from '../shared/visual-review.ts';
import type {VisualReview,VisualReviewChoice} from '../shared/visual-review.ts';
import type {ImageGenResult} from '../shared/model.ts';

type ReviewPayload={basis:string;checks:Record<string,VisualReviewChoice>;notes:string;confirm:true};
export function RecordedGeneration({meta}:{meta?:ImageGenResult['meta']}){
 const [showGraph,setShowGraph]=useState(false),[showEvidence,setShowEvidence]=useState(false);
 if(!meta)return null;
 return <>
 <button type="button" className="popup-toggle" aria-haspopup="dialog" onClick={()=>setShowEvidence(true)}>Generation Evidence</button>
 {showEvidence&&<Popup title="Generation Evidence" onClose={()=>setShowEvidence(false)} className="evidence-popup"><div className="recorded-generation">
 <p>{meta.dispatchEvidence==='confirmed'?'Confirmed dispatched ComfyUI workflow.':'Final dispatched workflow was not recorded for this version.'}</p>
 {meta.checkpoint&&<p>{meta.checkpoint} · {meta.method??'Unknown method'} · seed {meta.seed} · {meta.steps} steps · CFG {meta.cfg} · denoise {meta.denoise??'Unknown'}</p>}
 {meta.continuityDecision&&<p>{meta.continuityDecision.reason}</p>}
 {meta.reference&&<p>Reference {meta.reference.libraryId??meta.reference.asset} · {meta.reference.purpose??'Purpose not recorded'} · weight {meta.reference.weight??'Unknown'} · window {meta.reference.startAt??'Unknown'}–{meta.reference.endAt??'Unknown'}</p>}
 {meta.referenceSelection&&<ul>{meta.referenceSelection.references.map((r,i)=><li key={r.id+':'+i}>{r.name} · {r.selected?'Selected':'Omitted'} · {r.reason}</li>)}</ul>}
 {meta.source&&<p>Source artwork: {meta.source.asset}{meta.source.provisional?' (provisional)':''}</p>}
 <strong>Recorded positive prompt</strong><p>{meta.positive||'Not recorded'}</p>
 <strong>Recorded negative prompt</strong><p>{meta.negative||'None recorded'}</p>
 {meta.dispatchedWorkflow&&<><button type="button" aria-expanded={showGraph} onClick={()=>setShowGraph(s=>!s)}>{showGraph?'Hide':'Show'} exact workflow JSON</button>{showGraph&&<pre>{JSON.stringify(meta.dispatchedWorkflow,null,2)}</pre>}</>}
 </div></Popup>}
 </>;
}
