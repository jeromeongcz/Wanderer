import {creativeTextSafetyMax} from '../shared/creative-text.ts';
import {motionTypes} from '../shared/motion-intent.ts';
import { AiMark, ComputeConfirmDialog } from './ai-confirm.tsx';
import {canProposeSequenceRepair} from '../shared/production-capabilities.ts';
import { Images, Layers, Wrench } from 'lucide-react';
import {useState,type ReactNode} from 'react';
import { newSequence, plannedFrames, trimSequence, sequenceKinds, sequenceMethods, visualStateDescription, visualChangeMagnitudes, staticVisualState, visualStateId, stateDirectionAt, editVisualState, stateProgression, fullFrameDescriptionMax, fullFramePoseLineMax } from '../shared/sequences.ts';
import type { Sequence } from '../shared/sequences.ts';
import type { ActionCompatibility, StructuredAction } from '../shared/actions.ts';
import { actionPlanningStatus } from '../shared/actions.ts';
import type { RefineTarget } from './creative-story-v2.tsx';

const poseLines=(value:string)=>value.split('\n').map(s=>s.trim()).filter(Boolean);
const actionFor=(s:Sequence):StructuredAction=>{
  const category:StructuredAction['category']=['character','expression','face','mouth'].includes(s.kind)?'character':['object'].includes(s.kind)?'object':['narration','dialogue','music','ambience','sound'].includes(s.kind)?'audio':s.kind==='camera'?'camera':'environment';
  const channel:StructuredAction['channel']=category==='character'?'body':category==='object'?'object':category==='camera'?'camera':category==='audio'?(s.kind==='dialogue'?'dialogue':s.kind==='narration'?'narration':'audio'):'environment';
  return {id:crypto.randomUUID(),name:'New action',category,subjectId:s.subjectId,channel,timing:{type:'interval',start:0,end:Math.min(1,Math.max(.001,(s.end-s.start)*s.speed))},objective:'',description:'',initialState:'Initial pose',progression:[],finalState:'Final pose',direction:'',speed:1,intensity:50,transition:{duration:0,easing:'linear'},hold:false,productionMethod:s.method,keyStates:[],visualStates:s.method==='frames'?[{id:crypto.randomUUID(),at:0,description:'Initial pose',prompt:''},{id:crypto.randomUUID(),at:Math.min(1,Math.max(.001,(s.end-s.start)*s.speed)),description:'Final pose',prompt:''}]:[],guidance:{positive:'',negative:'',framing:'',perspective:s.perspective,lighting:'',transparency:'',generationBackground:'',alignment:''},dependencies:{previous:[],next:[],concurrent:[],requires:[],conflicts:[]},details:{} as StructuredAction['details']};
};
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

