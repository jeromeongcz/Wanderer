import {useEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import type {ReactNode} from 'react';

/** A modal popup for details that used to open inline. Closes with its × button or Escape. */
export function Popup({title,onClose,children,className=''}:{title:string;onClose:()=>void;children:ReactNode;className?:string}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  return createPortal(<dialog ref={ref} className={'artwork-results popup '+className} aria-label={title} onCancel={e=>{e.preventDefault();onClose();}}>
    <div className="dialog-title"><h2>{title}</h2><button type="button" className="icon" aria-label="Close" onClick={onClose}><X/></button></div>
    <div className="artwork-results-body">{children}</div>
  </dialog>,document.body);
}
