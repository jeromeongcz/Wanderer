import { useEffect, useRef } from 'react';
import { Sparkles, X } from 'lucide-react';

export type AiAsk={title:string;route:string;provider:string;lines:string[];warn?:string;confirm:string};
/** Usage note for each provider so the user knows what the request costs before deciding. */
export const usageNote=(provider:string)=>provider==='OpenRouter Free'
  ?'Free OpenRouter models only. Wanderer never sends a paid request.'
  :provider==='Codex'?'Uses your signed-in Codex (ChatGPT) allowance.'
  :provider==='Claude Code'?'Uses your signed-in Claude plan allowance.':'Uses the selected provider.';

/** The sparkle on every button that sends something to an AI provider. */
export const AiMark=()=><Sparkles size={15} className="ai-spark" aria-hidden="true"/>;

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

export const localImageUsage='Runs in local ComfyUI. Uses 0 LLM tokens and no paid API.';
export const localImageWork='Images generate one at a time. Video renders may wait; track or cancel the job in Jobs.';
export function localImageEstimate(count:number,seconds?:number|null,source='recent local runs'){
  const time=(n:number)=>n>=60?`${Math.floor(n/60)} hr${n%60?' '+(n%60)+' min':''}`:`${n} min`;
  if(count<=0)return 'Estimated generation time: none.';
  return seconds&&Number.isFinite(seconds)&&seconds>0
    ?`Estimated time: about ${time(Math.ceil(seconds/60))} (${source}; excludes queue time).`
    :`Estimated time: ${time(count*3)} to ${time(count*8)} (rough estimate; excludes queue time).`;
}

/** Confirmation before a local compute job. */
export function ComputeConfirmDialog({title,lines,confirm,ai,onCancel,onConfirm}:{title:string;lines:string[];confirm:string;ai?:boolean;onCancel:()=>void;onConfirm:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  return <dialog ref={ref} className="ai-confirm" aria-labelledby="compute-confirm-title" onCancel={e=>{e.preventDefault();onCancel();}}>
    <div className="dialog-title"><h2 id="compute-confirm-title">{title}</h2><button className="icon" aria-label="Close" onClick={onCancel}><X/></button></div>
    <ul className="ai-confirm-list">{lines.map(l=><li key={l}>{l}</li>)}</ul>
    <div className="inline ai-confirm-actions"><button autoFocus onClick={onCancel}>Cancel</button><button className="primary" onClick={onConfirm}>{ai&&<AiMark/>}{confirm}</button></div>
  </dialog>;
}
