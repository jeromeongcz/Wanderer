import {useEffect,useRef,useState} from 'react';
import {EllipsisVertical} from 'lucide-react';
import {formats,kinds} from '../shared/model.ts';
import type {Project} from '../shared/model.ts';

/** The three-dot menu on a project card. Closes on a choice, Escape or a press elsewhere. */
export function ProjectMenu({title,onEdit,onDelete}:{title:string;onEdit:()=>void;onDelete:()=>void}){
  const [open,setOpen]=useState(false);
  const box=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!open)return;
    const press=(e:PointerEvent)=>{if(!box.current?.contains(e.target as Node))setOpen(false);};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);trigger.current?.focus();}};
    document.addEventListener('pointerdown',press);document.addEventListener('keydown',key);
    return ()=>{document.removeEventListener('pointerdown',press);document.removeEventListener('keydown',key);};
  },[open]);
  const choose=(run:()=>void)=>{setOpen(false);run();};
  return <div className="project-menu" ref={box}>
    <button ref={trigger} type="button" className="project-menu-trigger" aria-label={'Options for '+title} aria-expanded={open} onClick={()=>setOpen(!open)}><EllipsisVertical size={18}/></button>
    {open&&<div className="project-menu-items">
      <button type="button" onClick={()=>choose(onEdit)}>Edit</button>
      <button type="button" className="danger" onClick={()=>choose(onDelete)}>Delete</button>
    </div>}
  </div>;
}

export type ProjectChanges=Partial<Pick<Project,'title'|'kind'|'format'>>;

/** Name, content type and aspect ratio. An approved plan locks the last two, as the server does. */
export function ProjectEditForm({project,locked,busy,onSave,onCancel}:{project:Project;locked:boolean;busy:boolean;onSave:(changes:ProjectChanges)=>void;onCancel:()=>void}){
  const [title,setTitle]=useState(project.title),[kind,setKind]=useState(project.kind),[format,setFormat]=useState(project.format);
  const changes:ProjectChanges={...(title.trim()!==project.title?{title:title.trim()}:{}),...(kind!==project.kind?{kind}:{}),...(format!==project.format?{format}:{})};
  return <form className="form dialog-form" onSubmit={e=>{e.preventDefault();onSave(changes);}}>
    <label>Project name<input value={title} maxLength={100} required autoFocus onChange={e=>setTitle(e.target.value)}/></label>
    <label>Content type<select value={kind} disabled={locked} onChange={e=>setKind(e.target.value as Project['kind'])}>{kinds.map(k=><option key={k}>{k}</option>)}</select></label>
    <label>Aspect ratio<select value={format} disabled={locked} onChange={e=>setFormat(e.target.value as Project['format'])}>{formats.map(f=><option key={f}>{f}</option>)}</select></label>
    {locked&&<p className="muted">Unlock the approved creative plan to change the content type or aspect ratio.</p>}
    <div className="inline"><button type="button" onClick={onCancel}>Cancel</button><button className="primary" disabled={busy||!title.trim()||!Object.keys(changes).length}>Save changes</button></div>
  </form>;
}
