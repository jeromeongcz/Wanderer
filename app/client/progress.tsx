import { useEffect, useState } from 'react';
import type React from 'react';
import type { Job } from '../shared/model.ts';

export function Progress({label,done,total,hiddenText=false}:{label:string;done?:number|null;total?:number|null;hiddenText?:boolean}) {
  const measured=typeof done==='number'&&typeof total==='number'&&total>0;
  const value=measured?Math.max(0,Math.min(100,Math.round(done/total*100))):undefined;
  return <div className="progress">
    {!hiddenText&&<div className="progress-meta"><span title={label}>{label}</span>{value!==undefined&&<strong>{value}%</strong>}</div>}
    <div className={'progress-track'+(measured?'':' indeterminate')} role="progressbar" aria-label={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <span style={value!==undefined?{width:value+'%'}:undefined}/>
    </div>
  </div>;
}
export function JobProgress({job}:{job:Job}) {
  const measured=job.stage==='Receiving file'||job.state==='completed';
  return <Progress label={job.state==='running'&&measured?'Receiving file':job.stage}
    done={measured?job.done:null} total={measured?job.total:null}/>;
}
export function Elapsed({job}:{job:Job}) {
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if (job.state!=='running') return;
    const tick=setInterval(()=>setNow(Date.now()),1000);
    return()=>clearInterval(tick);
  },[job.state]);
  return <>{Math.max(0,Math.floor(((job.state==='running'?now:job.updated)-job.created)/1000))}s</>;
}

/** What the floating bar shows while something is working: a label and, when measurable, 0-100. */
export type Work={label:string;value?:number}|null;
export function workOf(pending:string,running:Job[]):Work{
  if(pending)return {label:pending};
  if(running.length>1)return {label:`${running.length} jobs running`};
  const j=running[0];
  if(!j)return null;
  const {done,total}=j;
  return {label:j.stage,value:typeof total==='number'&&total>0&&typeof done==='number'?Math.max(0,Math.min(100,Math.round(done/total*100))):undefined};
}
export const workProps=(work:Work)=>work?{className:' working'+(work.value===undefined?' indeterminate':''),style:{['--work' as string]:(work.value??100)+'%'} as React.CSSProperties,
  role:'progressbar' as const,'aria-valuemin':0,'aria-valuemax':100,'aria-valuenow':work.value,'aria-label':work.label}:{className:'',style:undefined};
