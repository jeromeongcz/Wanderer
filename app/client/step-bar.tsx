import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { workProps, type Work } from './progress.tsx';

/** Floating action bar for a workflow step: icon, step number and title, a status in the middle, Back, step actions and Next. */
export function StepBar({icon:Icon,step,title,status,work,back,next,actions,children}:{icon:LucideIcon;step:number;title:string;status?:ReactNode;work?:Work;
  back?:{label:string;onClick:()=>void};next?:{label:string;onClick:()=>void;disabled?:boolean;title?:string};actions?:ReactNode;children?:ReactNode}){
  const w=workProps(work??null);
  return <div className={'plan-bar step-bar'+w.className} style={w.style} role="region" aria-label={`${title} actions`}>
    <span className="plan-action-icon" aria-hidden="true"><Icon size={18}/></span>
    <span className="plan-bar-titlebox"><small>Step {step}</small><strong className="plan-bar-title">{title}</strong></span>
    <span className="plan-bar-spacer"/>
    {(work||status)&&<span className="plan-bar-status">{work?<>{work.label}{work.value!==undefined&&<strong> {work.value}%</strong>}</>:status}</span>}
    <span className="plan-bar-spacer"/>
    {back&&<button type="button" className="plan-bar-back" aria-label={`Back to ${back.label}`} title={`Back to ${back.label}`} onClick={back.onClick}><ArrowLeft size={15}/> Back</button>}
    {actions}
    {children}
    {next&&<button type="button" className="plan-bar-continue primary" disabled={next.disabled} title={next.title} onClick={next.onClick}>{next.label} <ArrowRight size={16}/></button>}
  </div>;
}
