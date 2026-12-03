import {useEffect,useRef} from 'react';
import {ChevronLeft,ChevronRight,X} from 'lucide-react';

export type FrameShot={key:string;src:string;title:string;note:string;alpha:boolean};

/** Full-size view of a sequence frame. Arrows (or the arrow keys) step through the other frames; Esc or a click outside closes. */
export function FrameViewer({frames,at,change}:{frames:FrameShot[];at:string;change:(key:string)=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const i=frames.findIndex(f=>f.key===at),frame=frames[i];
  useEffect(()=>{const el=ref.current;if(el&&!el.open)el.showModal();return()=>el?.close();},[]);
  if(!frame)return null;
  const step=(d:number)=>{const next=frames[(i+d+frames.length)%frames.length];if(next)change(next.key);};
  return <dialog ref={ref} className="ai-confirm big-image" aria-label="Full size frame" onCancel={e=>{e.preventDefault();change('');}}
    onClick={e=>{if(e.target===ref.current)change('');}} onKeyDown={e=>{if(e.key==='ArrowLeft')step(-1);if(e.key==='ArrowRight')step(1);}}>
    <div className="dialog-title"><strong>{frame.title}</strong><button type="button" className="icon" aria-label="Close" onClick={()=>change('')}><X/></button></div>
    <div className={'big-frame'+(frame.alpha?' checker':'')}><img src={frame.src} alt={frame.title}/></div>
    <div className="viewer-nav">
      <button type="button" aria-label="Previous frame" disabled={frames.length<2} onClick={()=>step(-1)}><ChevronLeft size={18}/></button>
      <p className="muted">{frame.note} · {i+1} of {frames.length}</p>
      <button type="button" aria-label="Next frame" disabled={frames.length<2} onClick={()=>step(1)}><ChevronRight size={18}/></button>
    </div>
  </dialog>;
}
