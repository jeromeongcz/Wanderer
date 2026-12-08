import {creativeTextSafetyMax} from '../shared/creative-text.ts';
import { AiMark } from './ai-confirm.tsx';
import {motionTypes} from '../shared/motion-intent.ts';
import {evaluateMotionAtExportRates,shotMotionSummary,motionSummaryLabel,missingMotionDirection} from '../shared/motion-coverage.ts';
import type {MotionIntent} from '../shared/motion-intent.ts';
import { cutSequences, plannedFrames } from '../shared/sequences.ts';
import { sceneSpeechSeconds, speechWarnings } from '../shared/speech-duration.ts';
import { SequencePlan } from './sequence-plan.tsx';
import { useEffect, useRef, useState } from 'react';
import { useRemembered } from './remember.ts';
import type { Draft, Shot } from '../shared/creative.ts';
import { artFields, assetKinds, cameraMoves, capabilities, motionFields, newId, newScene, newShot, resolvedStyle, scriptFields, shotFields, speakingSeconds, subjectActions, timedShots, wordCount } from '../shared/creative-v2.ts';
import type { DirectionFields, PlanScene, ShotSpec, SubjectMotion } from '../shared/creative-v2.ts';
import type { LibraryEntry } from '../shared/model.ts';
import { Box, Camera, ChevronDown, ChevronUp, Clock3, Copy, Layers, Move, Palette, Plus, Scissors, Sparkles, Trash2, OctagonAlert, Wrench } from 'lucide-react';
import { brokenLink } from '../shared/creative-review.ts';
import type { Issue } from '../shared/creative-review.ts';

type Edit=(next:Draft)=>void;
export type RefineTarget={type:'text';sceneId:string;start:number;end:number;instruction:string}|{type:'shot';sceneId:string;shotId:string;instruction:string}|{type:'action';sceneId:string;shotId:string;sequenceId:string;actionId:string;instruction:string}|{type:'identity';kind:'character'|'environment'|'object'|'style';id:string;instruction:string};
export function Fields({keys,value,onChange}:{keys:readonly string[];value:DirectionFields;onChange:(next:DirectionFields)=>void}){
  return <div className="direction-grid">{keys.map(k=><label key={k}>{k}<textarea rows={2} maxLength={800} value={value[k]??''}
    onChange={e=>{const next={...value};if(e.target.value)next[k]=e.target.value;else delete next[k];onChange(next);}}/>{k==='Ethnicity and race'&&<small>When specified, this is treated as character continuity. Leave blank rather than infer.</small>}</label>)}</div>;
}
export function Selection({options,value,onChange,label}:{options:{id:string;name:string}[];value:string[];onChange:(ids:string[])=>void;label:string}){
  return <fieldset className="pick-chips"><legend>{label}</legend>{options.length?options.map(x=><label key={x.id} className={'pick-chip'+(value.includes(x.id)?' on':'')}><input type="checkbox" checked={value.includes(x.id)}
    onChange={e=>onChange(e.target.checked?[...value,x.id]:value.filter(i=>i!==x.id))}/><span className="pick-avatar" aria-hidden="true">{x.name.trim().charAt(0).toUpperCase()}</span>{x.name}</label>):<small>No eligible entries yet.</small>}</fieldset>;
}
export const ReusePicker=({library,value,change,label='Approved library assets'}:{library:LibraryEntry[];value:string[];change:(ids:string[])=>void;label?:string})=>{
  const options=library.filter(x=>x.approved!=null&&x.mime.startsWith('image/'));
  return <div className="form"><label>{label}<select value="" onChange={e=>change([...new Set([...value,e.target.value])])}>
    <option value="" disabled>Choose an image</option>{options.filter(x=>!value.includes(x.id)).map(x=><option key={x.id} value={x.id}>{x.title} · {x.role}</option>)}</select></label>
    <div className="inline">{value.filter(id=>options.some(x=>x.id===id)||brokenLink(id,library)).map(id=><button type="button" key={id} onClick={()=>change(value.filter(x=>x!==id))}>Remove {options.find(x=>x.id===id)?.title??'unavailable asset'}</button>)}</div></div>;
};
function reorder<T>(rows:T[],i:number,j:number){if(i<0||j<0||i===j||i>=rows.length||j>=rows.length)return rows;const out=[...rows];const [x]=out.splice(i,1);out.splice(j,0,x!);return out;}
function Rank({index,count,move}:{index:number;count:number;move:(to:number)=>void}){
  return <><button type="button" className="tool-button" aria-label="Move earlier" title="Move earlier" disabled={index===0} onClick={()=>move(index-1)}><ChevronUp size={16}/></button>
    <button type="button" className="tool-button" aria-label="Move later" title="Move later" disabled={index===count-1} onClick={()=>move(index+1)}><ChevronDown size={16}/></button></>;
}
function drag(from:number,move:(to:number)=>void,ref:{current:number|null},readonly:boolean){
  return {draggable:!readonly,onDragStart:(e:React.DragEvent)=>{if((e.target as HTMLElement).closest('input,textarea,select,button')){e.preventDefault();return;}ref.current=from;e.dataTransfer.setData('text/plain',String(from));},
    onDragOver:(e:React.DragEvent)=>{if(!readonly&&ref.current!=null)e.preventDefault();},
    onDragEnd:()=>{ref.current=null;},onDrop:(e:React.DragEvent)=>{if(readonly||ref.current==null)return;e.preventDefault();const i=ref.current;ref.current=null;move(i);}};
}
function copyShot(q:ShotSpec):ShotSpec{
  const actionMap=new Map<string,string>();
  const sequences=cutSequences(q.sequences,0,q.seconds,true,actionMap);
  const sequenceMap=new Map<string,string>();let copied=0;
  for(const source of q.sequences??[])if(source.start<q.seconds&&source.end>0){
    const target=sequences?.[copied++];if(target)sequenceMap.set(source.id,target.id);
  }
  return {...structuredClone(q),id:newId(),sequences,motionIntents:q.motionIntents?.map(intent=>({...intent,id:newId(),
    actionIds:intent.actionIds.map(id=>actionMap.get(id)??id),sequenceIds:intent.sequenceIds?.map(id=>sequenceMap.get(id)??id)}))};
}
const cloneScene=(s:Shot,sequenceMode=false):Shot=>({...structuredClone(s),title:s.title.slice(0,92)+' (copy)',production:s.production?{...structuredClone(s.production),id:newId(),shots:s.production.shots.map(copyShot)}:newScene(s.seconds,sequenceMode)});

