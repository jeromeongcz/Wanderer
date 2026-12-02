import {CreativeError} from '../creative/providers.mjs';
import {generationScope,planAssets} from './assets.mjs';

const err=(code,text)=>new CreativeError(code,text);
export const isSequencePlan=draft=>!!draft?.scenes?.some(s=>s.production?.shots?.some(q=>q.sequences?.length));

export function createSequenceProduction({store,creative,imagegen,publish}){
  const {get,all,run}=store;
  store.exec(`
    CREATE TABLE IF NOT EXISTS sequence_frames(
      project_id TEXT NOT NULL REFERENCES projects(id), fingerprint TEXT NOT NULL,
      original_id TEXT NOT NULL REFERENCES assets(id), asset_id TEXT NOT NULL REFERENCES assets(id),
      updated INTEGER NOT NULL, approved INTEGER, PRIMARY KEY(project_id,fingerprint)
    );
    CREATE INDEX IF NOT EXISTS seq_image_candidates ON imagegen_results(project_id,json_extract(meta,'$.sequenceKey')) WHERE state!='discarded';
  `);
  function load(id){
    const project=get('SELECT id,format FROM projects WHERE id=?',id);
    if(!project)throw err(404,'Project not found.');
    const {draft,approved,config}=creative.read(id);
    if(!approved||!isSequencePlan(draft))throw err(409,'Approve a Creative Studio plan with shot sequences first.');
    const budgetText=config.details?.fields['Asset generation budget'];
    const budget=budgetText?.trim()?Number(budgetText):Infinity;
    const stored=all('SELECT * FROM sequence_frames WHERE project_id=?',id);
    const configQuality=config.quality;
    const plan=planAssets(draft,{format:project.format,quality:configQuality,budget,approvedAssets:stored.map(x=>({fingerprint:x.fingerprint,assetId:x.asset_id,approved:x.approved}))});
    const candidates=all(`SELECT r.id,r.meta,r.scene_id,a.mime FROM imagegen_results r JOIN assets a ON a.id=r.id
      WHERE r.project_id=? AND r.state!='discarded' AND json_extract(r.meta,'$.sequenceKey') IS NOT NULL ORDER BY r.rowid DESC`,id);
    const byKey=new Map();
    for(const c of candidates){
      const meta=JSON.parse(c.meta);
      const row={id:c.id,mime:c.mime,sceneId:c.scene_id,seconds:meta.seconds,alpha:meta.alpha,model:meta.model};
      const group=byKey.get(meta.sequenceKey)??[];
      if(group.length<8)group.push(row);
      byKey.set(meta.sequenceKey,group);
    }
    const bindings=new Map(stored.map(x=>[x.fingerprint,x]));
    const shots=draft.scenes.flatMap(s=>s.production.shots.map(q=>({id:q.id,sceneId:s.production.id,sceneTitle:s.title,title:q.title,seconds:q.seconds,sequences:q.sequences??[]})));
    return {project,draft,plan,shots,byKey,bindings,budget};
  }
  function inspect(id){
    const {plan,shots,byKey,bindings,budget}=load(id);
    return {...plan,shots,budget:Number.isFinite(budget)?budget:null,assets:plan.assets.map(x=>({...x,candidates:byKey.get(x.fingerprint)??[],binding:bindings.get(x.fingerprint)??null}))};
  }
  async function generate(id,body){
    const {project,plan,shots,byKey,bindings,budget}=load(id);
    const {sceneId,shotId,sequenceId,frame,confirm}=body??{};
    if(frame!==undefined&&(!sequenceId||!Number.isSafeInteger(frame)||frame<0))throw err(400,'Select one sequence and a valid frame.');
    if(sceneId&&!shots.some(q=>q.sceneId===sceneId)||shotId&&!shots.some(q=>q.id===shotId)||sequenceId&&!shots.some(q=>q.sequences.some(s=>s.id===sequenceId)))throw err(404,'Production scope not found.');
    const redo=body?.replace===true;
    if(redo&&(frame===undefined||!confirm))throw err(409,'Confirm an explicit frame replacement.');
    const selectable=generationScope(plan,{sceneId,shotId,sequenceId,frame,missingOnly:!redo});
    const rows=selectable.filter(x=>redo||(!byKey.has(x.fingerprint)&&!bindings.has(x.fingerprint)));
    if(rows.length+plan.assets.filter(x=>byKey.has(x.fingerprint)||bindings.has(x.fingerprint)).length>budget&&!redo)
      throw err(409,'This generation would exceed the saved image budget. Use a smaller scope or increase the budget in Creative Studio.');
    return imagegen.generateSequences(project,rows.map(x=>{
      const chosen=x.uses.find(u=>(!sceneId||sceneId===u.sceneId)&&(!shotId||shotId===u.shotId)&&(!sequenceId||sequenceId===u.sequenceId)&&(frame===undefined||frame===u.frame));
      const planned=shots.find(q=>q.id===chosen.shotId), seq=planned.sequences.find(s=>s.id===chosen.sequenceId);
      const link=get('SELECT scene_id FROM creative_scene_keys WHERE project_id=? AND plan_id=? AND present=1',id,chosen.sceneId);
      if(!link)throw err(409,'The production scene is no longer available.');
      return {...x,sceneId:link.scene_id,name:seq.name+' · frame '+(chosen.frame+1)};
    }),{confirm:confirm===true});
  }
  return {load,inspect,generate,isSequencePlan};
}
