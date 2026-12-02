import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {describeFrame} from './prepare.mjs';
import {CreativeError} from '../creative/providers.mjs';
import {generationScope,planAssets} from './assets.mjs';

const err=(code,text)=>new CreativeError(code,text);
export const isSequencePlan=draft=>!!draft?.scenes?.some(s=>s.production?.shots?.some(q=>q.sequences?.length));

export function createSequenceProduction({store,creative,imagegen,publish,media,lock,exporter}){
  const {get,all,run,tx}=store;
  const active=new Map();
  store.exec(`
    CREATE TABLE IF NOT EXISTS sequence_frames(
      project_id TEXT NOT NULL REFERENCES projects(id), fingerprint TEXT NOT NULL,
      original_id TEXT NOT NULL REFERENCES assets(id), asset_id TEXT NOT NULL REFERENCES assets(id),
      updated INTEGER NOT NULL, approved INTEGER, PRIMARY KEY(project_id,fingerprint)
    );
    CREATE TABLE IF NOT EXISTS sequence_frame_versions(
      project_id TEXT NOT NULL REFERENCES projects(id), fingerprint TEXT NOT NULL,
      original_id TEXT NOT NULL REFERENCES assets(id), asset_id TEXT NOT NULL REFERENCES assets(id),
      geometry TEXT NOT NULL, digest TEXT NOT NULL, created INTEGER NOT NULL,
      PRIMARY KEY(project_id,fingerprint,original_id)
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
      WHERE r.project_id=? AND r.state!='discarded' AND json_extract(r.meta,'$.sequenceKey') IS NOT NULL AND json_extract(r.meta,'$.matteOf') IS NULL ORDER BY r.rowid DESC`,id);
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
    const versions=all('SELECT * FROM sequence_frame_versions WHERE project_id=? ORDER BY rowid DESC',id);
    const byVersion=new Map(versions.map(v=>[v.fingerprint+':'+v.original_id,{...v,geometry:JSON.parse(v.geometry)}]));
    return {project,draft,plan,shots,byKey,bindings,budget,byVersion};
  }
  function inspect(id){
    const {plan,shots,byKey,bindings,budget,byVersion}=load(id);
    return {...plan,shots,budget:Number.isFinite(budget)?budget:null,assets:plan.assets.map(x=>({...x,candidates:(byKey.get(x.fingerprint)??[]).map(c=>({...c,prepared:byVersion.get(x.fingerprint+':'+c.id)??null})),binding:bindings.get(x.fingerprint)??null}))};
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
  async function processFrame(asset,candidate){
    const original=await readFile(join(media,candidate.id));
    let geometry,assetId=candidate.id,bytes=original;
    try{geometry=describeFrame(bytes,asset.alpha);}catch(e){
      if(!asset.alpha||candidate.alpha)throw e;
      const derived=await imagegen.removeBackground(candidate.id);
      assetId=derived.id;bytes=await readFile(join(media,assetId));
      geometry=describeFrame(bytes,true);
    }
    return {geometry,assetId,digest:createHash('sha256').update(asset.alpha?bytes:original).digest('hex')};
  }
  function scopedAssets(plan,scope){
    const {sceneId,shotId,sequenceId,fingerprint}=scope??{};
    return plan.assets.filter(a=>(!fingerprint||a.fingerprint===fingerprint)&&a.uses.some(u=>
      (!sceneId||u.sceneId===sceneId)&&(!shotId||u.shotId===shotId)&&(!sequenceId||u.sequenceId===sequenceId)));
  }
  function prepare(id,scope){
    const {plan,byKey,byVersion}=load(id);
    if(scope?.candidateId&&!scope.fingerprint)throw err(400,'Select the artwork frame that matches this candidate.');
    const items=scopedAssets(plan,scope).flatMap(asset=>{
      const candidates=byKey.get(asset.fingerprint)??[];
      const candidate=scope?.candidateId?candidates.find(c=>c.id===scope.candidateId):candidates[0];
      return candidate&&!byVersion.has(asset.fingerprint+':'+candidate.id)?[{asset,candidate}]:[];
    });
    if(!items.length)throw err(409,'No generated frames in this scope need preparation.');
    if(items.length>120)throw err(409,'Prepare up to 120 frames at a time. Choose a smaller scope.');
    const job=randomUUID(),sceneId=items[0].candidate.sceneId;
    if(get("SELECT id FROM jobs WHERE scene_id=? AND state='running'",sceneId)||!lock.acquire('sequence-prepare',job))
      throw err(409,'Wait for the current media job to finish.');
    try{
      run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)',job,sceneId,'Prepare sequence artwork','running','Checking images and transparency',0,items.length,Date.now(),Date.now(),null);
    }catch(e){lock.release(job);throw e;}
    const controller=new AbortController();
    const task={controller,promise:null};
    active.set(job,task);publish();
    task.promise=(async()=>{
      let count=0,done=0;const failures=[];
      try{
        for(const {asset,candidate} of items){
          controller.signal.throwIfAborted();lock.beat(job);
          const label=asset.uses[0].sequenceId+' · frame '+(asset.uses[0].frame+1);
          run('UPDATE jobs SET stage=?,updated=? WHERE id=?','Preparing '+label,Date.now(),job);publish();
          try{
            const result=await processFrame(asset,candidate);
            controller.signal.throwIfAborted();
            run('INSERT OR IGNORE INTO sequence_frame_versions VALUES (?,?,?,?,?,?,?)',id,asset.fingerprint,candidate.id,result.assetId,JSON.stringify(result.geometry),result.digest,Date.now());
            count++;
          }catch(e){
            if(controller.signal.aborted)throw e;
            failures.push(label+': '+String(e.message??'Unable to prepare frame.').slice(0,140));
          }
          run('UPDATE jobs SET done=?,updated=? WHERE id=?',++done,Date.now(),job);publish();
        }
        const state=count?'completed':'failed',detail=failures.length?count+' prepared, '+failures.length+' failed. '+failures.slice(0,2).join('; '):null;
        tx(()=>{
          run('UPDATE jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',state,count?'Frames prepared':'No usable frames',detail,Date.now(),job);
          run('INSERT INTO notices VALUES (?,?,?,?,?,0)',randomUUID(),job,count?'Sequence images prepared':'Artwork preparation failed',detail??count+' images are ready for visual review.',Date.now());
        });
      }catch(e){
        run('UPDATE jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',controller.signal.aborted?'cancelled':'failed',controller.signal.aborted?'Cancelled':'Preparation stopped','Completed frame versions were preserved.',Date.now(),job);
      }finally{lock.release(job);active.delete(job);publish();exporter?.kick?.();}
    })();
    return {id:job};
  }
  function approveFrames(id,scope){
    const {plan,byKey,byVersion,bindings}=load(id);
    if(scope?.candidateId&&!scope.fingerprint)throw err(400,'Select the exact frame to replace.');
    const rows=scopedAssets(plan,scope).flatMap(a=>{
      if(bindings.has(a.fingerprint)&&!scope?.candidateId)return [];
      const selected=(byKey.get(a.fingerprint)??[]).find(c=>(!scope?.candidateId||scope.candidateId===c.id)&&byVersion.has(a.fingerprint+':'+c.id));
      const v=selected?byVersion.get(a.fingerprint+':'+selected.id):null;
      return v?[v]:[];
    });
    if(!rows.length)throw err(409,'No new prepared artwork in this scope. Prepare it before approving.');
    tx(()=>{
      for(const v of rows)run(`INSERT INTO sequence_frames VALUES (?,?,?,?,?,?) ON CONFLICT(project_id,fingerprint) DO UPDATE SET
        original_id=excluded.original_id,asset_id=excluded.asset_id,updated=excluded.updated,approved=excluded.approved`,id,v.fingerprint,v.original_id,v.asset_id,Date.now(),Date.now());
    });
    publish();return {approved:rows.length};
  }
  function cancel(id){const job=active.get(id);if(!job)return false;job.controller.abort();return true;}
  async function close(){const tasks=[...active.values()];for(const x of tasks)x.controller.abort();await Promise.allSettled(tasks.map(x=>x.promise));}
  return {load,inspect,generate,prepare,approveFrames,cancel,close,isSequencePlan};
}
