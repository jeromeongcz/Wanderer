import {canConfirmStill} from '../shared/motion-coverage.ts';
import { useMemo, type ReactNode } from 'react';
import { AlertTriangle, ArrowRight, Ban, CircleCheck, Clapperboard, ClipboardCheck, Clock3, HardDrive, Info, Layers, Link2, OctagonAlert, Smile, Users, Wrench } from 'lucide-react';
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
export function ReviewV2({report,draft,go,repair,repairDisabled,repairToolbar,approveAll,proposals,shotChecks,skipped,confirmStill}:{
  report:Report;draft:Draft;go:(area:Area,sceneId?:string,shotId?:string)=>void;
  repair?:(kind:NonNullable<Report['issues'][number]['repair']>,shotId:string)=>void;repairDisabled?:boolean;
  repairToolbar?:ReactNode;approveAll?:ReactNode;confirmStill?:(shotId:string)=>void;
  proposals?:ReadonlyMap<string,{title:string;button:ReactNode;details:ReactNode}>;
  shotChecks?:ReadonlyMap<string,ReactNode>;skipped?:ReadonlyMap<string,string>;
}){
  const by=(severity:string)=>report.issues.filter(x=>x.severity===severity);
  const errors=by('Blocking').length;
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
    return <li key={(item.id??item.text)+':'+i} className={'ready-issue '+tone}>
      <span className="ready-issue-n" aria-hidden="true">{i+1}</span>
      <span className="ready-issue-text">{item.text}{tone==='blocking'&&<small>{repairLabels[item.repairability??'review']}</small>}{proposal&&<small>Proposal ready — review and approve to apply.</small>}{reason&&!proposal&&<small><strong>Rejected — draft unchanged.</strong> {reason}</small>}{missingIntention&&<small>{item.repair==='motion'?'Propose the missing movement and visual progression with AI, or edit manually.':'Edit the intended movement manually.'} {target&&canConfirmStill(target)?'If the shot intentionally holds a still composition, confirm that decision instead.':''}</small>}</span>
      <div className="inline ready-issue-actions">
        {check}
        <button type="button" onClick={()=>go(item.area,item.sceneId,item.shotId)} >{missingIntention?'Edit manually':item.shotId?'Open affected shot':'Go to '+(places[item.area]??'brief')} <ArrowRight size={14}/></button>
        {(tone==='blocking'||item.repair==='motion')&&item.repair&&item.shotId&&repair&&<button type="button" disabled={repairDisabled} onClick={()=>repair(item.repair!,item.shotId!)}><Wrench size={14}/> {item.repair==='motion'?(proposal?'Review proposal':reason?'Review rejected repair':missingIntention?'Generate missing movement with AI':'Review AI repair'):'Review local repair'}</button>}
        {target&&canConfirmStill(target)&&confirmStill&&<button type="button" disabled={repairDisabled} onClick={()=>confirmStill(target.id)}>Confirm intentional still</button>}
        {proposal?.button}
      </div>{proposal&&<div className="ready-proposal-details">{proposal.details}</div>}
    </li>;
  })}</ul>;
  const blockingList=errors?list(by('Blocking'),'blocking'):null;
  const secondary=levels.slice(1).map(([severity,tone,Icon,label])=>{const items=by(severity);return {severity,tone,Icon,label,items,content:items.length?list(items,tone):null};});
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
    <div className="shots-head"><span className="shots-head-icon" aria-hidden="true"><ClipboardCheck size={18}/></span><div><h3>Production readiness</h3><small>Checked on this computer from your draft. No AI request.</small></div></div>
    <div className={'ready-banner '+(errors?'blocked':'clear')} role="status">
      <span className="ready-banner-icon" aria-hidden="true">{errors?<OctagonAlert size={26}/>:<CircleCheck size={26}/>}</span>
      <div><strong>{errors?errors+' blocking '+(errors===1?'issue':'issues'):'No blocking issues'}</strong>
        <small>{errors?'The plan cannot be approved until every blocking issue below is fixed.':'Nothing stops you from approving this plan.'}</small></div>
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
    {secondary.map(({severity,tone,Icon,label,items,content})=>{return items.length?<details key={severity} className={'soft-details ready-more '+tone} open={!errors&&severity!=='Info'}>
      <summary><Icon size={15}/> {label} · {items.length}</summary>{content}</details>:null;})}
    <div className="ready-stats">{stats.map(([Icon,title,value,note])=><div key={title} className="ready-stat"><span className="asset-group-icon"><Icon size={15}/></span><div><strong>{title}</strong><p>{value}</p>{note&&<small>{note}</small>}</div></div>)}</div>
    <details className="soft-details"><summary><Link2 size={15}/> Asset dependencies · {report.assets.length}</summary><ul className="ready-assets">{report.assets.map(a=><li key={a.id+a.fingerprint}>
      <span className="chip">{a.status}</span><span className="ready-issue-text"><strong>{a.title}</strong><small>{a.category} · {a.uses.length} {a.uses.length===1?'shot':'shots'}</small></span>
      <button type="button" onClick={()=>go('scenes',a.uses[0]?.sceneId)}>Review affected scene</button>
    </li>)}</ul></details>
  </section>;
}
