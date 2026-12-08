import {useEffect,useRef,useState} from 'react';
import {X} from 'lucide-react';
import {request} from './api.ts';

type Preview={version:number;proposal:string;changes:{index?:number;shotId?:string;title:string;from:number;to:number;speech:number}[];
  unresolved:{scene:string;missing:number}[];transfers:{from:string;to:string;seconds:number}[];requiresScriptReapproval:boolean;changed:boolean;
  renewedReceipts:{scene:string;from:number;to:number;reason:string}[];replanScenes:{title:string;reason:string}[];modelRequestsIfAuthorized:number};

/** Moves spare seconds to scenes whose speech is longer than their length. The preview opens as a popup; nothing is saved until confirmed. */
export function SpeechRebalance({projectId,version,disabled,onSaved,params={},label='Rebalance scene lengths',className}:{projectId:string;version:number;disabled:boolean;onSaved:(message:string)=>void;params?:Record<string,unknown>;label?:string;className?:string}){
  const [preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
  const base=`/projects/${projectId}/creative/speech-rebalance`;
  async function check(){
    setBusy('Checking scene lengths');setError('');
    try{setPreview(await request<Preview>(base,{...params,version}));}
    catch(e){setError((e as Error).message);}
    finally{setBusy('');}
  }
  async function apply(){
    if(!preview)return;
    setBusy('Rebalancing scene lengths');setError('');
    try{
      let current=preview;
      // Only a change of scene lengths touches the approved script; shot-only changes leave it approved.
      const reapprove=preview.requiresScriptReapproval;
      if(reapprove){
        // Scene lengths belong to the approved script, so the script is unlocked first and must be approved again afterwards.
        await request(`/projects/${projectId}/creative/unlock-script`,{version,confirm:true});
        current=await request<Preview>(base,{...params,version:version+1});
      }
      await request(base,{...params,version:current.version,proposal:current.proposal,confirm:true});
      setPreview(null);onSaved(reapprove?'Scene lengths updated. Check each scene, then approve the script again.':'Timing updated. The script approval is unchanged.');
    }catch(e){setError((e as Error).message);}
    finally{setBusy('');}
  }
  return <>
    <button type="button" className={className} disabled={disabled||!!busy} onClick={()=>void check()}>{label}</button>
    {error&&!preview&&<p role="alert" className="error">{error}</p>}
    {preview&&<RebalanceDialog preview={preview} busy={busy} error={error} onCancel={()=>setPreview(null)} onApply={()=>void apply()}/>}
  </>;
}

function RebalanceDialog({preview,busy,error,onCancel,onApply}:{preview:Preview;busy:string;error:string;onCancel:()=>void;onApply:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  return <dialog ref={ref} className="ai-confirm speech-rebalance-dialog" aria-labelledby="speech-rebalance-title" onCancel={e=>{e.preventDefault();if(!busy)onCancel();}}>
    <div className="dialog-title"><h2 id="speech-rebalance-title">Rebalance scene lengths</h2><button className="icon" aria-label="Close" disabled={!!busy} onClick={onCancel}><X/></button></div>
    {!preview.changed?<p>Nothing can be moved. Every scene has room for its speech, or the spare time is too little.</p>:<>
      <p>The total video length stays the same. Speech is estimated at 145 words per minute.</p>
      <ul className="ai-confirm-list">{preview.changes.map((c,i)=><li key={c.shotId??c.index??i}>{c.title}: {c.from}s → {c.to}s (speech about {c.speech}s)</li>)}</ul>
      {preview.transfers.length>0&&<small>{preview.transfers.map(t=>`${t.seconds}s from ${t.from} to ${t.to}`).join('; ')}.</small>}
      {preview.renewedReceipts.length>0&&<small>Planning receipts renewed deterministically for {preview.renewedReceipts.map(r=>`${r.scene} (${r.from}s → ${r.to}s)`).join(', ')}.</small>}
      {preview.replanScenes.length>0&&<p className="ai-confirm-warn">Replanning required for {preview.replanScenes.map(r=>r.title).join(', ')}: {preview.modelRequestsIfAuthorized} model request{preview.modelRequestsIfAuthorized===1?'':'s'} if you authorize it. Their current plans are kept until replacements validate.</p>}
      {preview.requiresScriptReapproval&&<p className="ai-confirm-warn">The approved script will be unlocked. Approve the script again after the change. No wording is changed.</p>}
      <p className="muted">Shot timing in changed scenes is scaled. Shot warnings may remain; review them afterwards.</p>
    </>}
    {preview.unresolved.length>0&&<p className="ai-confirm-warn">Not enough spare time for: {preview.unresolved.map(u=>`${u.scene} (${u.missing}s short)`).join(', ')}. Shorten that speech manually.</p>}
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="inline ai-confirm-actions"><button autoFocus type="button" disabled={!!busy} onClick={onCancel}>Cancel</button>
      <button type="button" className="primary" disabled={!preview.changed||!!busy} onClick={onApply}>{busy?busy+'…':preview.requiresScriptReapproval?'Unlock script and apply':'Apply changes'}</button></div>
  </dialog>;
}
