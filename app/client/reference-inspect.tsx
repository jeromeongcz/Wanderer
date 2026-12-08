import {useEffect,useRef,useState} from 'react';
import {X} from 'lucide-react';
import {request} from './api.ts';
import {localImageEstimate,localImageUsage,localImageWork} from './ai-confirm.tsx';
import {Progress} from './progress.tsx';
import type {BatchPlan} from '../shared/model.ts';

export type PromptCorrections=Record<string,{positive?:string;negative?:string;seed?:number;model?:string;quality?:string;width?:number;height?:number;steps?:number;cfg?:number;sampler?:string;scheduler?:string}>;

/** Shows exactly what will be sent to ComfyUI. The server generates only the recipe shown here. */
export function ReferenceInspectDialog({projectId,requirementIds,corrections,onCancel,onGenerate}:{projectId:string;requirementIds:string[];corrections?:PromptCorrections;onCancel:()=>void;onGenerate:(inspectionId:string)=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  const [edits,setEdits]=useState<PromptCorrections>(corrections??{}),[plan,setPlan]=useState<BatchPlan|null>(null),[current,setCurrent]=useState(false),[work,setWork]=useState(false),[error,setError]=useState('');
  async function inspect(next:PromptCorrections){
    setWork(true);setError('');setCurrent(false);
    try{setPlan(await request<BatchPlan>('/projects/'+projectId+'/imagegen/plan',{scope:'selected',requirementIds,overrides:next}));setCurrent(true);}
    catch(e){setError((e as Error).message);}finally{setWork(false);}
  }
  useEffect(()=>{void inspect(corrections??{});},[]);
  const edit=(id:string,key:'positive'|'negative'|'seed',value:string|number)=>{
    setCurrent(false);
    setEdits(old=>{const own={...old[id],[key]:value};if(value==='')delete own[key];return {...old,[id]:own};});
  };
  return <dialog ref={ref} className="ai-confirm reference-inspect" aria-labelledby="reference-inspect-title" onCancel={e=>{e.preventDefault();onCancel();}}>
    <div className="dialog-title"><h2 id="reference-inspect-title">Check reference prompts</h2><button className="icon" aria-label="Close" onClick={onCancel}><X/></button></div>
    {work&&<Progress label="Preparing the exact generation request"/>}
    {error&&<p role="alert" className="error">{error}</p>}
    {plan&&<>
      <ul className="ai-confirm-list"><li>{plan.images} reference {plan.images===1?'image':'images'}. Existing drafts and approved references are kept.</li>
        <li>{localImageEstimate(plan.images,plan.estimateSeconds)}</li><li>{localImageUsage}</li><li>{localImageWork}</li></ul>
      {plan.items.map(item=><fieldset className="form" key={item.requirementId} disabled={work}>
        <legend>{item.name}</legend>
        <small>{item.checkpoint} · {item.width}×{item.height} · {item.steps} steps · CFG {item.cfg} · {item.sampler} / {item.scheduler}. No conditioning image: text only.</small>
        {item.warnings?.map(w=><small className="warn-text" key={w}>{w}</small>)}
        <label>Positive prompt<textarea rows={5} maxLength={4000} value={edits[item.requirementId]?.positive??item.positive} onChange={e=>edit(item.requirementId,'positive',e.target.value)}/></label>
        <label>Negative prompt<textarea rows={3} maxLength={4000} value={edits[item.requirementId]?.negative??item.negative} onChange={e=>edit(item.requirementId,'negative',e.target.value)}/></label>
        <label>Seed<input type="number" min={0} max={4294967295} value={String(edits[item.requirementId]?.seed??item.seed)} onChange={e=>edit(item.requirementId,'seed',e.target.value===''?'':Number(e.target.value))}/></label>
      </fieldset>)}
      {Object.values(corrections??{}).some(c=>c.steps!==undefined)&&<p className="muted">Model, size and sampling settings are reused from the chosen candidate.</p>}
      <p className="muted">Corrections apply to this generation only and leave the saved identity and its approval unchanged.</p>
    </>}
    {plan&&!current&&!work&&<p role="status">Changed since inspection. Update the inspection before generating.</p>}
    <div className="inline ai-confirm-actions"><button autoFocus type="button" onClick={onCancel}>Cancel</button>
      {!current&&<button type="button" disabled={work} onClick={()=>void inspect(edits)}>Update inspection</button>}
      <button type="button" className="primary" disabled={!current||work||!plan} onClick={()=>{if(plan)onGenerate(plan.inspectionId);}}>Confirm generation</button></div>
  </dialog>;
}
