import { useEffect, useRef } from 'react';
import { Sparkles, X } from 'lucide-react';

export type AiAsk={title:string;route:string;provider:string;lines:string[];warn?:string;confirm:string};
/** Usage note for each provider so the user knows what the request costs before deciding. */
export const usageNote=(provider:string)=>provider==='OpenRouter Free'
  ?'Free OpenRouter models only. Wanderer never sends a paid request.'
  :provider==='Codex'?'Uses your signed-in Codex (ChatGPT) allowance.'
  :provider==='Claude Code'?'Uses your signed-in Claude plan allowance.':'Uses the selected provider.';

/** In-app confirmation shown before anything is sent to an AI provider. The user decides every time. */
export function AiConfirmDialog({ask,onCancel,onConfirm}:{ask:AiAsk;onCancel:()=>void;onConfirm:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  return <dialog ref={ref} className="ai-confirm" aria-labelledby="ai-confirm-title" onCancel={e=>{e.preventDefault();onCancel();}}>
    <div className="dialog-title"><h2 id="ai-confirm-title"><Sparkles size={18}/> {ask.title}</h2><button className="icon" aria-label="Close" onClick={onCancel}><X/></button></div>
    <p className="ai-confirm-route"><b>{ask.route}</b></p>
    <ul className="ai-confirm-list">{ask.lines.map(l=><li key={l}>{l}</li>)}<li>{usageNote(ask.provider)}</li></ul>
    {ask.warn&&<p className="message ai-confirm-warn">{ask.warn}</p>}
    <div className="inline ai-confirm-actions"><button autoFocus onClick={onCancel}>Cancel</button>
      <button className="primary" onClick={onConfirm}><Sparkles size={15}/> Yes, use AI</button></div>
  </dialog>;
}

/** Confirmation before a long local job (several images keep the Mac busy). No tokens are involved; the cost is time. */
export function ComputeConfirmDialog({title,lines,confirm,onCancel,onConfirm}:{title:string;lines:string[];confirm:string;onCancel:()=>void;onConfirm:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  return <dialog ref={ref} className="ai-confirm" aria-labelledby="compute-confirm-title" onCancel={e=>{e.preventDefault();onCancel();}}>
    <div className="dialog-title"><h2 id="compute-confirm-title">{title}</h2><button className="icon" aria-label="Close" onClick={onCancel}><X/></button></div>
    <ul className="ai-confirm-list">{lines.map(l=><li key={l}>{l}</li>)}</ul>
    <div className="inline ai-confirm-actions"><button autoFocus onClick={onCancel}>Cancel</button><button className="primary" onClick={onConfirm}>{confirm}</button></div>
  </dialog>;
}
