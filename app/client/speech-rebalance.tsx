import {useState} from 'react';
import {request} from './api.ts';

type Preview={version:number;proposal:string;changes:{index:number;title:string;from:number;to:number;speech:number}[];
  unresolved:{scene:string;missing:number}[];transfers:{from:string;to:string;seconds:number}[];requiresScriptReapproval:boolean;changed:boolean};

/** Moves spare seconds to scenes whose speech is longer than their length. Nothing is saved until the user confirms the exact changes. */
export function SpeechRebalance({projectId,version,scriptApproved,disabled,onSaved}:{projectId:string;version:number;scriptApproved:boolean;disabled:boolean;onSaved:()=>void}){
  const [preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
  const base=`/projects/${projectId}/creative/speech-rebalance`;
  async function check(){
    setBusy('Checking scene lengths');setError('');
    try{setPreview(await request<Preview>(base,{version}));}
    catch(e){setError((e as Error).message);}
    finally{setBusy('');}
  }
  async function apply(){
    if(!preview)return;
    setBusy('Rebalancing scene lengths');setError('');
    try{
      let current=preview;
      if(scriptApproved){
        // Scene lengths belong to the approved script, so the script is unlocked first and must be approved again afterwards.
        await request(`/projects/${projectId}/creative/unlock-script`,{version,confirm:true});
        current=await request<Preview>(base,{version:version+1});
      }
      await request(base,{version:current.version,proposal:current.proposal,confirm:true});
      setPreview(null);onSaved();
    }catch(e){setError((e as Error).message);}
    finally{setBusy('');}
  }
  return <div className="speech-rebalance">
    <button type="button" disabled={disabled||!!busy} onClick={()=>void check()}>Rebalance scene lengths for speech</button>
    {busy&&<small role="status">{busy}…</small>}
    {error&&<p role="alert" className="error">{error}</p>}
    {preview&&<div className="speech-rebalance-panel" role="dialog" aria-label="Rebalance scene lengths">
      <strong>Rebalance scene lengths</strong>
      {!preview.changed?<p>Nothing can be moved. Every scene has room for its speech, or the spare time is too little.</p>:<>
        <p>The total video length stays the same. These estimates use 145 words per minute.</p>
        <ul>{preview.changes.map(c=><li key={c.index}>{c.title}: {c.from}s → {c.to}s (speech about {c.speech}s)</li>)}</ul>
        {preview.transfers.length>0&&<small>{preview.transfers.map(t=>`${t.seconds}s from ${t.from} to ${t.to}`).join('; ')}.</small>}
        {preview.requiresScriptReapproval&&<p className="warn-text">The approved script will be unlocked. Approve the script again after the change. No wording is changed.</p>}
        <p className="muted">Shot timing in changed scenes is scaled. Shot warnings may remain; review them afterwards.</p>
      </>}
      {preview.unresolved.length>0&&<p className="warn-text">Not enough spare time for: {preview.unresolved.map(u=>`${u.scene} (${u.missing}s short)`).join(', ')}. Shorten that speech manually.</p>}
      <div className="inline">
        <button type="button" onClick={()=>setPreview(null)}>Cancel</button>
        <button type="button" className="primary" disabled={!preview.changed||!!busy} onClick={()=>void apply()}>{preview.requiresScriptReapproval?'Unlock script and apply':'Apply changes'}</button>
      </div>
    </div>}
  </div>;
}
