import {useState} from 'react';
import {request} from './api.ts';
import {sceneTiming,estimateSeconds,speechOverlaps} from '../shared/speech-timing.ts';
import type {CueRow} from '../shared/speech-timing.ts';
import {SpeechRebalance} from './speech-rebalance.tsx';

type Scene={title:string;seconds:number;narration:string;dialogue:{speaker:string;line:string}[];production?:{id:string;shots:Shot[]}};
type Shot={id:string;title:string;seconds:number;fields:Record<string,string>;dialogue:{speakerId:string;line:string}[];sequences?:{id:string;kind:string;method:string;start:number;end:number;subjectId?:string;description?:string}[]};

export type TimingStatus='Fits'|'Warning'|'Rebalance available'|'Insufficient duration'|'Technical blocker'|'Not planned';

const cuesOf=(shot:Shot):CueRow[]=>(shot.sequences??[]).filter(x=>x.method==='audio'&&(x.kind==='narration'||x.kind==='dialogue'))
  .map(x=>({id:x.id,kind:x.kind as 'narration'|'dialogue',speaker:x.subjectId??null,start:x.start,end:x.end,shotId:shot.id}));

/** Shot-level estimate: its narration field and dialogue lines together. */
export function shotSpeech(shot:Shot){
  const text=[shot.fields?.Narration??'',...shot.dialogue.map(x=>x.line)].join(' ');
  const speech=estimateSeconds(text);
  return {speech,deficit:Math.max(0,speech-shot.seconds),surplus:Math.max(0,shot.seconds-speech)};
}

/** Scene status, from estimated speech only. Estimates never block approval. */
export function sceneStatus(scene:Scene,planned:boolean,transferable:number):TimingStatus{
  if(!planned)return 'Not planned';
  const t=sceneTiming(scene);
  const overlaps=(scene.production?.shots??[]).some(q=>speechOverlaps(cuesOf(q)).length>0);
  if(t.deficit>0)return transferable>=t.deficit?'Rebalance available':'Insufficient duration';
  if(overlaps)return 'Warning';
  return 'Fits';
}

