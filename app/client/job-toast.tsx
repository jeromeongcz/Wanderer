import { useEffect, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import type { Job, Project } from '../shared/model.ts';

type Toast={id:string;ok:boolean;title:string;text:string;project?:Project;reviewed?:boolean};
const names:Record<string,string>={plan:'Creative plan',scene:'Scene refinement',research:'Source suggestions',review:'Artwork review'};

/** A visible confirmation when an AI request that was running finishes, so you don't have to watch the Jobs list. */
export function JobToasts({jobs,projects,onOpen}:{jobs:Job[];projects:Project[];onOpen:(project:Project)=>void}){
  const seen=useRef(new Map<string,string>());
  const [toasts,setToasts]=useState<Toast[]>([]);
  const dismiss=(id:string)=>setToasts(list=>list.filter(t=>t.id!==id));
  useEffect(()=>{
    const fresh:Toast[]=[];
    for(const job of jobs){
      if(!job.route)continue;
      const before=seen.current.get(job.id);seen.current.set(job.id,job.state);
      if(before!=='running'||job.state==='running'||job.state==='cancelled')continue;
      const project=projects.find(p=>p.id===job.project_id),ok=job.state==='completed',what=names[job.process??'plan']??'AI draft';
      const reviewed=job.process==='review';
      fresh.push({id:job.id,ok,project,reviewed,title:ok?`${what} ${reviewed?'finished':'ready'}`:`${what} failed`,
        text:ok?reviewed?'Verdicts are in Review Artworks. Nothing was approved or changed.':`${project?`“${project.title}” was`:'It was'} saved as a draft. Review it, then approve.`:job.detail??'Nothing was changed. See Jobs for details.'});
    }
    if(fresh.length)setToasts(list=>[...list,...fresh].slice(-3));
  },[jobs]);
  // Success goes away on its own; a failure stays until you close it.
  useEffect(()=>{
    const next=toasts.find(t=>t.ok);
    if(!next)return;
    const timer=setTimeout(()=>dismiss(next.id),15000);
    return()=>clearTimeout(timer);
  },[toasts]);
  if(!toasts.length)return null;
  return <div className="job-toasts" aria-live="polite">{toasts.map(t=><div key={t.id} className={'job-toast '+(t.ok?'ok':'bad')} role={t.ok?'status':'alert'}>
    <span className="job-toast-icon" aria-hidden="true">{t.ok?<CircleCheck size={22}/>:<CircleAlert size={22}/>}</span>
    <div className="job-toast-body"><strong>{t.title}</strong><small>{t.text}</small>
      {t.project&&<button type="button" className={t.ok?'primary':''} onClick={()=>{dismiss(t.id);onOpen(t.project!);}}>{t.ok&&!t.reviewed?'Review plan':'Open project'}</button>}</div>
    <button type="button" className="icon job-toast-close" aria-label="Dismiss notification" onClick={()=>dismiss(t.id)}><X size={15}/></button>
  </div>)}</div>;
}
