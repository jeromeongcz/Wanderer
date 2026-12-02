import {useEffect,useRef,useState} from 'react';
import {request,uploadSound} from './api.ts';
import {Progress} from './progress.tsx';
import {dialogueLength} from '../shared/sound.ts';
import type {DialogueClip,SceneSound} from '../shared/sound.ts';

export function DialogueEditor({scene,sound,seconds,limited,refresh}:{scene:string;sound:SceneSound;seconds:number;limited:boolean;refresh:()=>void}){
  const stored=sound.dialogue??[];
  const [clips,setClips]=useState(stored),[version,setVersion]=useState(sound.version),[source,setSource]=useState('');
  const [message,setMessage]=useState(''),[error,setError]=useState(''),[pending,setPending]=useState('');
  const [progress,setProgress]=useState<{done:number;total:number}|null>(null);
  const input=useRef<HTMLInputElement>(null);
  const changed=JSON.stringify(stored)!==JSON.stringify(clips),stale=sound.version!==version;
  const pool=sound.dialogueSources??[];
  const chosen=pool.find(a=>a.asset_id===source);
  const max=Math.min(60,seconds);
  useEffect(()=>{if(!changed)setVersion(sound.version);},[changed,sound.version]);
  const totalEnd=clips.reduce((n,c)=>Math.max(n,c.start+dialogueLength(c)),0);
  const patch=(id:string,value:Partial<DialogueClip>)=>{setClips(rows=>rows.map(c=>c.id===id?{...c,...value}:c));setMessage('');};
  const reload=()=>{setClips(stored);setVersion(sound.version);setError('');setMessage('');};
  async function save(){
    setError('');setPending('Saving dialogue clips');
    try{
      const r=await request<SceneSound>('/scenes/'+scene+'/sound/dialogue',{version,clips});
      setVersion(r.version);setClips(r.dialogue??[]);setMessage('Dialogue saved.');
    }catch(e){setError(e instanceof Error?e.message:'Could not save the dialogue.');}
    finally{setPending('');refresh();}
  }
  const outOfScene=clips.some(c=>c.start+dialogueLength(c)>max+1e-7);
  return <details className="soft-details"><summary>Dialogue clips</summary><div className="form">
    <p className="muted">Import separate recordings for each speaker. Place clips on one lane without overlaps. The original narration stays available; when both lanes have audio, they share the voice gain.</p>
    <div className="inline">
      <button type="button" disabled={limited||!!pending||pool.length>=24} onClick={()=>input.current?.click()}>Import dialogue recording</button>
      <input ref={input} hidden type="file" accept=".wav,.mp3,audio/wav,audio/mpeg" onChange={async e=>{
        const file=e.target.files?.[0];e.target.value='';if(!file)return;
        setPending('Importing dialogue');setError('');setMessage('');setProgress(null);
        try{
          await uploadSound(scene,'dialogue',file,(done,total)=>setProgress(done<total?{done,total}:null));
          setMessage('Dialogue recording imported.');
        }catch(x){setError(x instanceof Error?x.message:'Could not import the recording.');}
        finally{setProgress(null);setPending('');refresh();}
      }}/>
      <label>Dialogue recording<select aria-label="Dialogue recording" value={source} onChange={e=>setSource(e.target.value)}>
        <option value="">Choose a recorded file</option>
        {pool.map(a=><option key={a.asset_id} value={a.asset_id}>{a.name}</option>)}
      </select></label>
      <button type="button" disabled={!chosen||limited||!!pending||stale||clips.length>=16||max-totalEnd<.03} onClick={()=>{
        if(!chosen)return;setClips([...clips,{id:crypto.randomUUID(),asset_id:chosen.asset_id,speaker:'Speaker '+(clips.length+1),
          caption:'',start:totalEnd,sourceIn:0,sourceOut:Math.min(chosen.duration,max-totalEnd),gain:1}]);setMessage('');
      }}>Add dialogue clip</button>
    </div>
    {pending&&<Progress label={pending} done={progress?.done} total={progress?.total}/>}
    {error&&<p className="error" role="alert">{error}</p>}
    {message&&<p role="status">{message}</p>}
    {stale&&changed&&<p role="alert">The saved sound changed. Reload dialogue before editing further.</p>}
    {outOfScene&&<p role="alert">A clip extends beyond this scene. Shorten it or move it earlier.</p>}
    {clips.map((c,index)=>{
      const recording=pool.find(a=>a.asset_id===c.asset_id);
      return <fieldset className="form" key={c.id} disabled={limited||!!pending||stale}>
        <legend>Dialogue clip {index+1} · {recording?.name??'Missing recording'}</legend>
        <div className="v2-values">
          <label>Speaker<input value={c.speaker} maxLength={60} onChange={e=>patch(c.id,{speaker:e.target.value})}/></label>
          <label>Caption (optional)<input value={c.caption} maxLength={160} onChange={e=>patch(c.id,{caption:e.target.value})}/></label>
          <label>Start in scene<input type="number" min={0} max={max} step=".01" value={Number(c.start.toFixed(3))} onChange={e=>patch(c.id,{start:Number(e.target.value)})}/></label>
          <label>Source in<input type="number" min={0} max={recording?.duration??0} step=".01" value={Number(c.sourceIn.toFixed(3))} onChange={e=>patch(c.id,{sourceIn:Number(e.target.value)})}/></label>
          <label>Source out<input type="number" min={0} max={recording?.duration??0} step=".01" value={Number(c.sourceOut.toFixed(3))} onChange={e=>patch(c.id,{sourceOut:Number(e.target.value)})}/></label>
          <label>Clip volume<input type="range" min={0} max={1} step=".01" value={c.gain} onChange={e=>patch(c.id,{gain:Number(e.target.value)})}/></label>
        </div>
        <div className="inline">
          {recording&&<audio aria-label={'Audition source for '+c.speaker} controls preload="none" src={'/api/assets/'+c.asset_id}/>}
          <button type="button" onClick={()=>{setClips(clips.filter(row=>row.id!==c.id));setMessage('');}}>Remove clip from draft</button>
        </div>
      </fieldset>;
    })}
    <div className="inline">
      <button type="button" disabled={!changed||stale||outOfScene||limited||!!pending} onClick={()=>void save()}>Save dialogue clips</button>
      <button type="button" disabled={(!changed&&!stale)||!!pending} onClick={reload}>Reload saved dialogue</button>
    </div>
  </div></details>;
}