/** Speech & Timing: an overview of planned timing, with scene and shot inspectors. Every correction runs through the deterministic preview. */
export function SpeechTimingWorkspace({projectId,scenes,plannedFlags,version,scriptApproved,disabled,onOpenPlanning,onKeep,onSaved,lastTiming}:{lastTiming?:LastTiming;projectId:string;scenes:Scene[];plannedFlags:boolean[];version:number;scriptApproved:boolean;disabled:boolean;onOpenPlanning:()=>void;onKeep?:()=>void;onSaved:(message:string)=>void}){
  const [filter,setFilter]=useState<'all'|'warnings'|'fits'|'unplanned'>('all');
  const [selected,setSelected]=useState(0);
  const [manual,setManual]=useState<number[]>(()=>scenes.map(x=>x.seconds));
  const [shotManual,setShotManual]=useState<number[]>(()=>scenes[selected]?.production?.shots.map(q=>q.seconds)??[]);
  const timing=scenes.map(scene=>sceneTiming(scene));
  const transferable=timing.reduce((n,t)=>n+t.surplus,0);
  const statuses=scenes.map((scene,i)=>sceneStatus(scene,plannedFlags[i]??false,transferable-timing[i]!.surplus));
  const shotWarnings=scenes.flatMap(s=>(s.production?.shots??[]).filter(q=>shotSpeech(q).deficit>0)).length;
  const cueWarnings=scenes.flatMap(s=>(s.production?.shots??[]).flatMap(q=>speechOverlaps(cuesOf(q)))).length;
  const totalSeconds=scenes.reduce((n,s)=>n+s.seconds,0),totalSpeech=timing.reduce((n,t)=>n+t.speech,0);
  // The length at which every shot has room for its speech; the same rule the server applies.
  const fittedSeconds=scenes.reduce((n,s)=>n+(s.production?.shots.length?s.production.shots.reduce((m,q)=>m+Math.max(q.seconds,shotSpeech(q).speech),0):Math.max(s.seconds,sceneTiming(s).speech)),0);
  const shown=scenes.map((_,i)=>i).filter(i=>filter==='all'||(filter==='warnings'&&['Warning','Rebalance available','Insufficient duration'].includes(statuses[i]!))||(filter==='fits'&&statuses[i]==='Fits')||(filter==='unplanned'&&statuses[i]==='Not planned'));
  const scene=scenes[selected];
  const shotsKey=scene?.production?.shots.map(q=>q.seconds).join(',')??'';
  const [shotKey,setShotKey]=useState(shotsKey);
  if(shotKey!==shotsKey){setShotKey(shotsKey);setShotManual(scene?.production?.shots.map(q=>q.seconds)??[]);}
  return <section className="speech-timing" aria-label="Speech and timing">
    <p className="muted">Timing here is calculated on this computer. No AI is used, and every change is previewed first.</p>
    <TimingNotice last={lastTiming}/>
    {scriptApproved&&plannedFlags.some(x=>!x)&&<RestorePlans projectId={projectId} version={version} disabled={disabled} onSaved={onSaved}/>}
    {fittedSeconds>totalSeconds&&<div className="speech-warnings" role="group" aria-label="Keep or lengthen">
      <strong>{shotWarnings} {shotWarnings===1?'shot has':'shots have'} more speech than time</strong>
      <small>Keep {totalSeconds}s and approve with these warnings, or lengthen the video to {fittedSeconds}s so every shot fits. No words change and no AI is used.</small>
      <div className="speech-timing-actions">
        <button type="button" disabled={!onKeep} onClick={onKeep}>Keep {totalSeconds}s</button>
        <SpeechRebalance projectId={projectId} version={version} disabled={disabled} onSaved={onSaved} params={{scope:'lengthen'}} label={`Lengthen to ${fittedSeconds}s`}/>
      </div>
    </div>}
    <div className="speech-timing-summary" role="group" aria-label="Project timing overview">
      <div><strong>{totalSeconds}s</strong><small>video duration</small></div>
      <div><strong>{totalSpeech}s</strong><small>estimated speech (145 words/min)</small></div>
      <div><strong>{scenes.length}</strong><small>scenes</small></div>
      <div><strong>{scenes.reduce((n,s)=>n+(s.production?.shots.length??0),0)}</strong><small>shots</small></div>
      <div><strong>{timing.filter(t=>t.deficit>0).length}</strong><small>scenes with warnings</small></div>
      <div><strong>{shotWarnings}</strong><small>shots with warnings</small></div>
      <div><strong>{cueWarnings}</strong><small>overlapping speech cues</small></div>
      <div><strong>{transferable}s</strong><small>estimated spare time (not all of it can move)</small></div>
    </div>
    <div className="speech-timing-filters" role="group" aria-label="Scene filter">
      {(['all','warnings','fits','unplanned'] as const).map(f=><button key={f} type="button" aria-pressed={filter===f} onClick={()=>setFilter(f)}>{({all:'All scenes',warnings:'With warnings',fits:'Without warnings',unplanned:'Unplanned'})[f]}</button>)}
    </div>
    <table className="speech-timing-table">
      <thead><tr><th scope="col">Scene</th><th scope="col">Length</th><th scope="col">Speech</th><th scope="col">Remaining or overflow</th><th scope="col">Status</th></tr></thead>
      <tbody>{shown.map(i=><tr key={i} aria-selected={selected===i}>
        <td><button type="button" className="text-button" onClick={()=>setSelected(i)}>{i+1}. {scenes[i]!.title}</button></td>
        <td>{scenes[i]!.seconds}s</td><td>{timing[i]!.speech}s</td>
        <td>{timing[i]!.deficit>0?`${timing[i]!.deficit}s over`:`${timing[i]!.surplus}s spare`}</td>
        <td><span className={'speech-status speech-status-'+statuses[i]!.replace(/ /g,'-').toLowerCase()}>{statuses[i]}</span></td></tr>)}</tbody>
    </table>
    {scene&&<div className="speech-timing-shots">
      <strong>{scene.title}: shots</strong>
      <table>
        <thead><tr><th scope="col">Shot</th><th scope="col">Start–end</th><th scope="col">Length</th><th scope="col">Speech</th><th scope="col">Status</th></tr></thead>
        <tbody>{(()=>{let at=0;return (scene.production?.shots??[]).map(q=>{const start=at;at+=q.seconds;const t=shotSpeech(q),overlaps=speechOverlaps(cuesOf(q)).length;return <tr key={q.id}>
          <td>{q.title}</td><td>{start}s–{at}s</td><td>{q.seconds}s</td><td>{t.speech}s</td>
          <td>{t.deficit>0?<span className="speech-status speech-status-warning">{t.deficit}s over</span>:overlaps?<span className="speech-status speech-status-warning">{overlaps} overlap{overlaps===1?'':'s'}</span>:<span className="speech-status speech-status-fits">Fits</span>}</td></tr>;});})()}</tbody>
      </table>
      <button type="button" onClick={onOpenPlanning}>Open in Scene &amp; Shot Planning</button>
    </div>}
    <div className="speech-timing-manual">
      <strong>Manual scene lengths</strong>
      <small>Enter a length for each scene. The total stays {totalSeconds}s and the change is previewed before it is saved.</small>
      <div className="speech-timing-grid">{scenes.map((s,i)=><label key={i}>{s.title}<input type="number" min={1} max={600} value={manual[i]??s.seconds} onChange={e=>setManual(manual.map((v,j)=>j===i?Number(e.target.value):v))}/></label>)}</div>
      <small className={manual.reduce((a,b)=>a+b,0)===totalSeconds?'muted':'warn-text'}>Entered total {manual.reduce((a,b)=>a+b,0)}s of {totalSeconds}s</small>
      <SpeechRebalance projectId={projectId} version={version} disabled={disabled||manual.reduce((a,b)=>a+b,0)!==totalSeconds} onSaved={onSaved} params={{targets:manual}} label="Preview manual scene lengths"/>
    </div>
    <div className="speech-timing-actions">
      <SpeechRebalance projectId={projectId} version={version} disabled={disabled} onSaved={onSaved} params={{scope:'scene'}} label="Rebalance Scene Timing"/>
      <SpeechRebalance projectId={projectId} version={version} disabled={disabled||!scene?.production?.shots?.length} onSaved={onSaved} params={{scope:'shot',sceneIndex:selected}} label="Rebalance Shots in Scene"/>
      <SpeechRebalance projectId={projectId} version={version} disabled={disabled} onSaved={onSaved} params={{scope:'all'}} label="Rebalance All Timing"/>
    </div>
    {scene?.production?.shots?.length?<div className="speech-timing-manual">
      <strong>Manual shot lengths: {scene.title}</strong>
      <small>The shots must add up to {scene.seconds}s. The scene length does not change.</small>
      <div className="speech-timing-grid">{scene.production.shots.map((q,j)=><label key={q.id}>{q.title}<input type="number" min={1} max={600} value={shotManual[j]??q.seconds} onChange={e=>setShotManual(shotManual.map((v,k)=>k===j?Number(e.target.value):v))}/></label>)}</div>
      <small className={shotManual.reduce((a,b)=>a+b,0)===scene.seconds?'muted':'warn-text'}>Entered total {shotManual.reduce((a,b)=>a+b,0)}s of {scene.seconds}s</small>
      <SpeechRebalance projectId={projectId} version={version} disabled={disabled||shotManual.reduce((a,b)=>a+b,0)!==scene.seconds} onSaved={onSaved} params={{shotTargets:shotManual,sceneIndex:selected}} label="Preview manual shot lengths"/>
    </div>:null}
    <p className="muted">Estimates use 145 words per minute and are not proof of generated audio length. Speech warnings never block approval.</p>
  </section>;
}

