import { useMemo } from 'react';
import { AlertTriangle, ArrowRight, Ban, CircleCheck, Clapperboard, ClipboardCheck, Clock3, HardDrive, Layers, Link2, OctagonAlert, Smile, Users } from 'lucide-react';
import { inspectProduction } from '../shared/creative-review.ts';
import type { Area } from '../shared/creative-review.ts';
import type { CreativeConfig,Draft } from '../shared/creative.ts';
import type { ImageGenRequirement,ImageGenResult,LibraryEntry,Project } from '../shared/model.ts';

export function useProductionReview(draft:Draft|null,previous:Draft|null|undefined,config:CreativeConfig,project:Project,library:LibraryEntry[],requirements:ImageGenRequirement[],images:ImageGenResult[],existingSceneAssets:Record<string,boolean>){
  return useMemo(()=>draft?inspectProduction({draft,previous,config,kind:project.kind,concept:project.premise,library,requirements,images,existingSceneAssets}):null,
    [draft,previous,config,project.kind,project.premise,library,requirements,images,existingSceneAssets]);
}
type Report=NonNullable<ReturnType<typeof useProductionReview>>;
const minutes=(seconds:number)=>seconds?((Math.round(seconds/6)/10)+' min'):'0 min';
const places:Record<string,string>={scenes:'scene planning',identity:'visual identity',script:'script'};
const levels=[['Blocking','blocking',OctagonAlert,'Blocking'],['Warning','warning',AlertTriangle,'Warnings'],['Unsupported','unsupported',Ban,'Unsupported']] as const;
export function ReviewV2({report,draft,go,repair}:{report:Report;draft:Draft;go:(area:Area,sceneId?:string,shotId?:string)=>void;repair?:{count:number;backgrounds:number;motions:number;disabled:boolean;run:()=>void}}){
  const by=(severity:string)=>report.issues.filter(x=>x.severity===severity);
  const errors=by('Blocking').length;
  const list=(items:Report['issues'],tone:string)=><ul className="ready-issues">{items.map((item,i)=><li key={i} className={'ready-issue '+tone}>
    <span className="ready-issue-n" aria-hidden="true">{i+1}</span><span className="ready-issue-text">{item.text}</span>
    <button type="button" onClick={()=>go(item.area,item.sceneId,item.shotId)}>Go to {places[item.area]??'brief'} <ArrowRight size={14}/></button></li>)}</ul>;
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
    {repair&&<div className="ready-repair"><div><strong>Fix these scene planning issues</strong><small>Add {repair.backgrounds} full-shot {repair.backgrounds===1?'background':'backgrounds'} and convert {repair.motions} unsupported motion {repair.motions===1?'sequence':'sequences'} to frames. Existing actions and visual states stay in place. No images are generated.</small></div>
      <button type="button" className="primary" disabled={repair.disabled} onClick={repair.run}>Fix {repair.count===errors?'all ':''}{repair.count} {repair.count===1?'issue':'issues'} and save</button></div>}
    <div className="ready-counts">{levels.map(([severity,tone,Icon,label])=>{const n=by(severity).length;return <div key={severity} className={'ready-count '+tone+(n?' some':'')}><Icon size={16}/><strong>{n}</strong><small>{label}</small></div>;})}</div>
    {errors>0&&<div className="ready-block"><h4><OctagonAlert size={15}/> Fix these first</h4>{list(by('Blocking'),'blocking')}</div>}
    {levels.slice(1).map(([severity,tone,Icon,label])=>{const items=by(severity);return items.length?<details key={severity} className={'soft-details ready-more '+tone} open={!errors}>
      <summary><Icon size={15}/> {label} · {items.length}</summary>{list(items,tone)}</details>:null;})}
    <div className="ready-stats">{stats.map(([Icon,title,value,note])=><div key={title} className="ready-stat"><span className="asset-group-icon"><Icon size={15}/></span><div><strong>{title}</strong><p>{value}</p>{note&&<small>{note}</small>}</div></div>)}</div>
    <details className="soft-details"><summary><Link2 size={15}/> Asset dependencies · {report.assets.length}</summary><ul className="ready-assets">{report.assets.map(a=><li key={a.id+a.fingerprint}>
      <span className="chip">{a.status}</span><span className="ready-issue-text"><strong>{a.title}</strong><small>{a.category} · {a.uses.length} {a.uses.length===1?'shot':'shots'}</small></span>
      <button type="button" onClick={()=>go('scenes',a.uses[0]?.sceneId)}>Review affected scene</button>
    </li>)}</ul></details>
  </section>;
}