export function SequencePlan({seconds,items,subjects,change,quality,refine,sceneId,shotId,compatibility=[],repair,repairDisabled,repairResults,resultsDisabled,movement}:{movement?:ReactNode;repairResults?:(opener:HTMLElement)=>void;resultsDisabled?:boolean;repair?:(opener:HTMLElement)=>void;repairDisabled?:boolean;quality:string;seconds:number;items:Sequence[];subjects:{id:string;name:string}[];change:(items:Sequence[])=>void;refine?:(t:RefineTarget)=>void;sceneId:string;shotId:string;compatibility?:ActionCompatibility[]}){
  const [selected,setSelected]=useState('');
  const [selectedAction,setSelectedAction]=useState('');
  const [removing,setRemoving]=useState('');
  const [actionInstruction,setActionInstruction]=useState('');
  const patch=(id:string,p:Partial<Sequence>)=>change(items.map(s=>s.id===id?{...s,...p}:s));
  const images=(n:number)=>`${n} image${n===1?'':'s'}`;
  const actionCount=items.reduce((sum,s)=>sum+(s.actions?.length??0),0);
  const stateCount=items.reduce((sum,s)=>sum+(s.actions??[]).reduce((n,a)=>n+(a.visualStates?.length??0),0),0);
  const imageCount=(s:Sequence)=>s.method==='frames'&&s.actions?.some(a=>a.productionMethod==='frames'&&a.visualStates?.length)
    ?s.actions.reduce((sum,a)=>sum+(a.productionMethod==='frames'?a.visualStates?.length??0:0),0)
    :plannedFrames(s,quality).count;
  const fullFrames=items.filter(s=>s.fullFrame&&s.kind==='background'&&['static','frames'].includes(s.method));
  const audio=items.filter(s=>s.method==='audio');
  const visualCount=fullFrames.reduce((n,s)=>n+(s.method==='static'?1:s.poses.length),0);
  const total=items.reduce((sum,s)=>sum+imageCount(s),0);
  const actionRows=items.flatMap(sequence=>(sequence.actions??[]).map(action=>({sequence,action})));
  const currentAction=actionRows.some(row=>row.action.id===selectedAction)?selectedAction:actionRows[0]?.action.id;
  const chooseAction=(sequenceId:string,actionId:string)=>{setSelected(sequenceId);setSelectedAction(actionId);};
  const addAction=()=>{
    const sequence=items.find(s=>s.id===selected&&actionPlanningStatus(s)!=='unsupported-version')??items.find(s=>actionPlanningStatus(s)!=='unsupported-version');
    if(!sequence)return;
    const action=actionFor(sequence);
    patch(sequence.id,{actionSchemaVersion:1,actions:[...(sequence.actions??[]),action],...(sequence.loop?{actionCycle:sequence.actionCycle??{duration:Math.min(1,sequence.end-sequence.start),phase:0,finalBehavior:'truncate' as const}}:{})});
    chooseAction(sequence.id,action.id);
  };
  const advanced=<>
    <div className="action-tabs-head"><strong>Actions in this shot</strong><button type="button" disabled={!items.some(s=>actionPlanningStatus(s)!=='unsupported-version')} onClick={addAction}>Add action</button></div>
    {actionRows.length?<div className="action-tabs" role="tablist" aria-label="Actions in this shot">{actionRows.map(({sequence,action},i)=>{
      const timing=action.timing.type==='interval'?`${action.timing.start}–${action.timing.end}s`:`${action.timing.at}s`;
      return <button type="button" key={action.id} id={`action-tab-${shotId}-${action.id}`} role="tab" aria-controls={`action-panel-${shotId}-${action.id}`} aria-selected={action.id===currentAction} tabIndex={action.id===currentAction?0:-1}
        onClick={()=>chooseAction(sequence.id,action.id)} onKeyDown={e=>{
          const next=e.key==='Home'?0:e.key==='End'?actionRows.length-1:e.key==='ArrowRight'?(i+1)%actionRows.length:e.key==='ArrowLeft'?(i-1+actionRows.length)%actionRows.length:-1;
          if(next<0)return;e.preventDefault();chooseAction(actionRows[next]!.sequence.id,actionRows[next]!.action.id);(e.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[next] as HTMLElement)?.focus();
        }}><strong>{action.name||`Action ${i+1}`}</strong><small>{sequence.name||sequence.kind} · {timing} · {action.productionMethod}</small><small>{action.visualStates?.length??0} visual states</small></button>;
    })}</div>:<p className="muted">No separate technical actions. Full-frame visual states do not require them.</p>}
    {items.length===0?<p className="muted">Add a sequence to plan a subject, background, or effect for this shot.</p>:<details className="soft-details"><summary><Layers size={15}/> Production tracks · {items.length}</summary><div className="action-plan-overview">{items.map(s=><div className="action-plan-overview-item" key={s.id}>
      <div><strong>{s.name||'Untitled sequence'}</strong><small>{s.kind} · {s.start}–{s.end}s</small></div>
      <div className="action-plan-overview-actions">{s.actions?.length?s.actions.map(a=><span key={a.id}>{a.name} <small>· {a.visualStates?.length??0} states · {a.productionMethod}</small></span>):<small>{s.fullFrame?(s.method==='static'?'Still composition':s.poses.length+' visual states'):s.method==='audio'?'Timed audio cue':'No separate technical actions'}</small>}</div>
      <button type="button" onClick={()=>setSelected(s.id)}>Edit sequence</button>
    </div>)}</div></details>}
    <details className="soft-details"><summary><Layers size={15}/> Timing and tracks</summary><p>Sequences on different tracks can play together. Times are relative to this shot.</p>
    <div aria-label="Planning timeline" className="form">
      {[...new Set(items.map(s=>s.track))].map(track=><div key={track}>
        <strong>{track||'Untitled track'}</strong>
        <div style={{position:'relative',minHeight:'2.5rem',borderBottom:'1px solid currentColor'}}>
          {items.filter(s=>s.track===track).map(s=><button key={s.id} type="button" aria-pressed={selected===s.id}
            title={s.name+' · '+s.start+'s to '+s.end+'s'} aria-label={s.name+' from '+s.start+' to '+s.end+' seconds'}
            style={{position:'absolute',left:Math.max(0,Math.min(98,100*s.start/seconds))+'%',width:Math.max(2,100*(s.end-s.start)/seconds)+'%',overflow:'hidden',whiteSpace:'nowrap'}}
            onClick={()=>setSelected(s.id)}>{s.name||'Untitled sequence'}{s.actions?.map(action=>{
              const duration=Math.max(.001,(s.end-s.start)*s.speed),timing=action.timing;
              const left=timing.type==='interval'?Math.max(0,Math.min(100,100*timing.start/duration)):Math.max(0,Math.min(98,100*timing.at/duration));
              const width=timing.type==='interval'?Math.max(1,Math.min(100-left,100*(timing.end-timing.start)/duration)):1;
              return <span key={action.id} title={action.name} aria-hidden="true" style={{position:'absolute',bottom:0,left:left+'%',width:width+'%',height:3,background:'currentColor',opacity:.65}}/>;
            })}</button>)}
        </div>
      </div>)}
      <small>0s to {seconds}s. Select a clip, then adjust its start and end below.</small>
    </div></details>
    {items.map(s=>{const plan=plannedFrames(s,quality),actionStatus=actionPlanningStatus(s),count=imageCount(s);return <details className="soft-details action-plan-editor" key={s.id} open={selected===s.id||s.actions?.some(a=>a.id===currentAction)}><summary><span>Edit {s.name||'Untitled sequence'}</span><span className={'image-count'+(count?'':' none')}><Images size={12}/> {count?images(count):'No images'}</span></summary>
      <p className="frame-note" role="status"><strong>{count?images(count)+' planned.':'No generated image requirements.'}</strong> {count&&s.actions?.some(a=>a.visualStates?.length)?'Each frame action uses its ordered states.':plan.why}</p>
      {(s.method==='rig'||s.method==='layered'||s.actions?.some(a=>a.productionMethod==='rig'||a.productionMethod==='layered'))&&<div className="inline ready-issue-actions"><p className="warn-text" role="status">Rigged and layered production need a supported capability before this sequence can generate artwork or play.</p>{repair&&canProposeSequenceRepair(s)&&<button type="button" disabled={repairDisabled} onClick={e=>repair(e.currentTarget)}><Wrench size={14}/> Repair</button>}{repairResults&&canProposeSequenceRepair(s)&&<button type="button" disabled={resultsDisabled} onClick={e=>repairResults(e.currentTarget)}>Repair results</button>}</div>}
      {compatibility.filter(x=>x.firstSequenceId===s.id||x.secondSequenceId===s.id).map(x=><p className="frame-note" role="status" key={x.firstActionId+x.secondActionId}>Movement compatibility: {x.status.replaceAll('-',' ')}. Tracks do not establish composition compatibility.</p>)}
      <div className="direction-grid">
        <label>Name<input value={s.name} maxLength={100} onChange={e=>patch(s.id,{name:e.target.value})}/></label>
        <label>Category<select value={s.kind} onChange={e=>patch(s.id,{kind:e.target.value as Sequence['kind'],subjectId:''})}>{sequenceKinds.map(x=><option key={x}>{x}</option>)}</select></label>
        <label>Track<input value={s.track} maxLength={60} onChange={e=>patch(s.id,{track:e.target.value})}/></label>
        <label>Subject<select value={s.subjectId} onChange={e=>patch(s.id,{subjectId:e.target.value})}><option value="">None</option>{subjects.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Method<select value={s.method} onChange={e=>patch(s.id,{method:e.target.value as Sequence['method'],...(e.target.value!==s.method?{stateDirections:undefined,visualStateIds:undefined}:{})})}>{sequenceMethods.map(x=><option key={x}>{x}</option>)}</select></label>
        {([['start','Start (s)',0,seconds,.05],['end','End (s)',0,seconds,.05],['speed','Playback speed',.1,8,.1],['frameHint','Suggested images',0,24,1]] as const).map(([key,label,min,max,step])=>
          <label key={key}>{label}<input type="number" min={min} max={max} step={step} value={s[key]} onChange={e=>patch(s.id,{[key]:Number(e.target.value)})}/></label>)}
        {([['description','Description',500],['action','Action',160],['perspective','Perspective',160],['positive','Visual guidance',650],['negative','Avoid',400],['continuity','Continuity',400],['reuseKey','Reuse key',80]] as const).map(([k,label,max])=>
          <label key={k}>{label}<textarea rows={2} maxLength={s.fullFrame&&(k==='description'||k==='continuity')?creativeTextSafetyMax:max} value={s[k]} onChange={e=>patch(s.id,{[k]:e.target.value})}/></label>)}
        {!fullFrames.includes(s)&&<PoseList poses={s.poses} change={poses=>patch(s.id,{poses,...(s.stateDirections&&s.method!=='static'?{stateDirections:s.stateDirections.filter(d=>poses.some(p=>visualStateDescription(p)===d.state))}:{})})}/>}

      {!!s.actions?.length&&<details className="soft-details" open={s.actions.some(a=>a.id===currentAction)}><summary>Structured action phases · {s.actions.length}</summary><label>Action refinement instruction<input maxLength={500} value={actionInstruction} onChange={e=>setActionInstruction(e.target.value)} placeholder="Optional focused change"/></label>{s.actions.map((a:StructuredAction,i:number)=>a.id===currentAction?<fieldset className="form" key={a.id} id={`action-panel-${shotId}-${a.id}`} role="tabpanel" aria-labelledby={`action-tab-${shotId}-${a.id}`}><legend>{i+1}. {a.name} · {a.channel}</legend>
        <div className="direction-grid"><label>Action name<input value={a.name} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,name:e.target.value}:x)})}/></label>
          <label>Motion type<select value={a.motionType??''} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,motionType:(e.target.value||undefined) as StructuredAction['motionType']}:x)})}>
            <option value="">Not classified</option>{motionTypes.map(x=><option key={x}>{x}</option>)}</select></label>
          <label>Movement description<textarea value={a.description} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,description:e.target.value}:x)})}/></label>
          <label>Initial state<input value={a.initialState} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,initialState:e.target.value}:x)})}/></label>
          <label>Final state<input value={a.finalState} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,finalState:e.target.value}:x)})}/></label>
          {a.timing.type==='interval'&&<><label>Start in sequence (s)<input type="number" step=".001" value={a.timing.start} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i&&x.timing.type==='interval'?{...x,timing:{...x.timing,start:Number(e.target.value)}}:x)})}/></label>
            <label>End in sequence (s)<input type="number" step=".001" value={a.timing.end} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i&&x.timing.type==='interval'?{...x,timing:{...x.timing,end:Number(e.target.value)}}:x)})}/></label></>}
          <label>Production method<select value={a.productionMethod} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,productionMethod:e.target.value as StructuredAction['productionMethod']}:x)})}>{['static','frames','procedural','layered','rig','audio','unsupported'].map(x=><option key={x}>{x}</option>)}</select></label>
          <label>Positive visual guidance<textarea value={a.guidance.positive} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,guidance:{...x.guidance,positive:e.target.value}}:x)})}/></label>
          <label>Negative visual guidance<textarea value={a.guidance.negative} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,guidance:{...x.guidance,negative:e.target.value}}:x)})}/></label>
          <label>Transparency<select value={a.guidance.transparency} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,guidance:{...x.guidance,transparency:e.target.value as StructuredAction['guidance']['transparency']}}:x)})}>{['','opaque','transparent','partial','native-alpha','procedural'].map(x=><option key={x} value={x}>{x||'Automatic'}</option>)}</select></label>
          <label>Generation background<input value={a.guidance.generationBackground} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,guidance:{...x.guidance,generationBackground:e.target.value}}:x)})}/></label>
          <label>Alignment / anchor<input value={a.guidance.alignment} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,guidance:{...x.guidance,alignment:e.target.value}}:x)})}/></label>
        </div>{a.progression.length>0&&<ul>{a.progression.map((p,j)=><li key={j}>{p.at}s · {p.state}{p.note?` — ${p.note}`:''}</li>)}</ul>}
        <strong>Planned visual states · {a.visualStates?.length??0}</strong>
        {(a.visualStates??[]).map((state,stateIndex)=><div className="direction-grid" key={state.id}>
          <label>Time in action (s)<input type="number" min="0" step=".001" value={state.at} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,visualStates:x.visualStates!.map((v,k)=>k===stateIndex?{...v,at:Number(e.target.value)}:v)}:x)})}/></label>
          <label>Visual state<textarea value={state.description} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,visualStates:x.visualStates!.map((v,k)=>k===stateIndex?{...v,description:e.target.value}:v)}:x)})}/></label>
          <label>Image prompt<textarea value={state.prompt} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,visualStates:x.visualStates!.map((v,k)=>k===stateIndex?{...v,prompt:e.target.value}:v)}:x)})}/></label>
          {['character','object'].includes(a.category)&&<>
            <label><input type="checkbox" checked={!!state.anchor} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,visualStates:x.visualStates!.map((v,k)=>k===stateIndex?{...v,anchor:e.target.checked?{x:.5,y:.88}:undefined}:v)}:x)})}/> Set placement for this pose</label>
            {state.anchor&&(['x','y','contactX','contactY'] as const).map(axis=><label key={axis}>{{x:'Tread position X',y:'Tread position Y',contactX:'Source foot X',contactY:'Source foot Y'}[axis]} (0–1)<input type="number" min="0" max="1" step=".01" value={state.anchor?.[axis]??''} onChange={e=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,visualStates:x.visualStates!.map((v,k)=>k===stateIndex?{...v,anchor:{...v.anchor!,[axis]:e.target.value===''?v.anchor?.[axis]:Number(e.target.value)}}:v)}:x)})}/></label>)}
          </>}
          <button type="button" disabled={stateIndex===0} onClick={()=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,visualStates:x.visualStates!.map((v,k)=>k===stateIndex-1?{...state,at:v.at}:k===stateIndex?{...x.visualStates![stateIndex-1]!,at:state.at}:v)}:x)})}>Move earlier</button>
          <button type="button" disabled={a.productionMethod==='frames'&&(a.visualStates?.length??0)<=2} onClick={()=>patch(s.id,{actions:s.actions!.map((x,j)=>j===i?{...x,visualStates:x.visualStates!.filter(v=>v.id!==state.id)}:x)})}>Remove state</button>
        </div>)}
        <button type="button" onClick={()=>patch(s.id,{actions:s.actions!.map((x,j)=>{
          if(j!==i)return x;
          const states=x.visualStates??[],last=states.at(-1),previous=states.at(-2);
          const at=last&&previous?(last.at+previous.at)/2:0;
          return {...x,visualStates:[...states.slice(0,-1),{id:crypto.randomUUID(),at,description:'New visual state',prompt:''},...states.slice(-1)]};
        })})}>Add visual state</button>
        <small>Depends on: {[...a.dependencies.requires,...a.dependencies.previous].join(', ')||'none'} · concurrent: {a.dependencies.concurrent.join(', ')||'none'}</small>
        <button type="button" disabled={i===0} onClick={()=>patch(s.id,{actions:s.actions!.map((item,j)=>j===i-1?a:j===i?s.actions![i-1]!:item)})}>Move action earlier</button>
        <button type="button" onClick={()=>patch(s.id,{actions:s.actions!.filter((_,j)=>j!==i)})}>Remove action</button>{refine&&<button type="button" onClick={()=>refine({type:'action',sceneId,shotId,sequenceId:s.id,actionId:a.id,instruction:actionInstruction})}><AiMark/>Refine this action with AI</button>}</fieldset>:null)}</details>}
      {actionStatus==='unsupported-version'&&<p role="status">These actions use an unsupported schema version and are preserved without interpretation.</p>}
      <button type="button" disabled={actionStatus==='unsupported-version'} onClick={()=>{const action=actionFor(s);patch(s.id,{actionSchemaVersion:1,actions:[...(s.actions??[]),action],...(s.loop?{actionCycle:s.actionCycle??{duration:Math.min(1,s.end-s.start),phase:0,finalBehavior:'truncate' as const}}:{})});chooseAction(s.id,action.id);}}>Add structured action</button>
        {([['loop','Loop'],['hold','Hold last state'],['alpha','Transparent artwork']] as const).map(([k,label])=><label key={k}><input type="checkbox" checked={s[k]} onChange={e=>{
          const value=e.target.checked,next={...s,[k]:value};if(k==='loop'){if(value&&s.actions?.length)next.actionCycle=s.actionCycle??{duration:Math.min(1,s.end-s.start),phase:0,finalBehavior:'truncate'};else if(!value)delete next.actionCycle;}change(items.map(x=>x.id===s.id?next:x));
        }}/>{label}</label>)}
      </div>
      {s.loop&&Boolean(s.actions?.length)&&<div className="direction-grid"><label>Authored cycle duration (s)<input type="number" min=".001" step=".001" value={s.actionCycle?.duration??1} onChange={e=>patch(s.id,{actionCycle:{duration:Number(e.target.value),phase:s.actionCycle?.phase??0,finalBehavior:s.actionCycle?.finalBehavior??'truncate'}})}/></label>
        <label>Initial cycle phase (s)<input type="number" min="0" step=".001" value={s.actionCycle?.phase??0} onChange={e=>patch(s.id,{actionCycle:{duration:s.actionCycle?.duration??1,phase:Number(e.target.value),finalBehavior:s.actionCycle?.finalBehavior??'truncate'}})}/></label>
        <label>Final-cycle behavior<select value={s.actionCycle?.finalBehavior??'truncate'} onChange={e=>patch(s.id,{actionCycle:{duration:s.actionCycle?.duration??1,phase:s.actionCycle?.phase??0,finalBehavior:e.target.value as NonNullable<Sequence['actionCycle']>['finalBehavior']}})}>{['truncate','exit','continue'].map(x=><option key={x}>{x}</option>)}</select></label></div>}
      <button type="button" disabled={items.length>=32||s.end<=s.start} onClick={()=>{const a=(s.start+s.end)/2;change(items.flatMap(x=>x===s?[trimSequence(s,s.start,a),{...trimSequence(s,a,s.end),id:crypto.randomUUID()}]:[x]));}}>Split timing</button>
      <button type="button" disabled={items.indexOf(s)===0} onClick={()=>change(items.map((item,index)=>index===items.indexOf(s)-1?s:index===items.indexOf(s)?items[index-1]!:item))}>Move sequence earlier</button>
      <button type="button" disabled={items.length>=32||!s.track.trim()} onClick={()=>change([...items,{...s,id:crypto.randomUUID(),track:(s.track.slice(0,49)+'-'+crypto.randomUUID().slice(0,8))}])}>Duplicate on another track</button>
      <button type="button" onClick={()=>setRemoving(s.id)}>Remove sequence</button>
      {removing===s.id&&<ComputeConfirmDialog title="Remove this sequence from the plan?" confirm="Remove sequence" lines={[`“${s.name||'Untitled sequence'}” is removed from this shot.`,'Images already generated are kept. Undo draft edit brings the sequence back until you save.']}
        onCancel={()=>setRemoving('')} onConfirm={()=>{setRemoving('');change(items.filter(x=>x.id!==s.id));}}/>}
    </details>;})}
    <button type="button" disabled={items.length>=32} onClick={()=>change([...items,newSequence(seconds)])}>Add sequence</button>
  </>;
  return <section className="action-plan" aria-label="Shot production plan">
    <header className="action-plan-head"><div><h4>What happens in this shot</h4><p>{fullFrames.length?`${visualCount} complete visual states · ${audio.length} audio cues${actionCount?` · ${actionCount} technical actions`:``}`:`${items.length} sequences · ${actionCount} actions · ${stateCount} action states`}</p></div>{total>0&&<span className="image-count"><Images size={12}/> {images(total)} planned</span>}</header>

    {fullFrames.length>0&&<div className="form" aria-label="Full-frame visual progression">
      <h4>Visual state progression · {visualCount}</h4>
      <p className="muted">Each state describes the complete visible shot. Images are generated later in Visuals &amp; Animation.</p>
      {fullFrames.map(s=><section key={s.id} className="panel form">
        <div className="line"><strong>{s.method==='static'?'Still composition':'Animated composition'}</strong><small>{s.start}–{s.end}s · {images(imageCount(s))} planned</small></div>
        {s.method==='static'?<label>Complete composition<textarea rows={3} maxLength={fullFrameDescriptionMax} value={s.description} onChange={e=>patch(s.id,{description:e.target.value})}/></label>:<>
          {stateProgression(s).map((state,i)=><div className="soft-details form" key={state.stateId}>
            <strong>State {i+1} · {state.role} · {Number(state.at.toFixed(3))}s</strong>
            {s.poses.every(p=>/^\s*\d+(?:\.\d+)?\s*s?\s*[-:—]/.test(p))&&<label>State {i+1} time (s)<input type="number" step=".001" min={i===0?s.start:0} max={s.end-.001} disabled={i===0} value={state.at} onChange={e=>{if(e.target.value!==''&&Number.isFinite(Number(e.target.value)))patch(s.id,editVisualState(s,i,Number(e.target.value)+'s: '+state.state));}}/></label>}
            <small>{stateDirectionAt(s,i)?.visibleSubjectIds===undefined?'Visible identities inherited':(stateDirectionAt(s,i)?.visibleSubjectIds??[]).map(id=>subjects.find(x=>x.id===id)?.name??id).join(', ')||'No visible identities specified'}</small>
            <label>Visual state {i+1}<textarea rows={2} maxLength={fullFramePoseLineMax} value={s.poses[i]} onChange={e=>patch(s.id,editVisualState(s,i,e.target.value))}/><small>{visualStateDescription(s.poses[i]??'').length}/{fullFrameDescriptionMax} description characters (excluding timestamp){visualStateDescription(s.poses[i]??'').length>fullFrameDescriptionMax?' — shorten before saving.':''}</small></label>
            <button type="button" disabled={s.poses.length<=2} onClick={()=>patch(s.id,editVisualState(s,i,null))}>Remove state {i+1}</button>
          </div>)}
          <button type="button" disabled={s.poses.length>=24||s.end-(stateProgression(s).at(-1)?.at??s.start)<.002} title={s.poses.length>=24?'A shot supports at most 24 authored states.':s.end-(stateProgression(s).at(-1)?.at??s.start)<.002?'Adjust the final timestamp to leave room for another state.':undefined} onClick={()=>{const last=stateProgression(s).at(-1)?.at??s.start;const at=Math.round((last+s.end)/2*1000)/1000;if(at>last&&at<s.end)patch(s.id,editVisualState(s,s.poses.length,at+'s - New visual state'));}}>Add visual state</button>
        </>}
        {s.fullFrame&&['static','frames'].includes(s.method)&&<details className="soft-details"><summary>State-specific appearance and continuity</summary><p className="muted">Write complete visual states in order. Repeated appearances are allowed at different times; edit each occurrence separately. Specify what changes and what stays unchanged. These directions control artwork generation, not which creative movements are allowed.</p>{(s.method==='static'?[staticVisualState]:s.poses).map((pose,i)=>{const state=visualStateDescription(pose),stateId=visualStateId(s,i),direction=stateDirectionAt(s,i);const edit=(change:Partial<NonNullable<Sequence['stateDirections']>[number]>)=>patch(s.id,{visualStateIds:(s.method==='static'?[staticVisualState]:s.poses).map((_,j)=>visualStateId(s,j)),stateDirections:[...(s.stateDirections??[]).filter(d=>d.stateId?d.stateId!==stateId:d.state!==state),{state,change:direction?.change??'unknown',preserve:direction?.preserve??'',...direction,stateId,manualOverride:true,...change}]});return <div key={stateId} className="soft-details"><strong>{s.method==='static'?'Static':i===0?'Initial':i===s.poses.length-1?'Final':'Intermediate'} state {i+1}</strong><p>{pose}</p>{direction?.manualOverride&&<div className="inline"><small>Manual directions are protected from AI replacement.</small><button type="button" onClick={()=>edit({manualOverride:false})}>Allow AI to revise these directions</button></div>}<label>Change from preceding state<select value={direction?.change??'unknown'} disabled={i===0} onChange={e=>edit({change:e.target.value as typeof visualChangeMagnitudes[number]})}><option value="unknown">Unknown — allow meaningful change</option><option value="subtle">Subtle adjustment</option><option value="structural">Significant physical change</option><option value="new-composition">New composition</option></select></label><label>Preserve in this state<textarea rows={2} maxLength={creativeTextSafetyMax} value={direction?.preserve??''} onChange={e=>edit({preserve:e.target.value})}/></label><label className="checkline"><input type="checkbox" checked={direction?.visibleSubjectIds!==undefined} onChange={e=>edit({visibleSubjectIds:e.target.checked?subjects.map(x=>x.id):undefined})}/>Specify visible identities for this state</label>{direction?.visibleSubjectIds!==undefined&&<fieldset className="form"><legend>Visible identities</legend>{subjects.map(subject=><label key={subject.id} className="checkline"><input type="checkbox" checked={direction.visibleSubjectIds!.includes(subject.id)} onChange={e=>edit({visibleSubjectIds:e.target.checked?[...direction.visibleSubjectIds!,subject.id]:direction.visibleSubjectIds!.filter(id=>id!==subject.id),...(!e.target.checked?{subjectStates:direction.subjectStates?.filter(x=>x.identityId!==subject.id),...(direction.primaryConditioningId===subject.id?{primaryConditioningId:undefined}:{})}:{})})}/>{subject.name}</label>)}</fieldset>}<label>Primary conditioning identity<select value={direction?.primaryConditioningId??''} onChange={e=>edit({primaryConditioningId:e.target.value||undefined})}><option value="">Automatic</option>{subjects.filter(x=>!direction?.visibleSubjectIds||direction.visibleSubjectIds.includes(x.id)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><details><summary>Individual subject appearance and pose</summary><p className="muted">Override only what changes. Empty enabled fields remove inherited values.</p>{subjects.filter(x=>!direction?.visibleSubjectIds||direction.visibleSubjectIds.includes(x.id)).map(subject=>{const current=direction?.subjectStates?.find(x=>x.identityId===subject.id);const update=(key:'appearance'|'clothing'|'pose'|'placement'|'expression',value:string|undefined)=>{const next={...current,identityId:subject.id,[key]:value};edit({subjectStates:[...(direction?.subjectStates??[]).filter(x=>x.identityId!==subject.id),...(Object.keys(next).some(k=>k!=='identityId'&&next[k as keyof typeof next]!==undefined)?[next]:[])]});};return <fieldset key={subject.id} className="form"><legend>{subject.name}</legend>{(['appearance','clothing','pose','placement','expression'] as const).map(key=><div key={key}><label className="checkline"><input type="checkbox" checked={current?.[key]!==undefined} onChange={e=>update(key,e.target.checked?'':undefined)}/>Override {key}</label>{current?.[key]!==undefined&&<textarea aria-label={subject.name+' '+key} rows={2} maxLength={creativeTextSafetyMax} value={current[key]} onChange={e=>update(key,e.target.value)}/>}</div>)}</fieldset>;})}</details>{(['focus','placement','framing','expression','changes'] as const).map(key=><label key={key}>{({focus:'Visual focus',placement:'Subject placement',framing:'State framing / camera',expression:'Expression',changes:'Elements that visibly change'})[key]}<textarea rows={2} maxLength={creativeTextSafetyMax} value={direction?.[key]??''} onChange={e=>edit({[key]:e.target.value})}/></label>)}{(['shotDescription','composition','foreground','midground','background','lighting','atmosphere','perspective','cameraDirection','continuity'] as const).map(key=><div key={key}><label className="checkline"><input type="checkbox" checked={direction?.[key]!==undefined} onChange={e=>edit({[key]:e.target.checked?'':undefined})}/>Override {key} for this state</label>{direction?.[key]!==undefined&&<textarea aria-label={'State '+key} rows={2} maxLength={creativeTextSafetyMax} value={direction[key]} onChange={e=>edit({[key]:e.target.value})} placeholder="Empty removes the inherited instruction"/>}</div>)}<label className="checkline"><input type="checkbox" checked={direction?.visibleText!==undefined} onChange={e=>edit({visibleText:e.target.checked?'':undefined})}/>Override visible text for this state</label>{direction?.visibleText!==undefined&&<label>Required visible text<textarea rows={2} maxLength={creativeTextSafetyMax} value={direction.visibleText} onChange={e=>edit({visibleText:e.target.value})}/></label>}</div>})}</details>}
      </section>)}
    </div>}
    {movement}
    {audio.length>0&&<section className="form" aria-label="Audio and dialogue"><h4>Audio &amp; dialogue</h4>{audio.map(s=><div key={s.id} className="soft-details"><div className="line"><strong>{s.name||s.kind}</strong><small>{s.start}–{s.end}s</small></div><p>{s.description||'No audio direction yet'}</p></div>)}<small>Timed audio is linked to the approved script. Technical track edits are available below.</small></section>}
    {fullFrames.length>0?<details className="soft-details"><summary><Layers size={15}/> Advanced production tracks and structured actions</summary>{advanced}</details>:advanced}
  </section>;
}
