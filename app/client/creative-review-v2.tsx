import { useMemo } from 'react';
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
export function ReviewV2({report,draft,go}:{report:Report;draft:Draft;go:(area:Area,sceneId?:string)=>void}){
  const errors=report.issues.filter(x=>x.severity==='Blocking').length;
  return <section className="panel form" aria-label="Production readiness">
    <h3>Production readiness</h3>
    <p><strong>{errors?errors+' blocking '+(errors===1?'issue':'issues'):'No blocking issues'}</strong> · {report.issues.filter(x=>x.severity==='Warning').length} warnings · {report.issues.filter(x=>x.severity==='Unsupported').length} unsupported requirements</p>
    <div className="direction-grid">
      <div><strong>Story</strong><p>{report.seconds}s · {draft.scenes.length} scenes · {report.shots} shots</p></div>
      <div><strong>Identities</strong><p>{draft.characters.length} characters · {draft.environments.length} environments · {draft.props?.length??0} props</p></div>
      <div><strong>Assets</strong><p>{report.assets.length} requirements · {report.existing} existing · {report.reusable} reusable · {report.newImages} new or replacement images</p></div>
      <div><strong>Variations</strong><p>{report.poses} poses · {report.expressions} expressions · {report.complexity} complexity</p></div>
      <div><strong>Local Draft generation estimate</strong><p>{minutes(report.time)} serial · about {minutes(report.timeSaved)} saved vs separate assets per shot</p>
        <small>{report.measured?report.measured+' recent measured Draft images':'Fallback: 3 minutes per Draft image, based on the 16 GB M1 Mac mini baseline'}. Model swaps, non-image work and competing memory use can add time.</small></div>
      <div><strong>Known reusable image storage</strong><p>{(report.storageBytes/1024/1024).toFixed(1)} MiB</p><small>New image sizes are unknown until generation.</small></div>
    </div>
    {!!report.issues.length&&<ul className="script-cards">{report.issues.map((item,i)=><li key={i}>
      <span className="chip">{item.severity}</span> {item.text} <button type="button" onClick={()=>go(item.area,item.sceneId)}>Go to {item.area==='scenes'?'scene planning':item.area==='identity'?'visual identity':item.area==='script'?'script':'brief'}</button>
    </li>)}</ul>}
    <details className="soft-details"><summary>Asset dependencies · {report.assets.length}</summary><ul className="script-cards">{report.assets.map(a=><li key={a.id+a.fingerprint}>
      <span className="chip">{a.status}</span> <strong>{a.title}</strong> · {a.category} · {a.uses.length} {a.uses.length===1?'shot':'shots'}
      <button type="button" onClick={()=>go('scenes',a.uses[0]?.sceneId)}>Review affected scene</button>
    </li>)}</ul></details>
  </section>;
}
