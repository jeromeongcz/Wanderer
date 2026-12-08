import {canConfirmStill,shotMotionSummary} from '../shared/motion-coverage.ts';
import { AiMark } from './ai-confirm.tsx';
import { useMemo, type ReactNode } from 'react';
import { AlertTriangle, ArrowRight, Ban, CircleCheck, Clapperboard, ClipboardCheck, Clock3, HardDrive, Info, Layers, Camera, MapPin, Move, Palette, Volume2, Link2, OctagonAlert, Smile, Users, Wrench } from 'lucide-react';
import { plannedFrames,stateProgression } from '../shared/sequences.ts';
import { inspectProduction } from '../shared/creative-review.ts';
import type { Area,Repairability } from '../shared/creative-review.ts';
import type { CreativeConfig,Draft } from '../shared/creative.ts';
import type { ImageGenRequirement,ImageGenResult,LibraryEntry,Project } from '../shared/model.ts';

export function useProductionReview(draft:Draft|null,previous:Draft|null|undefined,config:CreativeConfig,project:Project,library:LibraryEntry[],requirements:ImageGenRequirement[],images:ImageGenResult[],existingSceneAssets:Record<string,boolean>){
  return useMemo(()=>draft?inspectProduction({draft,previous,config,kind:project.kind,concept:project.premise,library,requirements,images,existingSceneAssets}):null,
    [draft,previous,config,project.kind,project.premise,library,requirements,images,existingSceneAssets]);
}
type Report=NonNullable<ReturnType<typeof useProductionReview>>;
const minutes=(seconds:number)=>seconds?((Math.round(seconds/6)/10)+' min'):'0 min';
const places:Record<string,string>={scenes:'scene planning',identity:'visual identity',script:'script'};
const repairLabels:Record<Repairability,string>={local:'Safe local fix',review:'Needs manual review',creative:'Creative decision · manual or optional AI',dependency:'Required input missing'};
const levels=[['Blocking','blocking',OctagonAlert,'Blocking'],['Warning','warning',AlertTriangle,'Warnings'],['Unsupported','unsupported',Ban,'Unsupported'],['Unverified','warning',AlertTriangle,'Capabilities not verified'],['Info','info',Info,'Informational notices']] as const;
export function ReviewV2({report,draft,go,repair,repairDisabled,repairToolbar,approveAll,proposals,shotChecks,skipped,confirmStill,viewRepair,quality,plannedSceneIds,editable,localRepair,sceneRepair,repairResults}:{
  report:Report;draft:Draft;go:(area:Area,sceneId?:string,shotId?:string)=>void;
  repair?:(kind:NonNullable<Report['issues'][number]['repair']>,shotId:string)=>void;repairDisabled?:boolean;
  viewRepair?:(shotId:string)=>void;
  repairToolbar?:ReactNode;approveAll?:ReactNode;confirmStill?:(shotId:string)=>void;
  quality:string;plannedSceneIds?:ReadonlySet<string>;editable:boolean;
  localRepair?:(scope:'blockers'|'motion',sceneId:string)=>void;sceneRepair?:(sceneId:string)=>void;
  repairResults?:ReadonlyMap<string,{approved?:boolean;usable:boolean;dismissed?:boolean;reason:string|null}>;
  proposals?:ReadonlyMap<string,{title:string;button:ReactNode;details:ReactNode}>;
  shotChecks?:ReadonlyMap<string,ReactNode>;skipped?:ReadonlyMap<string,string>;
}){
  const by=(severity:string)=>report.issues.filter(x=>x.severity===severity);
  const errors=by('Blocking').length;
  const warnings=by('Warning').length,unsupported=by('Unsupported').length,unverified=by('Unverified').length;
  const needsReview=warnings+unsupported+unverified;
  const matched=new Set<string>(),checkedShots=new Set<string>();
  const list=(items:Report['issues'],tone:string)=><ul className="ready-issues">{items.map((item,i)=>{
    const sequence=tone==='blocking'||item.repair==='motion'?item.sequenceId:undefined;
    const proposal=sequence&&!matched.has(sequence)?proposals?.get(sequence):undefined;
    if(proposal&&sequence)matched.add(sequence);
    const check=item.repair==='motion'&&item.shotId&&!checkedShots.has(item.shotId)?shotChecks?.get(item.shotId):undefined;
    if(check&&item.shotId)checkedShots.add(item.shotId);
    const reason=sequence?skipped?.get(sequence):undefined;
    const missingIntention=item.id?.includes('missing-motion-intention');
    const target=missingIntention?draft.scenes.flatMap(s=>s.production?.shots??[]).find(q=>q.id===item.shotId):undefined;
    const noProposal=!!reason&&/returned no (replacement|suggestion)/i.test(reason);
    const actionable=tone==='blocking'||item.repair==='motion';
    return <li key={(item.id??item.text)+':'+i} className={'ready-issue '+tone}>
      <span className="ready-issue-n" aria-hidden="true">{i+1}</span>
      <span className="ready-issue-text">{tone==='warning'&&<strong className="ready-warning-label"><AlertTriangle size={15}/> Needs attention · {item.severity==='Unverified'?'Verification needed':'Warning'}</strong>}{item.text}{tone==='blocking'&&<small>{repairLabels[item.repairability??'review']}</small>}{proposal&&<small>Proposal ready — review and approve to apply.</small>}{reason&&!proposal&&<small><strong>{noProposal?'No proposal returned':'Proposal rejected'} — draft unchanged.</strong> {reason}</small>}{missingIntention&&<small>{item.repair==='motion'?'Propose the missing movement and visual progression with AI, or edit manually.':'Edit the intended movement manually.'} {target&&canConfirmStill(target)?'If the shot intentionally holds a still composition, confirm that decision instead.':''}</small>}</span>
      <div className="inline ready-issue-actions">
        {check}
        <button type="button" onClick={()=>go(item.area,item.sceneId,item.shotId)} >{missingIntention?'Edit manually':item.shotId?'Open affected shot':'Go to '+(places[item.area]??'brief')} <ArrowRight size={14}/></button>
        {item.repair==='motion'&&item.shotId&&viewRepair&&(proposal||reason)&&<button type="button" disabled={repairDisabled} onClick={()=>viewRepair(item.shotId!)}>{proposal?'Review proposal':'View failed response'} · No AI</button>}
        {actionable&&item.repair&&item.shotId&&repair&&!proposal&&<button type="button" className={item.repair==='motion'?'primary':undefined} disabled={repairDisabled} onClick={()=>repair(item.repair!,item.shotId!)}>{item.repair==='motion'?<AiMark/>:<Wrench size={14}/>} {item.repair==='motion'?(reason?'Retry with AI':missingIntention?'Generate missing movement with AI':'Generate repair proposal with AI'):'Preview local repair'}</button>}
        {target&&canConfirmStill(target)&&confirmStill&&<button type="button" disabled={repairDisabled} onClick={()=>confirmStill(target.id)}>Confirm intentional still</button>}
        {proposal?.button}
      </div>{proposal&&<div className="ready-proposal-details">{proposal.details}</div>}
    </li>;
  })}</ul>;
  // Render each finding and pending approval exactly once. A finding with no
  // reliable scene ownership remains in project-level review.
  const sceneIds=new Set(draft.scenes.flatMap(s=>s.production?[s.production.id]:[]));
  const owner=(item:Report['issues'][number])=>{
    if(item.sceneId&&sceneIds.has(item.sceneId))return item.sceneId;
    const found=item.shotId?draft.scenes.filter(s=>s.production?.shots.some(q=>q.id===item.shotId)):[];
    return found.length===1?found[0]?.production?.id:undefined;
  };
  const groups=(items:Report['issues'])=>levels.map(([severity,tone,Icon,label])=>{
    const selected=items.filter(x=>x.severity===severity);
    return {severity,tone,Icon,label,items:selected,content:selected.length?list(selected,tone):null};
  });
  const projectIssues=report.issues.filter(x=>!owner(x));
  const blockingList=projectIssues.some(x=>x.severity==='Blocking')?list(projectIssues.filter(x=>x.severity==='Blocking'),'blocking'):null;
  const secondary=groups(projectIssues.filter(x=>x.severity!=='Blocking'));
  const sceneReviews=draft.scenes.map((s,i)=>{
    const id=s.production?.id;
    const planned=!plannedSceneIds||!!id&&plannedSceneIds.has(id);
    const shots=planned?s.production?.shots??[]:[];
    const shotIds=new Set(shots.map(q=>q.id));
    const sequenceIds=new Set(shots.flatMap(q=>(q.sequences??[]).map(seq=>seq.id)));
    const issues=id?report.issues.filter(x=>owner(x)===id):[];
    const sections=groups(issues);
    const pending=[...(proposals??[])].filter(([key])=>sequenceIds.has(key)&&!matched.has(key));
    pending.forEach(([key])=>matched.add(key));
    const checks=[...(shotChecks??[])].filter(([key])=>shotIds.has(key)&&!checkedShots.has(key));
    checks.forEach(([key])=>checkedShots.add(key));
    const results=[...(repairResults??[])].filter(([key])=>sequenceIds.has(key));
    const assets=planned?report.assets.filter(a=>a.uses.some(u=>u.sceneId===id)):[];
    const summary=shotMotionSummary(shots);
    const imageCount=shots.flatMap(q=>q.sequences??[]).reduce((n,seq)=>n+(seq.method==='frames'&&seq.actions?.some(a=>a.productionMethod==='frames'&&a.visualStates?.length)?seq.actions.reduce((sum,a)=>sum+(a.productionMethod==='frames'?a.visualStates?.length??0:0),0):plannedFrames(seq,quality).count),0);
    const audio=shots.flatMap(q=>(q.sequences??[]).filter(seq=>seq.method==='audio'));
    const count=(severity:Report['issues'][number]['severity'])=>issues.filter(x=>x.severity===severity).length;
    const local=(scope:'blockers'|'motion')=>new Set(issues.filter(x=>x.repairability==='local'&&x.repairId&&(scope==='blockers'?x.severity==='Blocking':x.text.startsWith('Animation readiness:'))).map(x=>x.repairId)).size;
    return {s,i,id,planned,shots,issues,sections,pending,checks,results,assets,summary,imageCount,audio,count,local};
  });
  const unmatched=[...(proposals??[])].filter(([id])=>!matched.has(id));
  const unmatchedChecks=[...(shotChecks??[])].filter(([id])=>!checkedShots.has(id));
  const stats=[
    [Clapperboard,'Story',`${report.seconds}s · ${draft.scenes.length} scenes · ${report.shots} shots`,null],
    [Users,'Identities',`${draft.characters.length} characters · ${draft.environments.length} environments · ${draft.props?.length??0} props`,null],
    [Layers,'Assets',`${report.assets.length} requirements · ${report.existing} existing · ${report.reusable} reusable · ${report.newImages} new or replacement images`,null],
    [Smile,'Variations',`${report.poses} poses · ${report.expressions} expressions · ${report.complexity} complexity`,null],
    [Clock3,'Local Draft generation estimate',`${minutes(report.time)} serial · about ${minutes(report.timeSaved)} saved vs separate assets per shot`,
      `${report.measured?report.measured+' recent measured Draft images':'Fallback: 3 minutes per Draft image, based on the 16 GB M1 Mac mini baseline'}. Model swaps, non-image work and competing memory use can add time.`],
    [HardDrive,'Known reusable image storage',`${(report.storageBytes/1024/1024).toFixed(1)} MiB`,'New image sizes are unknown until generation.'],
  ] as const;
  return <section className="panel form ready" aria-label="Production readiness">
    <div className="shots-head"><span className="shots-head-icon" aria-hidden="true"><ClipboardCheck size={18}/></span><div><h3>Production readiness</h3><small>Creative plan checks only · No AI request. Artwork and playback are verified in production.</small></div></div>
    <div className={'ready-banner '+(errors?'blocked':needsReview?'review-needed':'clear')} role="status">
      <span className="ready-banner-icon" aria-hidden="true">{errors?<OctagonAlert size={26}/>:needsReview?<AlertTriangle size={26}/>:<CircleCheck size={26}/>}</span>
      <div><strong>{errors?errors+' blocking '+(errors===1?'issue':'issues'):needsReview?needsReview+' production '+(needsReview===1?'concern needs':'concerns need')+' attention':'No blocking issues'}</strong>{!errors&&needsReview>0&&<span className="ready-nonblocking-label">No blocking issues</span>}
        <small>{errors?'Resolve the blocking issues before approving the creative plan.':needsReview?'Review and fix these findings where needed before approving. Warnings do not prevent creative approval.':'No outstanding validation concerns. Generated artwork and playback still need verification.'}</small></div>
    </div>
    <div className="ready-counts">{levels.map(([severity,tone,Icon,label])=>{const n=by(severity).length;return <div key={severity} className={'ready-count '+tone+(n?' some':'')}><Icon size={16}/><strong>{n}</strong><small>{label}</small></div>;})}</div>
    {(errors>0||unmatched.length>0||!!repairToolbar)&&<section className="ready-block" aria-label={errors?'Fix these first':'Motion repair controls'}>
      {errors>0&&<div className="repair-header"><h4><OctagonAlert size={15}/> Fix these first</h4>{approveAll}</div>}
      {errors>0&&<p className="muted">{report.blockerCounts.local} safe local · {report.blockerCounts.review} manual review · {report.blockerCounts.creative} creative judgment · {report.blockerCounts.dependency} missing input</p>}
      {repairToolbar}
      {blockingList}
      {!!unmatched.length&&<ul className="ready-issues">{unmatched.map(([id,p])=><li className="ready-issue" key={id}><span className="ready-issue-text">{p.title}<small>Needs approval</small></span>{p.button}<div className="ready-proposal-details">{p.details}</div></li>)}</ul>}
      {!!unmatchedChecks.length&&<div className="inline">{unmatchedChecks.map(([id,check])=><span key={id}>{check}</span>)}</div>}
    </section>}
    {projectIssues.length>0&&<h3>Project-level findings</h3>}
    {secondary.map(({severity,tone,Icon,label,items,content})=>{return items.length?<details key={severity} className={'soft-details ready-more '+tone} open={!errors&&severity!=='Info'}>
      <summary><Icon size={15}/> {label} · {items.length}</summary>{content}</details>:null;})}
    <section className="form" aria-label="Scene-by-scene review">
      <div><h3>Scene-by-scene review</h3><small>Resolve issues in the affected scene. Expand production details only when needed. Shared artwork may appear in more than one scene.</small></div>
      <ol className="review-timeline">{sceneReviews.map(({s,i,id,planned,shots,issues,sections,pending,checks,results,assets,summary,imageCount,audio,count,local})=>{
        const pendingCount=[...(proposals??[])].filter(([key])=>shots.some(q=>q.sequences?.some(seq=>seq.id===key))).length;
        const rejectedIds=new Set([...results.filter(([,r])=>!r.usable&&!r.dismissed).map(([key])=>key),...[...(skipped??[])].filter(([key])=>shots.some(q=>q.sequences?.some(seq=>seq.id===key))).map(([key])=>key)]);
        const rejected=rejectedIds.size;
        const applied=results.filter(([,r])=>r.approved).length;
        const dismissed=results.filter(([,r])=>r.dismissed).length;
        const sceneAi=new Set(issues.filter(x=>x.repair==='motion'&&x.shotId).map(x=>x.shotId)).size>1;
        const animated=shots.filter(q=>shotMotionSummary([q]).animated).length;
        const still=shots.filter(q=>shotMotionSummary([q]).still).length;
        return <li key={id??i}><span className="num">{i+1}</span><section className="review-card form" aria-label={'Scene review: '+s.title}>
          <div className="card-head"><strong>{s.title}</strong><span className="chip"><Clock3 size={12}/> {s.seconds}s</span><span className="chip"><MapPin size={12}/> {s.environment}</span></div>
          {s.beat&&<p className="muted">{s.beat}</p>}
          {!planned?<p>Awaiting shot planning</p>:<>
            <div className="stat-row" aria-label="Scene production counts">
              <span className="chip"><Camera size={13}/> {shots.length} {shots.length===1?'shot':'shots'}</span>
              <span className="chip"><Palette size={13}/> {imageCount} planned {imageCount===1?'image':'images'}</span>
              <span className="chip"><Move size={13}/> {summary.movements} movements · {summary.fullFrameStates} full-frame states</span>
              <span className="chip">{animated} animated · {still} still{shots.length-animated-still>0?' · '+(shots.length-animated-still)+' other/review':''}</span>
              <span className="chip"><Volume2 size={13}/> {audio.length} audio cues · {audio.filter(c=>c.kind==='dialogue').length} dialogue · {audio.filter(c=>c.kind==='narration').length} narration</span>
            </div>
            <div className="stat-row" aria-label="Scene findings and repairs">
              {levels.filter(([severity])=>count(severity)>0).map(([severity,tone,Icon,label])=><span key={severity} className={'ready-count '+tone+' some'}><Icon size={14}/><strong>{count(severity)}</strong><small>{label}</small></span>)}
              {!issues.some(x=>x.severity!=='Info')&&<span className="chip"><CircleCheck size={14}/> {planned?'No issues to resolve':'Not planned yet'}</span>}
              {!!pendingCount&&<span className="chip">{pendingCount} ready to approve</span>}
              {!!rejected&&<span className="chip">{rejected} rejected</span>}
              {!!applied&&<span className="chip">{applied} applied</span>}
              {!!dismissed&&<span className="chip">{dismissed} dismissed</span>}
            </div>
            <details className="soft-details"><summary>Shots, artwork, motion &amp; audio · {shots.length}</summary>
              <ol className="ready-assets">{shots.map((q,j)=>{
                const motion=shotMotionSummary([q]);
                const cues=(q.sequences??[]).filter(seq=>seq.method==='audio');
                const visual=(q.sequences??[]).filter(seq=>seq.fullFrame&&['static','frames'].includes(seq.method));
                const plannedImages=(q.sequences??[]).reduce((n,seq)=>n+(seq.method==='frames'&&seq.actions?.some(a=>a.productionMethod==='frames'&&a.visualStates?.length)?seq.actions.reduce((sum,a)=>sum+(a.productionMethod==='frames'?a.visualStates?.length??0:0),0):plannedFrames(seq,quality).count),0);
                return <li key={q.id}><div className="ready-issue-text"><strong>Shot {j+1} · {q.title}</strong><small>{q.seconds}s · {q.camera} · {plannedImages} planned {plannedImages===1?'image':'images'} · {motion.movements} movements · {motion.fullFrameStates} full-frame states{motion.actions?' · '+motion.actions+' structured actions':''} · {cues.length} audio cues</small>
                  {q.fields.Framing&&<small>Framing: {q.fields.Framing}</small>}
                  {q.fields.Objective&&<small>Objective: {q.fields.Objective}</small>}
                  {visual.map(seq=><details key={seq.id} className="soft-details"><summary>{seq.method==='static'?'Still artwork':'Visual progression · '+seq.poses.length+' states'}</summary>{seq.method==='static'?<p>{seq.description}</p>:<ol>{stateProgression(seq).map(state=><li key={state.stateId}>{state.at}s · {state.state}</li>)}</ol>}</details>)}
                  {(q.motionIntents??[]).map(m=><small key={m.id}>Movement: {m.visible} · {m.start}–{m.end}s · {m.importance}</small>)}
                  {cues.map(cue=><small key={cue.id}>{cue.kind}: {cue.description||cue.name} · {cue.start}–{cue.end}s</small>)}</div>
                  <button type="button" onClick={()=>go('scenes',id,q.id)}>Open shot</button></li>;
              })}</ol>
            </details>
            <details className="soft-details"><summary>Artwork dependencies · {assets.length} requirements · {assets.filter(a=>a.status==='Existing'||a.status==='Reusable').length} existing or reusable</summary>
              <ul className="ready-assets">{assets.map(a=><li key={a.id+a.fingerprint}><span className="chip">{a.status}</span><span className="ready-issue-text"><strong>{a.title}</strong><small>{a.category} · {a.uses.filter(u=>u.sceneId===id).length} shot uses in this scene</small></span></li>)}</ul>
              <small>Planned artwork and compatible assets do not verify final image or animation quality.</small>
            </details>
          </>}
          {id&&localRepair&&(local('blockers')>0||local('motion')>0)&&<div className="inline ready-issue-actions">
            {local('blockers')>0&&<button type="button" disabled={repairDisabled} onClick={()=>localRepair('blockers',id)}>Preview scene blocker fixes ({local('blockers')}) · No AI</button>}
            {local('motion')>0&&<button type="button" disabled={repairDisabled} onClick={()=>localRepair('motion',id)}>Preview scene motion fixes ({local('motion')}) · No AI</button>}
          </div>}
          {id&&sceneRepair&&sceneAi&&<button type="button" disabled={repairDisabled} onClick={()=>sceneRepair(id)}>Select scene shots for batch repair · No AI</button>}
          {sections.map(({severity,tone,Icon,label,items,content})=>items.length?<details key={severity} className={'soft-details ready-more '+tone} open={severity==='Blocking'||severity==='Warning'}><summary><Icon size={15}/> {label} · {items.length}</summary>{content}</details>:null)}
          {!issues.length&&planned&&<small>No scene-specific findings. Artwork and playback still require verification.</small>}
          {!!pending.length&&<ul className="ready-issues">{pending.map(([key,p])=><li key={key} className="ready-issue"><span className="ready-issue-text">{p.title}<small>Ready for approval</small></span>{p.button}<div className="ready-proposal-details">{p.details}</div></li>)}</ul>}
          {!!checks.length&&<div className="inline">{checks.map(([key,check])=><span key={key}>{check}</span>)}</div>}
          {(results.length>0||rejected>0)&&<details className="soft-details"><summary>Scene repair results · {applied} applied · {rejected} rejected · {dismissed} dismissed · {pendingCount} pending</summary>
            <ul className="ready-assets">{results.map(([key,r])=><li key={key}><div className="ready-issue-text"><strong>{shots.flatMap(q=>q.sequences??[]).find(seq=>seq.id===key)?.name??'Production sequence'}</strong><small>{r.approved?'Applied':r.dismissed?'Dismissed':r.usable?'Ready for approval':'Rejected · draft unchanged'}{r.reason?' — '+r.reason:''}</small></div></li>)}{[...rejectedIds].filter(key=>!results.some(([id])=>id===key)).map(key=><li key={key}><div className="ready-issue-text"><strong>{shots.find(q=>q.sequences?.some(seq=>seq.id===key))?.title??'Production sequence'}</strong><small>{skipped?.get(key)} Draft unchanged.</small></div></li>)}</ul>
          </details>}
          {editable&&<div className="inline"><button type="button" onClick={()=>go('script',id)}>Edit script</button><button type="button" onClick={()=>go('scenes',id)}>Plan scene</button></div>}
        </section></li>;
      })}</ol>
    </section>
    <details className="soft-details"><summary>Project production estimates &amp; totals</summary><div className="ready-stats">{stats.map(([Icon,title,value,note])=><div key={title} className="ready-stat"><span className="asset-group-icon"><Icon size={15}/></span><div><strong>{title}</strong><p>{value}</p>{note&&<small>{note}</small>}</div></div>)}</div>
    <details className="soft-details"><summary><Link2 size={15}/> Asset dependencies · {report.assets.length}</summary><ul className="ready-assets">{report.assets.map(a=><li key={a.id+a.fingerprint}>
      <span className="chip">{a.status}</span><span className="ready-issue-text"><strong>{a.title}</strong><small>{a.category} · {a.uses.length} {a.uses.length===1?'shot':'shots'}</small></span>
      <button type="button" onClick={()=>go('scenes',a.uses[0]?.sceneId)}>Review affected scene</button>
    </li>)}</ul></details></details>
  </section>;
}
