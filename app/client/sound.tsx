import { useEffect, useRef, useState } from 'react';
import { request, uploadSound } from './api.ts';
import { DialogueEditor } from './dialogue-editor.tsx';
import { AudioWaveform } from './audio-waveform.tsx';
import { Progress } from './progress.tsx';
import { audioWindow,defaultAudioTiming,defaultSound,effects,slots } from '../shared/sound.ts';
import type { AudioTiming,Caption, SceneSound, Slot, SoundSpec } from '../shared/sound.ts';
import type { Job,Scene } from '../shared/model.ts';

const blank:SceneSound={version:0,tracks:[],spec:defaultSound};
const slotNames={voice:'Narration / dialogue',bed:'Music / ambience',effect:'Sound effect'};
export function SoundEditor({scene,saved,seconds,job,refresh,part='all'}:{
  scene:Scene;saved?:SceneSound;seconds:number;job?:Job;refresh:()=>void;part?:'effects'|'audio'|'all';
}){
  const data=saved??blank;
  const [spec,setSpec]=useState(data.spec);
  const [base,setBase]=useState(data.version);
  const [line,setLine]=useState(data.tracks.find(t=>t.slot==='voice')?.text??'');
  const [durations,setDurations]=useState<Record<string,number>>({});
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [status,setStatus]=useState('');
  const [progress,setProgress]=useState<{done:number;total:number}|null>(null);
  const pick=useRef<HTMLInputElement>(null),target=useRef<Slot>('voice');
  const route='/scenes/'+scene.id+'/sound/';
  const dirty=JSON.stringify(spec)!==JSON.stringify(data.spec);
  useEffect(()=>{if(data.version>base&&!dirty){setBase(data.version);setSpec(data.spec);}},[data,base,dirty]);
  const change=<K extends keyof SoundSpec>(key:K,value:SoundSpec[K])=>setSpec({...spec,[key]:value});
  const limited=!!busy||!!job;
  const invalidTrim=data.tracks.some(t=>{
    const timing=spec.timing?.[t.slot],duration=t.duration??durations[t.asset_id];
    return timing&&(timing.in<0||timing.at<0||timing.at>60||
      timing.out!=null&&timing.out<timing.in+.03-1e-8||duration!=null&&(timing.in>=duration||timing.out!=null&&timing.out>duration+.001));
  });
  async function act(label:string,op:string,value:unknown){
    setBusy(label);setError('');setStatus('');
    try{
      const r=await request<SceneSound&{reused?:boolean}>(route+op,value);
      if(op==='save'){setBase(r.version);setSpec(r.spec);setStatus('Effects and mix saved. Play motion to audition.');}
      if(op==='synthesize')setStatus(r.reused?'Existing track reused.':'Local sound job started.');
      if(op==='captions')setStatus('Captions saved. Check them in Scene Preview.');
      if(op==='remove')setStatus('Track detached. Its original asset was kept.');
    }catch(e){setError(e instanceof Error?e.message:'Sound action failed.');}
    finally{setBusy('');refresh();}
  }
  return <section className="panel artwork-panel sound-panel" aria-label="Effects and sound">
    <h2>{part==='effects'?'Camera & Visual Effects':part==='audio'?'Voice & Scene Audio':'Effects & Sound'}</h2>
    <p className="muted">{part==='effects'?'Choose one local effect preset and tune its color, intensity, position, speed and timing. Camera moves are set in the Motion Editor.':part==='audio'?'Add narration, ambience and one sound effect, then set timing and levels. Playback in the Motion Editor follows the scene clock.':'Choose one local effect and add up to three audio tracks. Playback in the Motion Editor follows the scene clock.'}</p>
    {error&&<p className="error" role="alert">{error}</p>}
    {status&&<p role="status">{status}</p>}
    {busy&&<Progress label={busy} done={progress&&progress.done<progress.total?progress.done:null} total={progress?.total}/>}
    {data.version>base&&<button onClick={()=>{setBase(data.version);setSpec(data.spec);}}>Load saved mix</button>}
    <fieldset className="creative-fields" disabled={limited||data.version>base}>
      <legend>{part==='effects'?'Effect':part==='audio'?'Mix':'Effect and mix'}</legend>
      {part!=='audio'&&<label>Effect preset<select aria-label="Effect preset" value={spec.effect} onChange={e=>change('effect',e.target.value as SoundSpec['effect'])}>{effects.map(x=><option key={x}>{x}</option>)}</select></label>}
      {part!=='audio'&&<label>Effect color<input type="color" value={spec.color} onChange={e=>change('color',e.target.value)}/></label>}
      {([['strength','Effect intensity',0,1,.01],['speed','Effect speed',.25,3,.05],['scale','Effect scale',.2,2,.05],['x','Effect X',0,1,.01],['y','Effect Y',0,1,.01],
        ['start','Effect start',0,60,.1],['duration','Effect duration',.25,60,.25],['voiceOffset','Voice start',0,30,.05],['voiceGain','Voice gain',0,1,.01],
        ['bedGain','Ambience gain',0,1,.01],['effectGain','Sound effect gain',0,1,.01]] as const).filter(([key])=>part==='all'||(['strength','speed','scale','x','y','start','duration'].includes(key)?part==='effects':part==='audio')).map(([key,label,min,max,step])=>
          <label key={key}>{label} <small>{spec[key].toFixed(2)}</small><input aria-label={label} type="range" min={min} max={max} step={step} value={spec[key]} onChange={e=>change(key,Number(e.target.value))}/></label>)}
      {part!=='effects'&&([['captions','Captions from local narration'],['speaker','Show prototype talking character'],['ducking','Lower ambience under the voice']] as const).map(([key,label])=>
        <label className="checkline" key={key}><input type="checkbox" checked={spec[key]} onChange={e=>change(key,e.target.checked)}/>{label}</label>)}
    </fieldset>
    {part!=='effects'&&!!data.tracks.length&&<details className="soft-details"><summary>Trim and align audio tracks</summary>
      <fieldset className="form" disabled={limited||data.version>base}><legend>Non-destructive audio timing</legend>
        <p className="muted">Each track plays only its chosen source range. Voice uses the Voice start control above; captions and lip sync follow the trimmed voice.</p>
        {data.tracks.map(t=>{
          const timing=spec.timing?.[t.slot]??defaultAudioTiming;
          const duration=t.duration??durations[t.asset_id];
          const w=audioWindow(spec,t.slot,duration);
          const patch=(diff:Partial<AudioTiming>)=>change('timing',{...spec.timing,[t.slot]:{...timing,...diff}});
          return <fieldset className="v2-values" key={t.id}><legend>{slotNames[t.slot]}</legend>
            {t.slot!=='voice'&&<label>Start in scene (seconds)<input type="number" min={0} max={60} step=".1" value={timing.at} onChange={e=>patch({at:Number(e.target.value)})}/></label>}
            <label>Trim in (seconds)<input type="number" min={0} max={duration??600} step=".01" value={timing.in} onChange={e=>patch({in:Number(e.target.value)})}/></label>
            <label>Trim out (seconds)<input type="number" min={0} max={duration??600} step=".01" value={timing.out??''} placeholder="End of file" onChange={e=>patch({out:e.target.value===''?null:Number(e.target.value)})}/></label>
            <label className="checkline"><input type="checkbox" checked={timing.muted} onChange={e=>patch({muted:e.target.checked})}/> Mute track</label>
            <small>{w.muted?'Muted':Number.isFinite(w.length)?(w.length.toFixed(2)+'s plays at '+w.start.toFixed(2)+'s'):'Plays from '+w.start.toFixed(2)+'s to the end of the file'}</small>
            <button type="button" onClick={()=>patch(defaultAudioTiming)}>Reset track timing</button>
            <AudioWaveform key={t.asset_id} asset={t.asset_id} duration={duration} trimIn={timing.in} trimOut={timing.out}/>
          </fieldset>;
        })}
      </fieldset>
    </details>}
    {part!=='effects'&&invalidTrim&&<p className="error" role="status">Check the trim points: keep them inside the source, with at least 0.03 seconds of audio.</p>}
    <div className="inline"><button disabled={limited||!dirty||data.version>base||(invalidTrim&&part!=='effects')} className="primary" onClick={()=>void act('Saving sound mix','save',{version:base,spec})}>Save effects and mix</button>
      {part!=='effects'&&<small>Combined gains: {Math.round((spec.voiceGain+spec.bedGain+spec.effectGain)*100)}% (maximum 100%)</small>}</div>
    {part!=='effects'&&<>
    <DialogueEditor scene={scene.id} sound={data} seconds={seconds} limited={limited} job={job} refresh={refresh}/>
    <label className="form">English local narration<textarea rows={3} maxLength={600} value={line} onChange={e=>setLine(e.target.value)}
      placeholder="The forest remembers every name."/></label>
    <div className="inline">
      <button disabled={limited||!line.trim()} onClick={()=>void act('Starting narration','synthesize',{slot:'voice',text:line})}>Synthesize local voice</button>
      <button disabled={limited} onClick={()=>void act('Starting ambience','synthesize',{slot:'bed',seconds})}>Create moonlit ambience</button>
    </div>
    <small>Local voice needs the English Flite SLT library. For a natural performance or another language, import your recording.</small>
    <input type="file" accept=".wav,.mp3,audio/wav,audio/mpeg" ref={pick} hidden onChange={async e=>{
      const file=e.target.files?.[0];if(!file)return;
      setError('');setStatus('');setBusy('Uploading sound track');setProgress({done:0,total:file.size});
      try{await uploadSound(scene.id,target.current,file,(done,total)=>setProgress({done,total}));setStatus('Sound track imported.');}
      catch(x){setError(x instanceof Error?x.message:'Could not import the track.');}
      finally{setBusy('');setProgress(null);refresh();}
    }}/>
    {data.tracks.find(t=>t.slot==='voice')&&<CaptionEditor key={data.version} data={data} limited={limited}
      save={cues=>void act('Saving captions','captions',{version:data.version,track:data.tracks.find(t=>t.slot==='voice')?.id,cues})}/>}
    {slots.map(slot=>{
      const t=data.tracks.find(row=>row.slot===slot);
      return <div className="source-row" key={slot}>
        <div className="line"><strong>{slotNames[slot]}</strong><button disabled={limited} onClick={()=>{target.current=slot;if(pick.current){pick.current.value='';pick.current.click();}}}>Import {slot}</button></div>
        {t&&<div className="inline"><audio aria-label={slotNames[slot]} controls preload="metadata" src={'/api/assets/'+t.asset_id} onLoadedMetadata={e=>{
          const seconds=e.currentTarget.duration;if(Number.isFinite(seconds))setDurations(d=>({...d,[t.asset_id]:seconds}));
        }}/>
          <button className="subtle" disabled={limited} onClick={()=>void act('Detaching track','remove',{slot})}>Detach</button></div>}
      </div>;
    })}
    </>}
  </section>;
}

