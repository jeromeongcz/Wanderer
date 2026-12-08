import {useEffect,useRef,useState} from 'react';
import {X} from 'lucide-react';
import {request} from './api.ts';

type Preview={version:number;proposal:string;changes:{index?:number;shotId?:string;title:string;from:number;to:number;speech:number}[];
  duration:number;lengthenTo:number;lengthen:boolean;
  unresolved:{scene:string;missing:number}[];transfers:{from:string;to:string;seconds:number}[];requiresScriptReapproval:boolean;changed:boolean;
  renewedReceipts:{scene:string;from:number;to:number;reason:string}[];replanScenes:{title:string;reason:string}[];modelRequestsIfAuthorized:number};

/** A timing preview opened from a button. Nothing is saved until it is confirmed. */
export function SpeechRebalance({projectId,version,disabled,onSaved,params={},label='Rebalance scene lengths',className}:{projectId:string;version:number;disabled:boolean;onSaved:(message:string)=>void;params?:Record<string,unknown>;label?:string;className?:string}){
  const [preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
  // The popup can switch from rebalancing to lengthening, so what it applies is remembered with its preview.
  const [active,setActive]=useState(params);
  const base=`/projects/${projectId}/creative/speech-rebalance`;
  async function check(next:Record<string,unknown>){
    setBusy('Checking timing');setError('');
    try{setPreview(await request<Preview>(base,{...next,version}));setActive(next);}
    catch(e){setError((e as Error).message);}
    finally{setBusy('');}
  }
  async function apply(){
    if(!preview)return;
    setBusy('Updating timing');setError('');
    try{
      let current=preview;
      // Only a change of scene lengths touches the approved script; shot-only changes leave it approved.
      const reapprove=preview.requiresScriptReapproval;
      if(reapprove){
        // Scene lengths belong to the approved script, so the script is unlocked first and must be approved again afterwards.
        await request(`/projects/${projectId}/creative/unlock-script`,{version,confirm:true});
        current=await request<Preview>(base,{...active,version:version+1});
      }
      await request(base,{...active,version:current.version,proposal:current.proposal,confirm:true});
      setPreview(null);
      onSaved((preview.lengthen?`The video is now ${preview.lengthenTo}s.`:'Timing updated.')+(reapprove?' Check the script, then approve it again.':' The script approval is unchanged.'));
    }catch(e){setError((e as Error).message);}
    finally{setBusy('');}
  }
  return <>
    <button type="button" className={className} disabled={disabled||!!busy} onClick={()=>void check(params)}>{label}</button>
    {error&&!preview&&<p role="alert" className="error">{error}</p>}
    {preview&&<TimingDialog preview={preview} busy={busy} error={error} onCancel={()=>setPreview(null)} onApply={()=>void apply()} onLengthen={()=>void check({scope:'lengthen'})}/>}
  </>;
}

function TimingDialog({preview,busy,error,onCancel,onApply,onLengthen}:{preview:Preview;busy:string;error:string;onCancel:()=>void;onApply:()=>void;onLengthen:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  // Offered only when rebalancing alone cannot make everything fit.
  const canLengthen=!preview.lengthen&&preview.lengthenTo>preview.duration&&(!preview.changed||preview.unresolved.length>0);
  const over=preview.unresolved.length>0&&<>
    <p>{preview.changed?'Still short after this change:':'These still have more speech than time:'}</p>
    <ul className="ai-confirm-list">{preview.unresolved.map((u,i)=><li key={i}>{u.scene}: {u.missing}s short</li>)}</ul>
  </>;
  return <dialog ref={ref} className="ai-confirm speech-rebalance-dialog" aria-labelledby="speech-rebalance-title" onCancel={e=>{e.preventDefault();if(!busy)onCancel();}}>
    <div className="dialog-title"><h2 id="speech-rebalance-title">{preview.lengthen?'Lengthen the video':'Rebalance timing'}</h2><button className="icon" aria-label="Close" disabled={!!busy} onClick={onCancel}><X/></button></div>
    {!preview.changed?<>
      <p>{preview.unresolved.length||canLengthen?`No more seconds can be moved inside ${preview.duration}s.`:'Everything here already fits.'}</p>
      {over}
      {(preview.unresolved.length>0||canLengthen)&&<p className="muted">Speech warnings do not block approval.{canLengthen?` Keep ${preview.duration}s, or lengthen the video to ${preview.lengthenTo}s so every shot fits.`:''}</p>}
    </>:<>
      <p>{preview.lengthen?`The video becomes ${preview.lengthenTo}s (now ${preview.duration}s). No words change and no AI is used.`:`The video stays ${preview.duration}s. No words change and no AI is used.`}</p>
      <ul className="ai-confirm-list">{preview.changes.map((c,i)=><li key={c.shotId??c.index??i}>{c.title}: {c.from}s → {c.to}s (speech about {c.speech}s)</li>)}</ul>
      {preview.replanScenes.length>0&&<p className="ai-confirm-warn">These scenes would need planning again: {preview.replanScenes.map(r=>r.title).join(', ')}.</p>}
      {preview.requiresScriptReapproval&&<p className="ai-confirm-warn">The approved script will be unlocked. Approve it again after the change.</p>}
      {over}
    </>}
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="inline ai-confirm-actions">
      <button autoFocus type="button" disabled={!!busy} onClick={onCancel}>{canLengthen||preview.lengthen?`Keep ${preview.duration}s`:preview.changed?'Cancel':'Close'}</button>
      {canLengthen&&<button type="button" className={preview.changed?undefined:'primary'} disabled={!!busy} onClick={onLengthen}>Lengthen to {preview.lengthenTo}s</button>}
      {preview.changed&&<button type="button" className="primary" disabled={!!busy} onClick={onApply}>{busy?busy+'…':preview.requiresScriptReapproval?'Unlock script and apply':'Apply changes'}</button>}
    </div>
  </dialog>;
}
