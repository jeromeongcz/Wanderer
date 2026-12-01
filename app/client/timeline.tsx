import { useEffect,useRef,useState } from 'react';
import { ArrowDown, ArrowUp, Copy, GripVertical, Plus, Redo2, Undo2 } from 'lucide-react';
import { request } from './api.ts';
import { Progress } from './progress.tsx';
import type { Project, Scene, Asset } from '../shared/model.ts';
import type { Timeline } from '../shared/timeline.ts';

export function TimelineEditor({project,scenes,scene,assets,data,select,refresh,editVisual,openCreative}:{
  project:Project;scenes:Scene[];scene?:Scene;assets:Asset[];data?:Timeline;select:(id:string)=>void;refresh:()=>void;
  editVisual:()=>void;openCreative:()=>void;
}){
  const version=data?.version??0;
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [status,setStatus]=useState('');
  const [archive,setArchive]=useState('');
  const [newTitle,setNewTitle]=useState('');
  const [title,setTitle]=useState(scene?.title??'');
  const [duration,setDuration]=useState(scene?.duration?.toString()??'');
  const [trim,setTrim]=useState(scene?.trim_in??0);
  const drag=useRef('');
  const [over,setOver]=useState('');
  const pos=scenes.findIndex(s=>s.id===scene?.id);
  const isVideo=!!assets.find(a=>a.id===scene?.asset_id)?.mime.startsWith('video/');
  useEffect(()=>{setTitle(scene?.title??'');setDuration(scene?.duration?.toString()??'');setTrim(scene?.trim_in??0);setArchive('');},
    [scene?.id,scene?.title,scene?.duration,scene?.trim_in]);
  async function edit(name:string,body:Record<string,unknown>){
    setBusy(name);setError('');setStatus('');
    try{
      const t=await request<Timeline&{selection:string|null}>('/projects/'+project.id+'/timeline',{...body,version});
      if(t.selection)select(t.selection);
      if(body.op==='add')setNewTitle('');
      setArchive('');setStatus('Timeline saved. Source media was kept.');
    }catch(e){setError(e instanceof Error?e.message:'Could not edit timeline.');}
    finally{refresh();setBusy('');}
  }
  function reorder(target:string){
    const from=drag.current;drag.current='';setOver('');
    if(!from||from===target||busy)return;
    const order=scenes.map(s=>s.id),i=order.indexOf(from),j=order.indexOf(target);
    if(i<0||j<0)return;
    order.splice(i,1);order.splice(j,0,from);
    void edit('Saving scene order',{op:'reorder',order});
  }
  return <section className="panel artwork-panel" aria-label="Timeline editor">
    <div className="line"><div><h2>Timeline editor</h2><p className="muted">Reorder, trim, or duplicate scenes without touching the source files.</p></div>
      <div className="inline">
        <button disabled={!!busy||!data?.cursor} onClick={()=>void edit('Undoing timeline edit',{op:'undo'})}><Undo2 size={16}/> Undo</button>
        <button disabled={!!busy||!data?.history.some(h=>h.seq>data.cursor)} onClick={()=>void edit('Redoing timeline edit',{op:'redo'})}><Redo2 size={16}/> Redo</button>
      </div></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {status&&<p role="status">{status}</p>}
    {busy&&<Progress label={busy}/>}
    <ol className="timeline-scene-list">
      {scenes.map((s,i)=><li key={s.id} draggable={!busy} className={over===s.id?'drag-over':''}
        onDragStart={e=>{drag.current=s.id;e.dataTransfer.setData('text/plain',s.id);e.dataTransfer.effectAllowed='move';}}
        onDragEnd={()=>{drag.current='';setOver('');}}
        onDragOver={e=>{if(drag.current){e.preventDefault();setOver(s.id);}}}
        onDrop={e=>{e.preventDefault();reorder(s.id);}}>
        <button className="timeline-scene-button" aria-pressed={scene?.id===s.id} onClick={()=>select(s.id)}>
          <GripVertical size={17}/> <b>{i+1}</b><span>{s.title}</span><small>{s.duration==null?'Auto':s.duration+'s'}</small>
        </button></li>)}
    </ol>
    <form className="inline" onSubmit={e=>{e.preventDefault();void edit('Adding timeline scene',{op:'add',title:newTitle});}}>
      <input aria-label="New scene title" value={newTitle} maxLength={100} placeholder="New scene title" onChange={e=>setNewTitle(e.target.value)} required/>
      <button disabled={!!busy}><Plus size={16}/> Add timeline scene</button>
    </form>
    {scene&&<div className="timeline-edit-grid">
      <form className="form" onSubmit={e=>{
        e.preventDefault();void edit('Saving scene timing',{op:'edit',sceneId:scene.id,title,duration:duration===''?null:Number(duration),trimIn:isVideo?trim:0});
      }}>
        <label>Edit scene title<input value={title} maxLength={100} required onChange={e=>setTitle(e.target.value)}/></label>
        <label>Scene length (seconds)<input type="number" value={duration} min={.25} max={60} step="any"
          placeholder="Auto" onChange={e=>setDuration(e.target.value)}/></label>
        {isVideo&&<label>Clip start (seconds)<input type="number" value={trim} min={0} max={600} step="any" onChange={e=>setTrim(Number(e.target.value))}/></label>}
        <small>{isVideo?'Set an explicit length to trim the imported clip. Export verifies its actual length.':'Changes the time the still and scene motion have on the timeline.'}</small>
        <button className="primary" disabled={!!busy}>Save scene timing</button>
      </form>
      <div className="form">
        <div className="inline">
          <button disabled={!!busy||pos<1} onClick={()=>void edit('Moving scene earlier',{op:'move',sceneId:scene.id,direction:-1})}><ArrowUp size={16}/> Move earlier</button>
          <button disabled={!!busy||pos>=scenes.length-1} onClick={()=>void edit('Moving scene later',{op:'move',sceneId:scene.id,direction:1})}><ArrowDown size={16}/> Move later</button>
        </div>
        <button disabled={!!busy} onClick={()=>void edit('Duplicating scene',{op:'duplicate',sceneId:scene.id})}><Copy size={16}/> Duplicate scene</button>
        {archive===scene.id?<div className="message"><p>Remove this scene from the timeline? Undo restores it.</p>
          <button disabled={!!busy} onClick={()=>void edit('Removing scene from timeline',{op:'archive',sceneId:scene.id})}>Remove from timeline</button>
          <button onClick={()=>setArchive('')}>Keep scene</button></div>:
          <button disabled={!!busy} onClick={()=>setArchive(scene.id)}>Remove scene…</button>}
        <button onClick={editVisual}>Edit picture, motion or sound</button>
        <button onClick={openCreative}>Refine the creative plan</button>
      </div>
    </div>}
    {!!data?.history.length&&<details><summary>Timeline versions</summary><ul className="art-links">
      {data.history.map(v=><li key={v.seq} className="line"><span>{v.seq}. {v.label}{v.seq===data.cursor?' · Current':''}</span>
        <button className="subtle" disabled={!!busy||v.seq===data.cursor} onClick={()=>void edit('Restoring timeline version',{op:'restore',seq:v.seq})}>Restore copy</button></li>)}
    </ul></details>}
  </section>;
}