/** Review & Approval: timing status for the plan. Speech estimates are non-blocking; pending timing proposals are never applied here. */
export function TimingReviewSummary({scenes,plannedFlags,onOpen,lastTiming}:{lastTiming?:LastTiming;scenes:Scene[];plannedFlags:boolean[];onOpen:()=>void}){
  const timing=scenes.map(scene=>sceneTiming(scene));
  const transferable=timing.reduce((n,t)=>n+t.surplus,0);
  const statuses=scenes.map((scene,i)=>sceneStatus(scene,plannedFlags[i]??false,transferable-timing[i]!.surplus));
  const counts=(['Fits','Warning','Rebalance available','Insufficient duration','Not planned'] as TimingStatus[]).map(s=>[s,statuses.filter(x=>x===s).length] as const).filter(([,n])=>n>0);
  return <section className="timing-review" aria-label="Speech and timing status">
    <strong>Speech and timing</strong>
    <small>Estimated speech warnings do not block approval. Invalid technical timing does.</small>
    <ul>{counts.map(([s,n])=><li key={s}><span className={'speech-status speech-status-'+s.replace(/ /g,'-').toLowerCase()}>{s}</span> {n} scene{n===1?'':'s'}</li>)}</ul>
    <TimingNotice last={lastTiming}/>
    <button type="button" onClick={onOpen}>Open Speech &amp; Timing</button>
  </section>;
}

/** Offered when scenes count as unplanned: restores plans whose only change was timing, after showing which ones. */
function RestorePlans({projectId,version,disabled,onSaved}:{projectId:string;version:number;disabled:boolean;onSaved:(message:string)=>void}){
  const [found,setFound]=useState<{available:boolean;reason?:string;fromVersion?:number;scenes?:string[]}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function call(confirm:boolean){
    setBusy(true);setError('');
    try{const r=await request<NonNullable<typeof found>>(`/projects/${projectId}/creative/restore-receipts`,{version,confirm});if(confirm){setFound(null);onSaved('Scene plans restored. Nothing else changed.');}else setFound(r);}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <div className="speech-warnings">
    <strong>Some scenes count as unplanned</strong>
    <small>If only their timing changed, their plans can be restored without AI.</small>
    {found&&<p>{found.available?`Restore ${found.scenes?.join(', ')} from saved version ${found.fromVersion}? Wording, shots and lengths stay as they are now.`:found.reason}</p>}
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="inline">{found?.available?<><button type="button" onClick={()=>setFound(null)}>Cancel</button><button type="button" className="primary" disabled={disabled||busy} onClick={()=>void call(true)}>Restore scene plans</button></>:
      <button type="button" disabled={disabled||busy} onClick={()=>void call(false)}>Check scene plans</button>}</div>
  </div>;
}

type LastTiming={title:string;detail:string;created:number}|null;
/** The latest applied timing change, kept on the page as well as in notifications. */
function TimingNotice({last}:{last?:LastTiming}){
  return last?<div className="timing-notice" role="note" aria-label="Latest timing change">
    <strong>{last.title}</strong><small>{new Date(last.created).toLocaleString()}</small><p>{last.detail}</p>
  </div>:null;
}
