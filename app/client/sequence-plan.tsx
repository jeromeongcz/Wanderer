import { ComputeConfirmDialog } from './ai-confirm.tsx';
import { Images, Layers } from 'lucide-react';
import {useState} from 'react';
import { newSequence, plannedFrames, trimSequence, sequenceKinds, sequenceMethods } from '../shared/sequences.ts';
import type { Sequence } from '../shared/sequences.ts';

const poseLines=(value:string)=>value.split('\n').map(s=>s.trim()).filter(Boolean);
function PoseList({poses,change}:{poses:string[];change:(poses:string[])=>void}){
  const saved=poses.join('\n');
  const [input,setInput]=useState({base:saved,value:saved});
  // Preserve raw line breaks during typing without mirroring the parent into a delayed effect.
  // Undo, redo and reloaded drafts select the parent value immediately.
  const value=input.base===saved?input.value:saved;
  return <label>Ordered pose or state per line<textarea rows={4} value={value} onChange={e=>{
    const raw=e.target.value,parsed=poseLines(raw);
    setInput({base:parsed.join('\n'),value:raw});change(parsed);
  }}/></label>;
}

export function SequencePlan({seconds,items,subjects,change,quality}:{quality:string;seconds:number;items:Sequence[];subjects:{id:string;name:string}[];change:(items:Sequence[])=>void}){
  const [selected,setSelected]=useState('');
  const [removing,setRemoving]=useState('');
  const patch=(id:string,p:Partial<Sequence>)=>change(items.map(s=>s.id===id?{...s,...p}:s));
  const images=(n:number)=>`${n} image${n===1?'':'s'}`;
  const total=items.reduce((sum,s)=>sum+plannedFrames(s,quality).count,0);
  return <details className="soft-details"><summary><Layers size={15}/> <span>Sequences & timing · {items.length}</span>{items.length>0&&<span className="image-count"><Images size={12}/> {images(total)}</span>}</summary>
    <p>Sequences on different tracks can play together. Times are relative to this shot.</p>
    <div aria-label="Planning timeline" className="form">
      {[...new Set(items.map(s=>s.track))].map(track=><div key={track}>
        <strong>{track||'Untitled track'}</strong>
        <div style={{position:'relative',minHeight:'2.5rem',borderBottom:'1px solid currentColor'}}>
          {items.filter(s=>s.track===track).map(s=><button key={s.id} type="button" aria-pressed={selected===s.id}
            title={s.name+' · '+s.start+'s to '+s.end+'s'} aria-label={s.name+' from '+s.start+' to '+s.end+' seconds'}
            style={{position:'absolute',left:Math.max(0,Math.min(98,100*s.start/seconds))+'%',width:Math.max(2,100*(s.end-s.start)/seconds)+'%',overflow:'hidden',whiteSpace:'nowrap'}}
            onClick={()=>setSelected(s.id)}>{s.name||'Untitled sequence'}</button>)}
        </div>
      </div>)}
      <small>0s to {seconds}s. Select a clip, then adjust its start and end below.</small>
    </div>
    {items.map(s=>{const plan=plannedFrames(s,quality);return <details className="soft-details" key={s.id} open={selected===s.id}><summary><span>{s.name||'Untitled sequence'} · {s.kind}</span><span className={'image-count'+(plan.count?'':' none')}><Images size={12}/> {plan.count?images(plan.count):'No images'}</span></summary>
      <p className="frame-note" role="status"><strong>{plan.count?images(plan.count)+' will be planned.':'No new images.'}</strong> {plan.why}</p>
      <div className="direction-grid">
        <label>Name<input value={s.name} maxLength={100} onChange={e=>patch(s.id,{name:e.target.value})}/></label>
        <label>Category<select value={s.kind} onChange={e=>patch(s.id,{kind:e.target.value as Sequence['kind'],subjectId:''})}>{sequenceKinds.map(x=><option key={x}>{x}</option>)}</select></label>
        <label>Track<input value={s.track} maxLength={60} onChange={e=>patch(s.id,{track:e.target.value})}/></label>
        <label>Subject<select value={s.subjectId} onChange={e=>patch(s.id,{subjectId:e.target.value})}><option value="">None</option>{subjects.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Method<select value={s.method} onChange={e=>patch(s.id,{method:e.target.value as Sequence['method']})}>{sequenceMethods.map(x=><option key={x}>{x}</option>)}</select></label>
        {([['start','Start (s)',0,seconds,.05],['end','End (s)',0,seconds,.05],['speed','Playback speed',.1,8,.1],['frameHint','Suggested images',0,24,1]] as const).map(([key,label,min,max,step])=>
          <label key={key}>{label}<input type="number" min={min} max={max} step={step} value={s[key]} onChange={e=>patch(s.id,{[key]:Number(e.target.value)})}/></label>)}
        {([['description','Description',500],['action','Action',160],['perspective','Perspective',160],['positive','Visual guidance',650],['negative','Avoid',400],['continuity','Continuity',400],['reuseKey','Reuse key',80]] as const).map(([k,label,max])=>
          <label key={k}>{label}<textarea rows={2} maxLength={max} value={s[k]} onChange={e=>patch(s.id,{[k]:e.target.value})}/></label>)}
        <PoseList poses={s.poses} change={poses=>patch(s.id,{poses})}/>
        {([['loop','Loop'],['hold','Hold last state'],['alpha','Transparent artwork']] as const).map(([k,label])=><label key={k}><input type="checkbox" checked={s[k]} onChange={e=>patch(s.id,{[k]:e.target.checked})}/>{label}</label>)}
      </div>
      <button type="button" disabled={items.length>=32||s.end<=s.start} onClick={()=>{const a=(s.start+s.end)/2;change(items.flatMap(x=>x===s?[trimSequence(s,s.start,a),{...trimSequence(s,a,s.end),id:crypto.randomUUID()}]:[x]));}}>Split timing</button>
      <button type="button" disabled={items.length>=32||!s.track.trim()} onClick={()=>change([...items,{...s,id:crypto.randomUUID(),track:(s.track.slice(0,49)+'-'+crypto.randomUUID().slice(0,8))}])}>Duplicate on another track</button>
      <button type="button" onClick={()=>setRemoving(s.id)}>Remove sequence</button>
      {removing===s.id&&<ComputeConfirmDialog title="Remove this sequence from the plan?" confirm="Remove sequence" lines={[`“${s.name||'Untitled sequence'}” is removed from this shot.`,'Images already generated are kept. Undo draft edit brings the sequence back until you save.']}
        onCancel={()=>setRemoving('')} onConfirm={()=>{setRemoving('');change(items.filter(x=>x.id!==s.id));}}/>}
    </details>;})}
    <button type="button" disabled={items.length>=32} onClick={()=>change([...items,newSequence(seconds)])}>Add sequence</button>
  </details>;
}
