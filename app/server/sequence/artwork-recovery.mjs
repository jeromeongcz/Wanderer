import {createHash} from 'node:crypto';

const imageKinds=new Set(['background','midground','foreground','character','expression','face','mouth','object']);
const still=sequence=>({...sequence,method:'static',frameHint:1,poses:[],loop:false,hold:true,
  alpha:sequence.kind!=='background',reuseKey:'',
  positive:[sequence.positive,sequence.action].filter(Boolean).join(', ').slice(0,650)});

// Older approved plans could contain no image-producing sequences despite having art directions.
// Derive production-only layers, leaving the saved creative plan and version untouched.
export function recoverArtwork(draft){
  const recovered=[];
  const ids=new Set(draft.scenes.flatMap(s=>(s.production?.shots??[]).flatMap(q=>(q.sequences??[]).map(t=>t.id))));
  const scenes=draft.scenes.map(scene=>{
    if(!scene.production||!scene.art?.trim())return scene;
    const shots=scene.production.shots.map(shot=>{
      const source=shot.sequences??[];
      if(!source.length||source.some(s=>imageKinds.has(s.kind)&&['static','frames','rig','layered','unsupported'].includes(s.method)))return shot;
      const fallback=source.map(s=>s.method==='procedural'&&imageKinds.has(s.kind)?still(s):s);
      if(!fallback.some(s=>s.kind==='background'&&s.method==='static'&&s.start===0&&s.end===shot.seconds)){
        const environment=draft.environments.find(x=>x.name===scene.environment);
        const seed='artwork-'+createHash('sha256').update(scene.production.id+':'+shot.id).digest('hex').slice(0,20);
        let id=seed;
        for(let n=1;ids.has(id);n++)id=seed+'-'+n;
        ids.add(id);
        fallback.unshift({id,name:'Scene background',kind:'background',subjectId:environment?.identity?.id??'',
          track:'background',start:0,end:shot.seconds,speed:1,loop:false,hold:true,method:'static',
          perspective:[shot.fields?.Framing,shot.fields?.['Camera angle'],scene.shot].filter(Boolean).join(', ').slice(0,240),
          description:[environment?.description,scene.art].filter(Boolean).join('. ').slice(0,650),
          action:'',positive:shot.fields?.Lighting??'',negative:'',alpha:false,poses:[],frameHint:1,continuity:'',reuseKey:''});
      }
      recovered.push(shot.id);
      return {...shot,sequences:fallback};
    });
    return {...scene,production:{...scene.production,shots}};
  });
  return {draft:recovered.length?{...draft,scenes}:draft,recovered};
}
