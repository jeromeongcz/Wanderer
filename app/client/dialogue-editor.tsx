import {useEffect,useRef,useState} from 'react';
import {request,uploadSound} from './api.ts';
import type {Job} from '../shared/model.ts';
import {Progress} from './progress.tsx';
import {dialogueLength} from '../shared/sound.ts';
import type {DialogueClip,LocalVoice,SceneSound} from '../shared/sound.ts';

export function DialogueEditor({scene,sound,seconds,limited,job,refresh}:{scene:string;sound:SceneSound;seconds:number;limited:boolean;job?:Job;refresh:()=>void}){
  const stored=sound.dialogue??[];
  const [clips,setClips]=useState(stored),[version,setVersion]=useState(sound.version),[source,setSource]=useState('');
  const [message,setMessage]=useState(''),[error,setError]=useState(''),[pending,setPending]=useState('');
  const [progress,setProgress]=useState<{done:number;total:number}|null>(null);
  const [voices,setVoices]=useState<LocalVoice[]|null>(null),[voice,setVoice]=useState(''),[line,setLine]=useState('');
  const [started,setStarted]=useState('');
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
  async function loadVoices(){
    if(pending)return;
    setError('');setPending('Checking installed voices');
    try{
      const r=await request<{voices:LocalVoice[]}>('/sound/voices');
      setVoices(r.voices);setVoice(r.voices.some(v=>v.id===voice)?voice:r.voices[0]?.id??'');
    }catch(e){setError(e instanceof Error?e.message:'Could not check installed voices.');}
    finally{setPending('');}
  }
  async function generateLine(){
    if(!voice||!line.trim()||limited||pending)return;
    setError('');setMessage('');setPending('Starting local speech');
    try{
      const r=await request<{id?:string;reused?:boolean;asset_id?:string}>('/scenes/'+scene+'/sound/synthesize',{slot:'dialogue',voice,text:line});
      if(r.reused&&r.asset_id){setSource(r.asset_id);setMessage('This line and voice were already generated. Selected the saved recording.');}
      else if(r.id){setStarted(r.id);setMessage('Synthesis started. When Jobs shows it saved, choose the new recording below.');}
    }catch(e){setError(e instanceof Error?e.message:'Could not start local speech.');}
    finally{setPending('');refresh();}
  }
  async function analyze(mode:'volume'|'phonetic'){
    if(!chosen||chosen.voice||(mode==='phonetic'?chosen.phoneticReady||chosen.duration>120:chosen.activityReady)||limited||pending)return;
    setMessage('');setError('');setPending('Starting local analysis');
    try{
      const r=await request<{id?:string;reused?:boolean}>('/scenes/'+scene+'/sound/analyze-dialogue',{asset_id:chosen.asset_id,mode});
      if(r.id)setStarted(r.id);
      setMessage(r.reused?'Mouth timing already exists.':'Local analysis started. Follow its progress in Jobs.');
    }catch(e){setError(e instanceof Error?e.message:'Could not start local analysis.');}
    finally{setPending('');refresh();}
  }
  const outOfScene=clips.some(c=>c.start+dialogueLength(c)>max+1e-7);
  return <details className="soft-details"><summary>Dialogue clips</summary><div className="form">
    <p className="muted">Import separate recordings for each speaker. Place clips on one lane without overlaps. The original narration stays available; when both lanes have audio, they share the voice gain.</p>
    <details className="soft-details" onToggle={e=>{if(e.currentTarget.open&&voices===null)void loadVoices();}}>
      <summary>Generate a local dialogue recording</summary>
      {voices?.length===0&&<p>No supported local English voices were found. Install Flite and its SLT or RMS voice library on the server, or import a WAV or MP3.</p>}
      {!!voices?.length&&<fieldset className="form" disabled={limited||!!pending}>
        <legend>Local English speech</legend>
        <label>Dialogue voice<select aria-label="Dialogue voice" value={voice} onChange={e=>setVoice(e.target.value)}>
          {voices.map(v=><option value={v.id} key={v.id}>{v.label} · {v.language}</option>)}
        </select></label>
        <label>Line to speak<textarea rows={2} maxLength={600} value={line} onChange={e=>setLine(e.target.value)}/></label>
        <button type="button" disabled={!voice||!line.trim()} onClick={()=>void generateLine()}>Generate dialogue recording</button>
      </fieldset>}
      <button type="button" disabled={!!pending} onClick={()=>void loadVoices()}>Recheck installed voices</button>
    </details>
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
        {pool.map(a=><option key={a.asset_id} value={a.asset_id}>{a.name}{a.line?' · '+a.line.slice(0,55):''}</option>)}
      </select></label>
      <button type="button" disabled={!chosen||limited||!!pending||stale||clips.length>=16||max-totalEnd<.03} onClick={()=>{
        if(!chosen)return;setClips([...clips,{id:crypto.randomUUID(),asset_id:chosen.asset_id,speaker:'Speaker '+(clips.length+1),
          caption:(chosen.line??'').length<=160?(chosen.line??''):'',start:totalEnd,sourceIn:0,sourceOut:Math.min(chosen.duration,max-totalEnd),gain:1}]);setMessage('');
      }}>Add dialogue clip</button>
    </div>
    {chosen&&<audio controls preload="none" aria-label="Audition selected dialogue recording" src={'/api/assets/'+chosen.asset_id}/>}
    {chosen&&!chosen.voice&&<div className="inline">
      <button type="button" disabled={limited||!!pending||chosen.activityReady} onClick={()=>void analyze('volume')}>Analyze mouth movement</button>
      <button type="button" disabled={limited||!!pending||chosen.phoneticReady||chosen.duration>120} onClick={()=>void analyze('phonetic')}>Analyze speech sounds</button>
      {chosen.phoneticReady&&<span role="status">Speech-sound timing ready. It takes priority over volume timing for this recording.</span>}
      {!chosen.phoneticReady&&<span className="muted">{chosen.duration>120?'Speech-sound analysis needs a recording of 120 seconds or less.':'Speech-sound analysis requires local Rhubarb Lip Sync. No audio leaves this computer.'}</span>}
      <span className="muted" role="status">{chosen.activityReady?'Mouth timing ready. Assign this speaker in Character Animation.':'Analyzes volume locally for open/closed mouth movement. Use a clean voice recording.'}</span>
    </div>}
    {job?.id===started&&job?.state==='failed'&&<p role="alert">{job.detail||'The local audio job failed.'}</p>}
    {job?.id===started&&job?.state==='running'&&<Progress label={job.stage||'Generating local dialogue'}/>}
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
