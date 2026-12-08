import {useEffect,useRef,useState} from 'react';
import {X} from 'lucide-react';
import {request} from './api.ts';

type Preview={scope:string[];affectedShots:number;existingWarnings:string[];route:{provider:string;model:string;reasoning:string}|null;requests:number;protected:string[];unchanged:string[]};
type Describe={version:number;preview:Preview;routeHash:string;sceneIndexes:number[]};
type Run={version:number;attemptId:string;status:'ready'|'rejected'|'failed';detail:string;issues:string[];proposal:{scenes:{sceneId:string;shots:{shotId:string;seconds:number}[]}[]}|null;actualModel:string|null;usage:Record<string,number>|null};

/** Phase 5: one confirmed, bounded replanning request. The answer is shown for review and applied only when accepted. */
export function SpeechReplanButton({projectId,version,sceneIndexes,disabled,onSaved}:{projectId:string;version:number;sceneIndexes:number[];disabled:boolean;onSaved:()=>void}){
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="plan-bar-save" disabled={disabled} onClick={()=>setOpen(true)}>Replan Speech &amp; Timing (AI)</button>
    {open&&<ReplanDialog projectId={projectId} version={version} sceneIndexes={sceneIndexes} onClose={()=>setOpen(false)} onSaved={()=>{setOpen(false);onSaved();}}/>}
  </>;
}

function ReplanDialog({projectId,version,sceneIndexes,onClose,onSaved}:{projectId:string;version:number;sceneIndexes:number[];onClose:()=>void;onSaved:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const [describe,setDescribe]=useState<Describe|null>(null),[run,setRun]=useState<Run|null>(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
  const base=`/projects/${projectId}/creative/speech-replan`;
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  useEffect(()=>{void (async()=>{setBusy('Describing the request');try{setDescribe(await request<Describe>(base,{version,sceneIndexes}));}catch(e){setError((e as Error).message);}finally{setBusy('');}})();},[]);
  async function send(){
    if(!describe)return;
    setBusy('Waiting for the model (one request)');setError('');
    try{setRun(await request<Run>(base,{version:describe.version,sceneIndexes,confirm:true,routeHash:describe.routeHash,confirmRun:true}));}
    catch(e){setError((e as Error).message);}finally{setBusy('');}
  }
  async function apply(){
    if(!run)return;
    setBusy('Applying the accepted timing');setError('');
    try{await request(base.replace('speech-replan','speech-replan-apply'),{version:run.version,attemptId:run.attemptId,confirm:true});onSaved();}
    catch(e){setError((e as Error).message);}finally{setBusy('');}
  }
  return <dialog ref={ref} className="ai-confirm speech-replan-dialog" aria-labelledby="speech-replan-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <div className="dialog-title"><h2 id="speech-replan-title">Replan speech and timing</h2><button className="icon" aria-label="Close" disabled={!!busy} onClick={onClose}><X/></button></div>
    {describe&&!run&&<>
      <ul className="ai-confirm-list">
        <li>Scope: {describe.preview.scope.join(', ')} ({describe.preview.affectedShots} shots)</li>
        <li>Provider: {describe.preview.route?`${describe.preview.route.provider} · ${describe.preview.route.model} · ${describe.preview.route.reasoning} reasoning`:'No route set'}</li>
        <li>Requests: {describe.preview.requests} (no automatic retry)</li>
        {describe.preview.existingWarnings.length>0&&<li>Speech over its time now: {describe.preview.existingWarnings.join(', ')}</li>}
      </ul>
      <p className="muted">Sent: {describe.preview.protected.join('; ')}.</p>
      <p className="muted">Unchanged: {describe.preview.unchanged.join('; ')}.</p>
    </>}
    {run&&<>
      <p><strong>{run.status==='ready'?'Proposal ready for review':run.status==='rejected'?'Rejected by local validation':'Request failed'}.</strong> {run.detail}</p>
      {run.issues.length>0&&<ul className="ai-confirm-warn">{run.issues.map((x,i)=><li key={i}>{x}</li>)}</ul>}
      {run.proposal&&<ul className="ai-confirm-list">{run.proposal.scenes.flatMap(s=>s.shots.map(q=><li key={q.shotId}>{q.shotId}: {q.seconds}s</li>))}</ul>}
      {run.actualModel&&<small>Model reported: {run.actualModel}</small>}
    </>}
    {busy&&<p role="status">{busy}…</p>}
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="inline ai-confirm-actions">
      <button autoFocus type="button" disabled={!!busy} onClick={onClose}>{run?'Reject proposal':'Cancel'}</button>
      {describe&&!run&&<button type="button" className="primary" disabled={!!busy||!describe.routeHash||!describe.preview.route} onClick={()=>void send()}>Send one request</button>}
      {run?.status==='ready'&&<button type="button" className="primary" disabled={!!busy} onClick={()=>void apply()}>Apply replanned timing</button>}
    </div>
  </dialog>;
}
