import {useEffect,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Maximize2,X} from 'lucide-react';

export type FrameShot={key:string;src:string;title:string;note:string;alpha:boolean;originalSrc?:string;preparedSrc?:string};

/** Full-size view of a sequence frame. Arrows (or the arrow keys) step through the other frames; Esc or a click outside closes. */
export function FrameViewer({frames,at,change}:{frames:FrameShot[];at:string;change:(key:string)=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const i=frames.findIndex(f=>f.key===at),frame=frames[i];
  const [display,setDisplay]=useState<'original'|'prepared'|null>(null);
  useEffect(()=>setDisplay(null),[at]);
  useEffect(()=>{const el=ref.current;if(el&&!el.open)el.showModal();return()=>el?.close();},[]);
  if(!frame)return null;
  const src=(display==='original'?frame.originalSrc:display==='prepared'?frame.preparedSrc:frame.src)??frame.src;
  const step=(d:number)=>{const next=frames[(i+d+frames.length)%frames.length];if(next)change(next.key);};
  return <dialog ref={ref} className="ai-confirm big-image" aria-label="Full size frame" onCancel={e=>{e.preventDefault();change('');}}
    onClick={e=>{if(e.target===ref.current)change('');}} onKeyDown={e=>{if(e.key==='ArrowLeft')step(-1);if(e.key==='ArrowRight')step(1);}}>
    <div className="dialog-title"><strong>{frame.title}</strong><button type="button" className="icon" aria-label="Close" onClick={()=>change('')}><X aria-hidden="true"/></button></div>
    <div className={'big-frame'+(frame.alpha?' checker':'')}><img src={src} alt={frame.title}/></div>
    {frame.originalSrc&&frame.preparedSrc&&frame.originalSrc!==frame.preparedSrc&&<div className="viewer-version-toggle" role="group" aria-label="Artwork version display"><button type="button" aria-pressed={src===frame.originalSrc} onClick={()=>setDisplay('original')}>Original artwork</button><button type="button" aria-pressed={src===frame.preparedSrc} onClick={()=>setDisplay('prepared')}>Prepared artwork</button></div>}
    <div className="viewer-nav">
      <button type="button" aria-label="Previous frame" disabled={frames.length<2} onClick={()=>step(-1)}><ChevronLeft size={18} aria-hidden="true"/></button>
      <p className="muted">{frame.note} · {i+1} of {frames.length}</p>
      <button type="button" aria-label="Next frame" disabled={frames.length<2} onClick={()=>step(1)}><ChevronRight size={18} aria-hidden="true"/></button>
    </div>
  </dialog>;
}

/** Compact, aspect-preserving thumbnail opening the original asset (not a screenshot
 * or a regenerated image). Shared by reference history and comparison views. */
export function ArtworkThumbnail({frame,className=''}:{frame:FrameShot;className?:string}){
 const [open,setOpen]=useState('');
 return <><button type="button" className={'artwork-thumbnail '+className} aria-label={'View '+frame.title+' full size'} onClick={()=>setOpen(frame.key)}>
   <img loading="lazy" decoding="async" src={frame.src} alt=""/><span className="frame-zoom"><Maximize2 size={14} aria-hidden="true"/></span>
 </button>{open&&<FrameViewer frames={[frame]} at={open} change={setOpen}/>}</>;
}
