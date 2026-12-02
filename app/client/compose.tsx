import { AlertTriangle, Check } from 'lucide-react';
import type { Asset, Gate, Scene } from '../shared/model.ts';
import type { MotionRecord } from '../shared/motion.ts';
import type { SceneSound } from '../shared/sound.ts';
import type { Timeline } from '../shared/timeline.ts';
import type { ExportRecord } from '../shared/export.ts';

type Check={ok:boolean;label:string;detail:string};
/** Proportional timeline strip plus deterministic local checks. No AI request, no rating of artistic quality. */
export function CompositionReview({scenes,timeline,motion,sound,assets,planSeconds,exports,current,select,gate}:{
  scenes:Scene[];timeline?:Timeline;motion:Record<string,MotionRecord>;sound:Record<string,SceneSound>;assets:Asset[];
  planSeconds?:number;exports:ExportRecord[];current?:string;select:(id:string)=>void;gate:Gate;
}){
  const entry=(id:string)=>timeline?.entries.find(e=>e.id===id);
  const seconds=(s:Scene)=>entry(s.id)?.duration??s.duration??motion[s.id]?.spec.seconds??4;
  const rows=scenes.map(s=>({s,sec:Math.max(.25,seconds(s))}));
  const total=rows.reduce((n,r)=>n+r.sec,0);
  const avg=rows.length?total/rows.length:0;
  const missing=scenes.filter(s=>!assets.some(a=>a.id===s.asset_id));
  const unapproved=scenes.filter(s=>{const m=motion[s.id];return !m||m.approved==null||m.stale;});
  const silent=scenes.filter(s=>!(sound[s.id]?.tracks.some(t=>t.slot==='voice')||sound[s.id]?.dialogue?.some(c=>c.gain>0)));
  const captionGap=scenes.filter(s=>sound[s.id]?.spec.captions&&!(sound[s.id]?.tracks.some(t=>t.slot==='voice'&&t.captions.length)||sound[s.id]?.dialogue?.some(c=>c.gain>0&&c.caption)));
  const long=rows.filter(r=>avg>0&&r.sec>avg*2&&rows.length>2);
  const lastFull=exports.filter(e=>e.state==='completed'&&!e.options.sceneId).sort((a,b)=>b.updated-a.updated)[0];
  const stale=!!lastFull&&(lastFull.result?.timelineVersion??0)!==(timeline?.version??0);
  const checks:Check[]=[
    {ok:!!scenes.length&&!missing.length,label:'Media present',detail:missing.length?`Missing artwork or clip: ${missing.map(s=>s.title).join(', ')}.`:scenes.length?'Every scene has media.':'No scenes yet.'},
    {ok:!unapproved.length&&!!scenes.length,label:'Scene motion approved',detail:unapproved.length?`Not approved or out of date: ${unapproved.map(s=>s.title).join(', ')}. Return to Visuals & Animation.`:'All scene motion is approved and current.'},
    {ok:!planSeconds||Math.abs(total-planSeconds)<=Math.max(2,planSeconds*.2),label:'Duration',detail:`${total.toFixed(1)}s assembled${planSeconds?` against a ${planSeconds}s plan`:''}.`},
    {ok:!long.length,label:'Pacing',detail:long.length?`Much longer than average: ${long.map(r=>r.s.title).join(', ')}.`:'No scene is more than twice the average length.'},
    {ok:!captionGap.length,label:'Caption timing',detail:captionGap.length?`Captions are on but no timed narration exists for: ${captionGap.map(s=>s.title).join(', ')}.`:'Caption cues match the available narration.'},
    {ok:silent.length<scenes.length,label:'Narration',detail:silent.length===scenes.length?'No scene has narration yet (optional).':`${scenes.length-silent.length} of ${scenes.length} scenes have narration.`},
    {ok:!stale,label:'Render is current',detail:stale?'The timeline changed after the last full render. Export again.':lastFull?'Last full render matches this timeline.':'No full render yet.'},
  ];
  return <section className="panel form compose-review" aria-label="Composition overview">
    <div className="line"><div><h2>Composition</h2><p className="muted">Scenes in storyboard order, sized by length. Select a scene to preview or edit it below.</p></div><strong>{total.toFixed(1)}s</strong></div>
    <div className="inline compose-approval">
      {gate.compose?<span className="tag completed"><Check size={13}/> Composition approved</span>
        :<small className="muted">{gate.visuals?'Approve the composition from the bar below to unlock Export & Publish. Any later timeline edit asks for approval again.':'Every scene needs artwork and approved motion first.'}</small>}
    </div>
    <ol className="timeline-strip" aria-label="Timeline">{rows.map(({s,sec},i)=><li key={s.id} style={{flexGrow:sec}}>
      <button aria-pressed={s.id===current} title={`${s.title} · ${sec.toFixed(1)}s`} onClick={()=>select(s.id)}><b>{i+1}</b><span>{s.title}</span><small>{sec.toFixed(1)}s</small></button></li>)}</ol>
    <details><summary>Quality review ({checks.filter(c=>c.ok).length} of {checks.length} checks pass)</summary>
      <ul className="art-links quality-list">{checks.map(c=><li key={c.label}>{c.ok?<Check size={14} className="ready-ok"/>:<AlertTriangle size={14} className="warn-icon"/>} <strong>{c.label}</strong> · {c.detail}</li>)}</ul>
      <small className="muted">Local technical checks on saved data only. They don’t judge visual consistency, character continuity or story quality. Review those in the preview.</small>
    </details>
  </section>;
}