function CaptionEditor({data,limited,save}:{data:SceneSound;limited:boolean;save:(value:Caption[])=>void}){
  const voice=data.tracks.find(t=>t.slot==='voice')!;
  const [cues,setCues]=useState<Caption[]>(voice.captions);
  const dirty=JSON.stringify(cues)!==JSON.stringify(voice.captions);
  const edit=(i:number,change:Partial<Caption>)=>setCues(rows=>rows.map((x,j)=>i===j?{...x,...change}:x));
  return <details className="soft-details"><summary>Edit captions</summary><fieldset className="form" disabled={limited}>
    <legend>Scene captions</legend>
    <p className="muted">Times are relative to the start of the voice recording. The mix’s Voice start offset is applied in Scene Preview and subtitle export.</p>
    {cues.map((cue,i)=><div className="v2-values" key={i}>
      <label>Caption {i+1}<input value={cue.text} maxLength={120} onChange={e=>edit(i,{text:e.target.value})}/></label>
      <label>Start (seconds)<input aria-label={'Caption '+(i+1)+' start'} type="number" min={0} max={voice.duration??60} step=".01" value={cue.start} onChange={e=>edit(i,{start:Number(e.target.value)})}/></label>
      <label>End (seconds)<input aria-label={'Caption '+(i+1)+' end'} type="number" min={0} max={voice.duration??60} step=".01" value={cue.end} onChange={e=>edit(i,{end:Number(e.target.value)})}/></label>
      <button onClick={()=>setCues(rows=>rows.filter((_,j)=>i!==j))}>Remove caption {i+1}</button>
    </div>)}
    <div className="inline"><button disabled={cues.length>=100||((cues.at(-1)?.end??0)+.03)>(voice.duration??60)} onClick={()=>{
      const start=cues.at(-1)?.end??0;setCues([...cues,{text:'',start,end:Math.min(voice.duration??60,start+2)}]);
    }}>Add caption</button>
    <button disabled={!dirty} onClick={()=>setCues(voice.captions)}>Discard caption edits</button>
    <button className="primary" disabled={!dirty} onClick={()=>save(cues)}>Save captions</button></div>
  </fieldset></details>;
}
