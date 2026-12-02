import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { ImageGenResult } from '../shared/model.ts';

/** Full-size view of a generated image. Transparent images sit on a checkerboard so the cut-out is visible. Esc or a click closes it. */
export function ImageViewer({image,onClose}:{image:ImageGenResult;onClose:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  const m=image.meta;
  return <dialog ref={ref} className="ai-confirm big-image" aria-label="Full size image" onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===ref.current)onClose();}}>
    <div className="dialog-title"><strong>{m.name??m.label}</strong><button className="icon" aria-label="Close" onClick={onClose}><X/></button></div>
    <div className={'big-frame'+(m.alpha?' checker':'')}><img src={'/api/assets/'+image.id} alt={`${m.label} seed ${m.seed}`}/></div>
    <p className="muted">{m.label} · {m.width}×{m.height} · seed {m.seed}{m.alpha?' · transparent':''}</p>
  </dialog>;
}
