import { BadgeCheck, Camera, Check, Mic, Move, Palette, User } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Asset, Scene } from '../shared/model.ts';
import type { MotionRecord } from '../shared/motion.ts';
import type { SceneSound } from '../shared/sound.ts';

export type VTab='visuals'|'motion'|'character'|'effects'|'audio'|'approve';
export const vtabs:[VTab,string,LucideIcon,string][]=[['visuals','Generate Visuals',Palette,'Artwork & assets'],['motion','Motion Editor',Move,'Timeline & subjects'],
  ['character','Character Animation',User,'What is supported'],['effects','Camera & Effects',Camera,'Presets & lighting'],
  ['audio','Voice & Audio',Mic,'Narration & sound'],['approve','Scene Preview & Approval',BadgeCheck,'Readiness']];

/** What character animation Wanderer really does today. Nothing here is faked or implied. */
export function CharacterAnimation({openTab}:{openTab:(t:VTab)=>void}){
  const rows:[string,string,string][]=[
    ['Breathing, hovering, swimming, walking, running, gesture, awakening','Available','Deterministic rig actions on a character or object layer, set per subject in the Motion Editor.'],
    ['Per-subject entrance and exit','Available','Fade or slide in and out for each subject, not only the whole scene.'],
    ['Prototype talking mouth','Prototype','From local English narration timing. Enable “Show prototype talking character” in Voice & Audio.'],
    ['Facial expressions and blinking','Not implemented','Needs layered character art with separate eyes and mouth. Not simulated.'],
    ['Head and body movement, hair, clothing, secondary motion','Not implemented','Only whole-layer motion exists today. Camera movement and parallax are not character animation.'],
    ['Dialogue lip-sync for other languages','Not implemented','Local timing is English-only; import a recording for other languages.'],
  ];
  return <section className="panel form character-panel" aria-label="Character animation">
    <h2>Character Animation</h2>
    <p className="muted">Only the capabilities below are real. Unsupported items are listed so they aren’t mistaken for finished features.</p>
    <ul className="capability-list">{rows.map(([name,state,note])=><li key={name}>
      <div className="line"><strong>{name}</strong><span className={'tag '+(state==='Available'?'completed':state==='Prototype'?'':'limit')}>{state}</span></div><small className="muted">{note}</small></li>)}</ul>
    <div className="inline"><button className="primary" onClick={()=>openTab('motion')}>Open Motion Editor</button><button onClick={()=>openTab('audio')}>Voice &amp; Audio</button></div>
  </section>;
}

/** Per-scene readiness from saved data only: artwork, approved current motion and audio. */
export function SceneApproval({scenes,asset,motion,sound,current,select,openTab}:{scenes:Scene[];asset:(s:Scene)=>Asset|undefined;
  motion:Record<string,MotionRecord>;sound:Record<string,SceneSound>;current?:string;select:(id:string)=>void;openTab:(t:VTab)=>void}){
  const rows=scenes.map(s=>{
    const m=motion[s.id];
    const art=!!asset(s),moved=!!m&&m.approved!=null&&!m.stale,audio=!!(sound[s.id]?.tracks.length||sound[s.id]?.dialogue?.length);
    return {s,art,moved,audio,ready:art&&moved};
  });
  const ready=rows.filter(r=>r.ready).length;
  const mark=(ok:boolean,no:string)=>ok?<span className="ready-ok"><Check size={14}/> Done</span>:<span className="muted">{no}</span>;
  return <section className="panel form" aria-label="Scene approval">
    <div className="line"><div><h2>Scene Preview &amp; Approval</h2><p className="muted">The large preview above shows the selected scene. A scene is ready when it has artwork and an approved, current motion draft. Audio is optional.</p></div>
      <strong>{ready} of {scenes.length} ready</strong></div>
    {!scenes.length&&<p>Approve the creative plan or add a scene to begin.</p>}
    <ol className="review-scenes">{rows.map(({s,art,moved,audio,ready:ok},i)=><li key={s.id} className={s.id===current?'current':''}>
      <div className="line"><strong>{i+1}. {s.title}</strong>{ok?<span className="tag completed">Ready</span>:<span className="tag">In progress</span>}</div>
      <div className="inline"><span>Artwork: {mark(art,'missing')}</span><span>Motion: {mark(moved,'not approved')}</span><span>Audio: {mark(audio,'none')}</span></div>
      <div className="inline"><button onClick={()=>select(s.id)}>Preview</button>
        {!art&&<button onClick={()=>{select(s.id);openTab('visuals');}}>Add artwork</button>}
        {art&&!moved&&<button onClick={()=>{select(s.id);openTab('motion');}}>Review motion</button>}
        {art&&moved&&<button onClick={()=>{select(s.id);openTab('motion');}}>Correct</button>}</div>
    </li>)}</ol>
  </section>;
}
