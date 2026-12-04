import type {Draft} from './creative.ts';
import type {Sequence} from './sequences.ts';

type Shot=NonNullable<Draft['scenes'][number]['production']>['shots'][number];
type ShotInput=Pick<Shot,'id'|'seconds'|'fields'> & {sequences?:readonly Pick<Sequence,'id'|'kind'|'track'>[]};

export function safeBackground(shot:ShotInput, environment:string, used:ReadonlySet<string>=new Set()):Sequence|null{
  const background=shot.fields?.Background;
  const description=typeof background==='string'?background.trim():'';
  const existing=shot.sequences??[];
  // A partial background may express an intentional transition. Do not replace it or fill it by guessing.
  if(!environment||!description||existing.some(s=>s.kind==='background')||
    existing.length>=32||!Number.isFinite(shot.seconds)||shot.seconds<=0)return null;
  const stem='bg-'+shot.id.replace(/[^\w-]/g,'').slice(0,66);
  let id=stem, n=1;
  while(used.has(id)||existing.some(s=>s.id===id))id=stem+'-'+(++n);
  let track='background',t=1;
  while(existing.some(s=>s.track===track))track='background-'+(++t);
  return {id,name:'Background',kind:'background',subjectId:environment,track,start:0,end:shot.seconds,
    speed:1,loop:false,hold:false,method:'static',perspective:'',description:description.slice(0,500),
    action:'',positive:'',negative:'',alpha:false,poses:[],frameHint:1,continuity:'',reuseKey:''};
}

export function proposeSafeBackgrounds(source:Draft,shotId?:string){
  const draft=structuredClone(source),changes:{sceneId:string;shotId:string;title:string;description:string;seconds:number}[]=[];
  const used=new Set(draft.scenes.flatMap(s=>(s.production?.shots??[]).flatMap(q=>(q.sequences??[]).map(x=>x.id))));
  for(const s of draft.scenes){
    if(!s.production)continue;
    const matches=draft.environments.filter(e=>e.name===s.environment&&e.identity?.id);
    const environment=matches.length===1?matches[0]?.identity?.id:undefined;
    if(!environment)continue;
    for(const q of s.production.shots){
      if(shotId!==undefined&&q.id!==shotId)continue;
      const bg=safeBackground(q,environment,used);
      if(!bg)continue;
      used.add(bg.id);q.sequences=[bg,...(q.sequences??[])];
      changes.push({sceneId:s.production.id,shotId:q.id,title:q.title,description:bg.description,seconds:bg.end});
    }
  }
  return {draft,changes};
}