export function ScriptDetails({draft,change,disabled,dialogueOn,sequenceMode=false,refine}:{draft:Draft;change:Edit;disabled:boolean;dialogueOn:boolean;sequenceMode?:boolean;refine?:(t:RefineTarget)=>void}){
  const dragging=useRef<number|null>(null);
  const [selection,setSelection]=useState<{sceneId:string;start:number;end:number;text:string}|null>(null);
  const [instruction,setInstruction]=useState('');
  const [confirm,setConfirm]=useState<number|null>(null);
  const edit=(i:number,patch:Partial<Shot>)=>change({...draft,scenes:draft.scenes.map((s,j)=>j===i?{...s,...patch}:s)});
  const counts=draft.scenes.map(s=>[s.narration,...s.dialogue.map(l=>l.line)].join(' ')).join(' ');
  return <fieldset disabled={disabled} className="form">
    <legend>Script structure and scene editing</legend>
    <small>{wordCount(counts)} words · about {speakingSeconds(counts)}s spoken (145 words/minute)</small>
    {(()=>{const warnings=speechWarnings(draft.scenes);return warnings.length?<div className="speech-warnings" role="status" aria-live="polite">
      <strong>Speech duration warnings</strong>
      <small>These are estimates at 145 words per minute. Shorten the speech yourself or continue; approval is not blocked.</small>
      <ul>{warnings.map(w=><li key={w.index}>{w.title} — {w.speech}s estimated speech / {w.seconds}s scene — exceeds by {w.excess}s.</li>)}</ul>
    </div>:null;})()}
    <details className="soft-details"><summary>Story progression</summary><Fields keys={scriptFields} value={draft.script??{}} onChange={script=>change({...draft,script})}/></details>
    <div className="inline"><button type="button" disabled={draft.scenes.length>=24||!draft.environments.length} onClick={()=>change({...draft,scenes:[...draft.scenes,
      {title:'New scene',seconds:3,beat:'',narration:'',dialogue:[],characters:[],environment:draft.environments[0]!.name,shot:'',art:'',motion:'',transition:'Cut',audio:'',sourceIds:[],production:newScene(3,sequenceMode)}]})}>Add script scene</button></div>
    <ol className="script-cards">{draft.scenes.map((s,i)=>{
      const data=s.production;
      const planned=data?motionSummaryLabel(data.shots):null;
      const move=(from:number)=>change({...draft,scenes:reorder(draft.scenes,from,i)});
      return <li key={data?.id??i} className="script-card" {...drag(i,move,dragging,disabled)}>
        <div className="line"><strong>{i+1}. {s.title}</strong><small>{planned&&!draft.stagedPlanning?`${data!.shots.length} shots · ${planned} · `:''}{wordCount(s.narration)} narration words</small></div>
        {(()=>{const speech=sceneSpeechSeconds(s);return speech>s.seconds?<small className="warn-text" role="note">About {speech}s of speech in {s.seconds}s (estimate)</small>:null;})()}
        <div className="inline"><Rank index={i} count={draft.scenes.length} move={j=>change({...draft,scenes:reorder(draft.scenes,i,j)})}/>
          <button type="button" disabled={draft.scenes.length>=24} onClick={()=>change({...draft,scenes:[...draft.scenes.slice(0,i+1),cloneScene(s,sequenceMode),...draft.scenes.slice(i+1)]})}>Duplicate script scene</button>
          <button type="button" disabled={draft.scenes.length===1} onClick={()=>setConfirm(i)}>Remove script scene</button>
        </div>
        {confirm===i&&<div className="message"><p>Remove this scene from the draft? Production files are kept.</p><button type="button" onClick={()=>{change({...draft,scenes:draft.scenes.filter((_,j)=>j!==i)});setConfirm(null);}}>Confirm removal</button><button type="button" onClick={()=>setConfirm(null)}>Keep scene</button></div>}
        {draft.stagedPlanning&&<div className="direction-grid"><label>Scene title<input maxLength={100} value={s.title} onChange={e=>edit(i,{title:e.target.value})}/></label><label>Scene duration (seconds)<input type="number" min={1} max={600} value={s.seconds} onChange={e=>edit(i,{seconds:Number(e.target.value)})}/></label><label>Location<select value={s.environment} onChange={e=>edit(i,{environment:e.target.value})}>{draft.environments.map(x=><option key={x.name}>{x.name}</option>)}</select></label></div>}{data&&!draft.stagedPlanning&&<div className="direction-grid"><label>Scene objective<input maxLength={600} value={data.objective} onChange={e=>edit(i,{production:{...data,objective:e.target.value}})}/></label>
          <label>Emotional beat<input maxLength={400} value={data.emotion} onChange={e=>edit(i,{production:{...data,emotion:e.target.value}})}/></label></div>}
        <label>Story beat<textarea maxLength={600} value={s.beat} onChange={e=>edit(i,{beat:e.target.value})}/></label>
        <label>Narration<textarea maxLength={1200} value={s.narration} onChange={e=>{setSelection(null);edit(i,{narration:e.target.value});}} onSelect={e=>{
          const {selectionStart:start,selectionEnd:end}=e.currentTarget;
          setSelection(data&&end>start?{sceneId:data.id,start,end,text:s.narration.slice(start,end)}:null);
        }}/></label>
        {data&&refine&&selection?.sceneId===data.id&&<div className="inline"><label>Selected-text instruction<input maxLength={500} value={instruction} onChange={e=>setInstruction(e.target.value)}/></label>
          <button type="button" onClick={()=>refine({type:'text',sceneId:data.id,start:selection.start,end:selection.end,instruction})}><AiMark/>Refine selected narration with AI</button></div>}
        {s.dialogue.map((line,j)=><div className="inline" key={j}>
          <label>Speaker<select value={line.speaker} onChange={e=>edit(i,{dialogue:s.dialogue.map((x,k)=>k===j?{...x,speaker:e.target.value}:x)})}>{s.characters.map(c=><option key={c}>{c}</option>)}</select></label>
          <label>Dialogue line<input maxLength={500} value={line.line} onChange={e=>edit(i,{dialogue:s.dialogue.map((x,k)=>k===j?{...x,line:e.target.value}:x)})}/></label>
          <button type="button" onClick={()=>edit(i,{dialogue:s.dialogue.filter((_,k)=>j!==k)})}>Remove line</button></div>)}
        {dialogueOn&&s.characters.length>0&&<button type="button" disabled={s.dialogue.length>=12} onClick={()=>edit(i,{dialogue:[...s.dialogue,{speaker:s.characters[0]!,line:'New dialogue'}]})}>Add dialogue line</button>}
      </li>;
    })}</ol>
  </fieldset>;
}
export function StyleOverrides({base,value,onChange,label}:{base:DirectionFields;value:DirectionFields;onChange:(v:DirectionFields)=>void;label:string}){
  return <details className="soft-details"><summary><Palette size={15}/> {label} · {Object.keys(value).length} overrides</summary><div className="direction-grid">
    {artFields.map(k=><div key={k}><label>{k}<input maxLength={800} value={value[k]??''} placeholder={base[k]??'Inherit'} onChange={e=>{
      const next={...value};if(e.target.value)next[k]=e.target.value;else delete next[k];onChange(next);
    }}/></label><small>{value[k]?'Override':'Inherited'}</small>{value[k]&&<button type="button" onClick={()=>{const next={...value};delete next[k];onChange(next);}}>Restore inherited {k}</button>}</div>)}</div></details>;
}
const initialMotion=(id:string,seconds:number):SubjectMotion=>({subjectId:id,capability:'Flat-image transformation',action:'Idle',entranceSeconds:0,start:0,end:seconds,exitSeconds:0,intensity:35,speed:1,loop:false,fields:{}});
function MotionForm({shot,subjects,change}:{shot:ShotSpec;subjects:{id:string;name:string}[];change:(p:Partial<ShotSpec>)=>void}){
  const next=(i:number,p:Partial<SubjectMotion>)=>change({motions:shot.motions.map((m,j)=>j===i?{...m,...p}:m)});
  const available=subjects.filter(s=>!shot.motions.some(m=>m.subjectId===s.id));
  return <details className="soft-details"><summary><Move size={15}/> Subject motion · {shot.motions.length}</summary>
    {!!available.length&&<label>Add subject motion<select value="" onChange={e=>change({motions:[...shot.motions,initialMotion(e.target.value,shot.seconds)]})}>
      <option disabled value="">Choose subject</option>{available.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select></label>}
    {shot.motions.map((m,i)=><fieldset key={m.subjectId} className="form"><legend>{subjects.find(s=>s.id===m.subjectId)?.name??'Subject'}</legend>
      <div className="direction-grid">
        <label>Movement direction<input list={'subject-movement-'+shot.id+'-'+i} maxLength={120} value={m.action} onChange={e=>next(i,{action:e.target.value})}/></label>
        <label>Production approach<input list={'subject-method-'+shot.id+'-'+i} maxLength={120} value={m.capability} onChange={e=>next(i,{capability:e.target.value})}/></label>
        {([['entranceSeconds','Entrance duration'],['start','Action start'],['end','Action end'],['exitSeconds','Exit duration'],['intensity','Intensity (0–100)'],['speed','Speed multiplier']] as const).map(([k,name])=>
          <label key={k}>{name}<input type="number" min={k==='speed'?.1:0} step=".1" value={m[k]} onChange={e=>next(i,{[k]:Number(e.target.value)})}/></label>)}
        <label className="checkline"><input type="checkbox" checked={m.loop} onChange={e=>next(i,{loop:e.target.checked})}/> Loop</label>
      </div><datalist id={'subject-movement-'+shot.id+'-'+i}>{subjectActions.map(a=><option key={a} value={a}/>)}</datalist><datalist id={'subject-method-'+shot.id+'-'+i}>{capabilities.map(a=><option key={a} value={a}/>)}</datalist><Fields keys={motionFields} value={m.fields} onChange={fields=>next(i,{fields})}/>
      <button type="button" onClick={()=>change({motions:shot.motions.filter((_,j)=>j!==i)})}>Remove subject motion</button>
    </fieldset>)}
  </details>;
}
function trimMotion(q:ShotSpec,seconds:number){return q.motions.map(m=>{
  const start=Math.min(m.start,seconds),end=Math.max(start,Math.min(m.end,seconds));
  return {...m,start,end,entranceSeconds:Math.min(m.entranceSeconds,start),exitSeconds:Math.min(m.exitSeconds,seconds-end)};
});}
function ShotSummary({shot,scene,draft,quality}:{shot:ShotSpec;scene:Shot;draft:Draft;quality:string}){
  const frame=shot.sequences?.find(s=>s.fullFrame);
  const summary=shotMotionSummary([shot]);
  const type=summary.animated?'Animated Shot':summary.still?'Still Shot':summary.fullFrame?'Review visual states':'Existing production';
  const imageCount=frame?plannedFrames(frame,quality).count:0;
  const cast=draft.characters.filter(c=>c.identity&&shot.characterIds.includes(c.identity.id)).map(c=>c.name);
  const objects=(draft.props??[]).filter(x=>shot.objectIds.includes(x.id)).map(x=>x.name);
  const lines=[
    ['Visual',shot.fields['Image generation instructions']||shot.fields.Background||scene.art],
    ['Movement',[...(shot.motionIntents??[]).map(x=>x.visible),shot.fields.Poses,shot.fields.Expressions,shot.fields['Environmental motion'],...shot.motions.map(x=>x.action)].filter(Boolean).join(' · ')],
    ['Lighting and atmosphere',[shot.fields.Lighting,shot.fields.Atmosphere].filter(Boolean).join(' · ')],
    ['Sound',[shot.fields.Narration,shot.fields['Ambient audio'],shot.fields['Sound effects'],...shot.dialogue.map(x=>x.line)].filter(Boolean).join(' · ')],
  ].filter(([,value])=>value);
  return <section className="shot-summary" aria-label="Shot direction summary">
    <header><strong>{type}</strong><span>{shot.seconds}s · {frame?`${imageCount} complete image${imageCount===1?'':'s'}`:'visual states not set'}</span></header>
    <p><b>Characters:</b> {cast.join(', ')||'None specified'} · <b>Environment:</b> {scene.environment||'None specified'}{objects.length?` · Objects: ${objects.join(', ')}`:''}</p>
    {missingMotionDirection([shot])&&<p className="warn-text">Review movement: the shot direction suggests physical motion but no movement intention is linked.{!summary.animated?' No distinct full-frame progression is planned.':''}</p>}
    {lines.map(([label,value])=><p key={label}><b>{label}:</b> {value}</p>)}
  </section>;
}
export function ShotEditor({quality,scene,draft,library,change,disabled,refine,dialogueOn,sequenceMode=false,blocks=[],focus,repair,repairDisabled,repairResults,resultsDisabled}:{repairResults?:(shotId:string,opener:HTMLElement)=>void;resultsDisabled?:boolean;quality:string;blocks?:Issue[];repair?:(kind:NonNullable<Issue['repair']>,shotId:string,opener?:HTMLElement)=>void;repairDisabled?:boolean;focus?:{id:string;n:number};scene:Shot;draft:Draft;library:LibraryEntry[];change:(p:Partial<Shot>)=>void;disabled:boolean;refine?:(t:RefineTarget)=>void;dialogueOn:boolean;sequenceMode?:boolean}){
  const dragging=useRef<number|null>(null);
  const [confirm,setConfirm]=useState('');
  const [instruction,setInstruction]=useState('');
  const p=scene.production;
  // One shot is shown at a time; the bar of shot tabs doubles as the timeline.
  const [open,setOpen]=useRemembered<string>((p?.id??'none')+'.shot','',value=>typeof value==='string');
  useEffect(()=>{if(focus&&p?.shots.some(q=>q.id===focus.id))setOpen(focus.id);},[focus?.n]);
  const current=p?.shots.some(q=>q.id===open)?open:p?.shots[0]?.id??'';
  if(!p)return <button type="button" disabled={disabled} onClick={()=>change({production:newScene(scene.seconds,sequenceMode)})}>Initialize shot plan</button>;
  const cast=draft.characters.flatMap(c=>c.identity?[{id:c.identity.id,name:c.name}]:[]);
  const props=draft.props??[];
  const base=draft.artDirection?.fields??{};
  const patch=(next:Partial<PlanScene>)=>change({production:{...p,...next}});
  const shots=(next:ShotSpec[])=>change({seconds:next.reduce((sum,q)=>sum+q.seconds,0),production:{...p,shots:next}});
  const edit=(id:string,v:Partial<ShotSpec>)=>shots(p.shots.map(q=>q.id===id?{...q,...v}:q));
  const total=p.shots.reduce((sum,q)=>sum+q.seconds,0);
  return <fieldset className="form shots-editor" disabled={disabled} aria-label="Shots and timing">
    <div className="shots-head"><span className="shots-head-icon" aria-hidden="true"><Camera size={18}/></span><div><h3>Shots and timing</h3><small>{p.shots.length} shot{p.shots.length===1?'':'s'} · {total}s in this scene</small></div></div>
    <div className="shot-strip" role="tablist" aria-label="Shots in this scene">{timedShots(p.shots).map(({shot:q,start,end},i)=>{const counts=motionSummaryLabel([q]);return <button type="button" key={q.id} id={`shot-tab-${q.id}`} role="tab" aria-controls={`shot-panel-${q.id}`} aria-selected={q.id===current} tabIndex={q.id===current?0:-1}
        aria-label={`Shot ${i+1}: ${q.title}, ${start} to ${end} seconds, ${counts}`}
        className={blocks.some(x=>x.shotId===q.id)?'blocked':undefined} onClick={()=>setOpen(q.id)} onKeyDown={e=>{
          const next=e.key==='Home'?0:e.key==='End'?p.shots.length-1:e.key==='ArrowRight'?(i+1)%p.shots.length:e.key==='ArrowLeft'?(i-1+p.shots.length)%p.shots.length:-1;
          if(next<0)return;e.preventDefault();setOpen(p.shots[next]!.id);(e.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[next] as HTMLElement)?.focus();
        }}><strong>Shot {i+1}</strong><span className="shot-tab-copy"><b>{q.title}</b><small>{start}–{end}s · {q.camera}</small></span><span className="shot-tab-counts">{counts}</span></button>})}</div>
    <ol className="script-cards shot-cards">{timedShots(p.shots).map(({shot:q,start,end},i)=>{
      const subjects=[...cast.filter(x=>q.characterIds.includes(x.id)),...props.filter(x=>q.objectIds.includes(x.id))];
      const problems=blocks.filter(x=>x.shotId===q.id);
      const missing=q.reuseIds.filter(id=>brokenLink(id,library));
      return <li hidden={q.id!==current} id={`shot-panel-${q.id}`} role="tabpanel" aria-labelledby={`shot-tab-${q.id}`} className={'script-card shot-card'+(problems.length?' blocked':'')} data-shot={q.id} key={q.id} {...drag(i,from=>shots(reorder(p.shots,from,i)),dragging,disabled)}>
        <header className="shot-head"><span className="shot-number" aria-hidden="true">{i+1}</span>
          <div className="shot-title"><strong><span className="visually-hidden">Shot {i+1} · </span>{q.title}</strong><small><Clock3 size={12}/> {start}s to {end}s · {q.camera}</small></div>
          <div className="shot-tools"><Rank index={i} count={p.shots.length} move={j=>shots(reorder(p.shots,i,j))}/>
          <button type="button" className="tool-button" aria-label="Duplicate shot" title="Duplicate shot" disabled={p.shots.length>=24} onClick={()=>{const copy={...copyShot(q),title:q.title.slice(0,92)+' (copy)'};shots([...p.shots.slice(0,i+1),copy,...p.shots.slice(i+1)]);setOpen(copy.id);}}><Copy size={15}/></button>
          <button type="button" className="tool-button" aria-label="Split shot" title={q.motionIntents?.length?"Move the motion requirements manually before splitting":"Split shot into two"} disabled={q.seconds<2||p.shots.length>=24||!!q.motionIntents?.length} onClick={()=>{
            const a=Math.floor(q.seconds/2),b=q.seconds-a;
            shots([...p.shots.slice(0,i),{...q,seconds:a,motions:trimMotion(q,a),sequences:cutSequences(q.sequences,0,a)},{...structuredClone(q),id:newId(),title:q.title.slice(0,90)+' · part 2',seconds:b,dialogue:[],fields:{...q.fields,Narration:''},motions:trimMotion(q,b),sequences:cutSequences(q.sequences,a,q.seconds,true)},...p.shots.slice(i+1)]);
          }}><Scissors size={15}/></button>
          <button type="button" className="tool-button danger" aria-label="Remove shot" title="Remove shot" disabled={p.shots.length===1} onClick={()=>setConfirm(q.id)}><Trash2 size={15}/></button>
          </div></header>
        {problems.length>0&&<div className="shot-alert" role="alert"><OctagonAlert size={18}/><div>{problems.map((x,n)=><div className="inline ready-issue-actions" key={n}><strong>{x.text}</strong>{x.repair&&repair&&<button type="button" disabled={repairDisabled} onClick={e=>repair(x.repair!,q.id,e.currentTarget)}><Wrench size={14}/> Repair</button>}{x.repair==='motion'&&repairResults&&<button type="button" disabled={resultsDisabled} onClick={e=>repairResults(q.id,e.currentTarget)}>Repair results</button>}</div>)}
          {missing.length>0&&<small>{missing.length===1?'One linked library image is':`${missing.length} linked library images are`} no longer available as approved. Removing the link keeps your saved files.</small>}</div>
          {missing.length>0&&<button type="button" onClick={()=>edit(q.id,{reuseIds:q.reuseIds.filter(id=>!missing.includes(id))})}><Trash2 size={14}/> Remove unavailable {missing.length===1?'asset':'assets'}</button>}</div>}
        {confirm===q.id&&<div className="message"><p>Remove this shot from the plan?</p><button type="button" onClick={()=>{shots(p.shots.filter(x=>x.id!==q.id));setConfirm('');}}>Confirm removal</button><button type="button" onClick={()=>setConfirm('')}>Keep shot</button></div>}
        <div className="shot-basics"><label>Shot title<input maxLength={100} value={q.title} onChange={e=>edit(q.id,{title:e.target.value})}/></label>
          <label>Shot duration<input type="number" min={1} max={600} value={q.seconds} onChange={e=>{const seconds=Math.max(1,Math.min(600,Math.round(Number(e.target.value)||1)));edit(q.id,{seconds,motions:trimMotion(q,seconds),sequences:cutSequences(q.sequences,0,seconds)});}}/></label>
          <label>Camera movement<select value={q.camera} onChange={e=>edit(q.id,{camera:e.target.value as ShotSpec['camera']})}>{cameraMoves.map(a=><option key={a}>{a}</option>)}</select></label></div>
        <ShotSummary shot={q} scene={scene} draft={draft} quality={quality}/>
        <details className="soft-details"><summary><Camera size={15}/> Composition and camera direction</summary><Fields keys={shotFields.filter(k=>!['Narration','Ambient audio','Sound effects','Music','Dialogue'].includes(k))} value={q.fields} onChange={fields=>edit(q.id,{fields})}/>
          <Selection label="Shot characters" options={cast.filter(c=>scene.characters.includes(c.name))} value={q.characterIds} onChange={characterIds=>edit(q.id,{characterIds,sequences:q.sequences?.filter(x=>!q.characterIds.includes(x.subjectId)||characterIds.includes(x.subjectId)),dialogue:q.dialogue.filter(x=>characterIds.includes(x.speakerId)),motions:q.motions.filter(x=>characterIds.includes(x.subjectId)||q.objectIds.includes(x.subjectId))})}/>
          <Selection label="Shot props" options={props} value={q.objectIds} onChange={objectIds=>edit(q.id,{objectIds,sequences:q.sequences?.filter(x=>!q.objectIds.includes(x.subjectId)||objectIds.includes(x.subjectId)),motions:q.motions.filter(x=>objectIds.includes(x.subjectId)||q.characterIds.includes(x.subjectId))})}/>
        </details>
        <details className="soft-details"><summary>Script audio and dialogue</summary><Fields keys={shotFields.filter(k=>['Narration','Ambient audio','Sound effects','Music','Dialogue'].includes(k))} value={q.fields} onChange={fields=>edit(q.id,{fields})}/>
          {q.dialogue.map((d,j)=><div className="inline" key={j}><label>Shot speaker<select value={d.speakerId} onChange={e=>edit(q.id,{dialogue:q.dialogue.map((x,k)=>k===j?{...x,speakerId:e.target.value}:x)})}>
            {cast.filter(x=>q.characterIds.includes(x.id)).map(x=><option value={x.id} key={x.id}>{x.name}</option>)}</select></label>
            <label>Shot dialogue<input maxLength={500} value={d.line} onChange={e=>edit(q.id,{dialogue:q.dialogue.map((x,k)=>k===j?{...x,line:e.target.value}:x)})}/></label>
            <button type="button" onClick={()=>edit(q.id,{dialogue:q.dialogue.filter((_,k)=>k!==j)})}>Remove shot line</button></div>)}
          {dialogueOn&&q.characterIds.length>0&&<button type="button" disabled={q.dialogue.length>=12} onClick={()=>edit(q.id,{dialogue:[...q.dialogue,{speakerId:q.characterIds[0]!,line:'New dialogue'}]})}>Add shot dialogue</button>}
        </details>
        <SequencePlan quality={quality} seconds={q.seconds} items={q.sequences??[]} subjects={[...subjects,...draft.environments.flatMap(x=>x.name===scene.environment&&x.identity?[{id:x.identity.id,name:x.name}]:[])]} change={sequences=>edit(q.id,{sequences,motionIntents:q.motionIntents?.map(r=>({...r,coverage:'unresolved',reason:'Save the edited draft to recheck coverage.'}))})} refine={refine} sceneId={p.id} shotId={q.id} repair={repair?(opener)=>repair('motion',q.id,opener):undefined} repairDisabled={repairDisabled} repairResults={repairResults?opener=>repairResults(q.id,opener):undefined} resultsDisabled={resultsDisabled} compatibility={q.actionCompatibility} movement={<MotionRequirements shot={q} subjects={[...subjects.filter(x=>q.characterIds.includes(x.id)||q.objectIds.includes(x.id)),...draft.environments.flatMap(x=>x.name===scene.environment&&x.identity?[{id:x.identity.id,name:x.name}]:[])]} change={motionIntents=>edit(q.id,{motionIntents})}/>}/>
        <details className="soft-details advanced-shot"><summary><Layers size={15}/> Advanced Production Details · {q.sequences?.length??0} sequences</summary>
        <MotionForm shot={q} subjects={subjects} change={part=>edit(q.id,part)}/>
        <StyleOverrides label="Shot style" base={resolvedStyle(base,p.style,{})} value={q.style} onChange={style=>edit(q.id,{style})}/>
        <details className={'soft-details'+(missing.length?' blocked':'')}><summary><Box size={15}/> Shot-specific assets · {q.assets.length}{missing.length>0&&<span className="block-badge">{missing.length} unavailable</span>}</summary>
          {q.assets.map((a,j)=><div key={j} className="inline"><label>Asset type<select value={a.kind} onChange={e=>edit(q.id,{assets:q.assets.map((x,k)=>k===j?{...x,kind:e.target.value as typeof a.kind}:x)})}>
            {assetKinds.map(k=><option key={k}>{k}</option>)}</select></label>
            <label>Asset specification<input maxLength={100} value={a.name} onChange={e=>edit(q.id,{assets:q.assets.map((x,k)=>k===j?{...x,name:e.target.value}:x)})}/></label>
            <button type="button" onClick={()=>edit(q.id,{assets:q.assets.filter((_,k)=>k!==j)})}>Remove requirement</button></div>)}
          <button type="button" disabled={q.assets.length>=24} onClick={()=>edit(q.id,{assets:[...q.assets,{kind:'other',name:'New requirement'}]})}>Add asset requirement</button>
          <ReusePicker library={library} value={q.reuseIds} change={reuseIds=>edit(q.id,{reuseIds})}/>
        </details>
        {refine&&<details className="soft-details"><summary><Sparkles size={15}/> Refine this shot</summary><label>Shot refinement instruction<input maxLength={500} value={instruction} onChange={e=>setInstruction(e.target.value)}/></label>
          <button type="button" onClick={()=>refine({type:'shot',sceneId:p.id,shotId:q.id,instruction})}><AiMark/>Refine shot with AI</button></details>}
        </details>
      </li>;
    })}</ol>
    <details className="soft-details scene-wide-settings"><summary>Scene-wide settings · cast and style</summary>
      <Selection options={cast} value={cast.filter(c=>scene.characters.includes(c.name)).map(c=>c.id)} label="Scene cast" onChange={ids=>{
        const names=cast.filter(c=>ids.includes(c.id)).map(c=>c.name);
        change({characters:names,dialogue:scene.dialogue.filter(x=>names.includes(x.speaker)),production:{...p,shots:p.shots.map(q=>({...q,characterIds:q.characterIds.filter(x=>ids.includes(x)),
          dialogue:q.dialogue.filter(x=>ids.includes(x.speakerId)),sequences:q.sequences?.filter(x=>!x.subjectId||!q.characterIds.includes(x.subjectId)||ids.includes(x.subjectId)),motions:q.motions.filter(x=>ids.includes(x.subjectId)||q.objectIds.includes(x.subjectId))}))}});
      }}/>
      <StyleOverrides base={base} value={p.style} onChange={style=>patch({style})} label="Scene style"/>
    </details>
    <button type="button" className="add-shot" disabled={p.shots.length>=24} onClick={()=>{const added=newShot(3,'New shot',sequenceMode);shots([...p.shots,added]);setOpen(added.id);}}><Plus size={16}/> Add shot</button>
  </fieldset>;
}

function MotionRequirements({shot,subjects,change}:{shot:ShotSpec;subjects:{id:string;name:string}[];change:(value:MotionIntent[])=>void}){
  const items=shot.motionIntents??[];
  const actions=shot.sequences?.flatMap(s=>s.actions??[])??[];
  const visualSequences=(shot.sequences??[]).filter(s=>s.fullFrame&&s.method==='frames');
  const patch=(id:string,part:Partial<MotionIntent>)=>change(items.map(r=>r.id===id?{...r,...part,coverage:'unresolved',reason:'Save the edited draft to recheck coverage.'}:r));
  return <section className="shot-motion form">
    <h4>Planned movements · {items.length}</h4>
    <p className="muted">Describe what the viewer should see. Link complete visual-state sequences to show the movement; advanced structured actions are optional. Saving checks temporal coverage without AI.</p>
    {!items.length&&<p className="muted">{shotMotionSummary([shot]).still?'No movements recorded. A still composition may be intentional.':'No movements recorded. Review whether the visual states express the story beat.'}</p>}
    {items.map(r=>{const derived=evaluateMotionAtExportRates(r,shot.sequences??[]);return <fieldset key={r.id} className="form">
      <legend>{r.visible||'Motion requirement'}</legend>
      <div className="direction-grid">
        <label>Subject<select value={r.subjectId} onChange={e=>patch(r.id,{subjectId:e.target.value})}>{subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Required motion type<input list={'motion-types-'+r.id} maxLength={creativeTextSafetyMax} placeholder="e.g. interact, reach, environment-motion" value={r.type} onChange={e=>patch(r.id,{type:e.target.value})}/></label>
        <label>Visible movement<input value={r.visible} maxLength={creativeTextSafetyMax} onChange={e=>patch(r.id,{visible:e.target.value})}/></label>
        <label>Supporting direction or dialogue<input value={r.evidence} maxLength={creativeTextSafetyMax} onChange={e=>patch(r.id,{evidence:e.target.value})}/></label>
        <label>Start (s)<input type="number" min={0} max={shot.seconds} step=".001" value={r.start} onChange={e=>patch(r.id,{start:Number(e.target.value)})}/></label>
        <label>End (s)<input type="number" min={0} max={shot.seconds} step=".001" value={r.end} onChange={e=>patch(r.id,{end:Number(e.target.value)})}/></label>
        <label><input type="checkbox" checked={r.importance==='required'} onChange={e=>patch(r.id,{importance:e.target.checked?'required':'optional'})}/> Required in the finished shot</label>
      </div><datalist id={'motion-types-'+r.id}>{motionTypes.map(x=><option key={x} value={x}/>)}</datalist>
      {(actions.length>0||r.actionIds.length>0)&&<details className="soft-details"><summary>Advanced linked structured actions</summary><Selection label="Linked actions" options={actions} value={r.actionIds} onChange={actionIds=>patch(r.id,{actionIds})}/></details>}
      <Selection label="Linked full-frame visual states" options={visualSequences} value={r.sequenceIds??[]} onChange={sequenceIds=>patch(r.id,{sequenceIds})}/>
      <small>{derived.coverage==='covered'?'Covered by scheduled production states or actions, not yet visually verified.':derived.reason}</small>
      <button type="button" onClick={()=>change(items.filter(x=>x.id!==r.id))}>Remove motion requirement</button>
    </fieldset>;})}
    <button type="button" disabled={!subjects.length||items.length>=32} onClick={()=>change([...items,{id:newId(),subjectId:subjects[0]!.id,type:'other',visible:'',start:0,end:shot.seconds,evidence:'',importance:'required',actionIds:[],sequenceIds:visualSequences.length===1?[visualSequences[0]!.id]:[],coverage:'unresolved',reason:'Describe the movement and link applicable actions or complete visual states.'}])}>Add movement</button>
  </section>;
}
