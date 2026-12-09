import {mapSequenceLayerFrames} from '../../shared/sequence-frame.ts';
import {applyComposition,normalizeComposition} from './composition.mjs';
import {migrateVisualConfig,effectiveGenerationQuality,estimateGeneration} from '../../shared/image-generation-v2.ts';
import {localLanguageRoute} from '../audio/multilingual.mjs';
import {describeConsistency,detectLandmarks,trackPoints} from './landmarks.mjs';
import {wantsSequences} from '../../shared/sequences.ts';
import {audioKey,buildAudio,bindMouth,mixTracks,localVoices,narrationVoiceKey,voiceOptions,englishVoiceEngine} from './audio.mjs';
import {compileShots} from './assemble.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {describeFrame} from './prepare.mjs';
import {CreativeError} from '../creative/providers.mjs';
import {generationScope,planAssets,historicalPoseVariants,historicalStatePositions} from './assets.mjs';
import {openingGate} from './opening-gate.mjs';
import {validateVisualReview,visualReviewCriteria} from '../../shared/visual-review.ts';
import {resolveArtworkLifecycle,currentCandidate} from '../../shared/artwork-lifecycle.ts';
import {recoverArtwork} from './artwork-recovery.mjs';

const err=(code,text)=>new CreativeError(code,text);
export const isSequencePlan=draft=>!!draft?.scenes?.some(s=>s.production?.shots?.some(q=>q.sequences?.length));

export function createSequenceProduction({store,creative,imagegen,publish,media,lock,exporter}){
  const {get,all,run,tx}=store;
  const active=new Map(),approvalCache=new Map();
  const invalidate=id=>approvalCache.delete(id);
  store.exec(`
    CREATE TABLE IF NOT EXISTS sequence_job_requests(
      job_id TEXT PRIMARY KEY REFERENCES jobs(id), project_id TEXT NOT NULL REFERENCES projects(id),
      kind TEXT NOT NULL, plan_version INTEGER NOT NULL, scope TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sequence_job_items(
      job_id TEXT NOT NULL REFERENCES jobs(id), project_id TEXT NOT NULL REFERENCES projects(id), fingerprint TEXT NOT NULL,
      candidate_id TEXT NOT NULL, state TEXT NOT NULL, detail TEXT, updated INTEGER NOT NULL,
      PRIMARY KEY(job_id,fingerprint,candidate_id)
    );
    CREATE TABLE IF NOT EXISTS sequence_frames(
      project_id TEXT NOT NULL REFERENCES projects(id), fingerprint TEXT NOT NULL,
      original_id TEXT NOT NULL REFERENCES assets(id), asset_id TEXT NOT NULL REFERENCES assets(id),
      updated INTEGER NOT NULL, approved INTEGER, PRIMARY KEY(project_id,fingerprint)
    );
    CREATE TABLE IF NOT EXISTS sequence_visual_reviews(
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, fingerprint TEXT NOT NULL,
      candidate_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE, basis TEXT NOT NULL, review TEXT NOT NULL,
      PRIMARY KEY(project_id,fingerprint,candidate_id,basis)
    );
    CREATE TABLE IF NOT EXISTS sequence_frame_versions(
      project_id TEXT NOT NULL REFERENCES projects(id), fingerprint TEXT NOT NULL,
      original_id TEXT NOT NULL REFERENCES assets(id), asset_id TEXT NOT NULL REFERENCES assets(id),
      geometry TEXT NOT NULL, digest TEXT NOT NULL, created INTEGER NOT NULL,
      PRIMARY KEY(project_id,fingerprint,original_id)
    );
    CREATE TABLE IF NOT EXISTS sequence_voices(
      project_id TEXT NOT NULL REFERENCES projects(id), identity TEXT NOT NULL, voice TEXT NOT NULL, PRIMARY KEY(project_id,identity)
    );
    CREATE TABLE IF NOT EXISTS sequence_audio(
      project_id TEXT NOT NULL REFERENCES projects(id), sequence_id TEXT NOT NULL, key TEXT NOT NULL,
      asset_id TEXT NOT NULL REFERENCES assets(id), duration REAL NOT NULL, metadata TEXT NOT NULL,
      created INTEGER NOT NULL, PRIMARY KEY(project_id,sequence_id,key)
    );
    CREATE TABLE IF NOT EXISTS sequence_audio_history(
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), sequence_id TEXT NOT NULL, key TEXT NOT NULL,
      asset_id TEXT NOT NULL REFERENCES assets(id), duration REAL NOT NULL, metadata TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sequence_audio_history_cue ON sequence_audio_history(project_id,sequence_id,created DESC);
    CREATE TABLE IF NOT EXISTS sequence_shot_approvals(
      project_id TEXT NOT NULL REFERENCES projects(id), shot_id TEXT NOT NULL, fingerprint TEXT NOT NULL, approved INTEGER NOT NULL,
      PRIMARY KEY(project_id,shot_id)
    );
    CREATE TABLE IF NOT EXISTS sequence_composition_edits(
      project_id TEXT PRIMARY KEY REFERENCES projects(id), version INTEGER NOT NULL, basis TEXT, edits TEXT
    );
    CREATE TABLE IF NOT EXISTS sequence_compose_approvals(
      project_id TEXT PRIMARY KEY REFERENCES projects(id), fingerprint TEXT NOT NULL, approved INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sequence_timing_overrides(
      project_id TEXT NOT NULL REFERENCES projects(id), sequence_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
      start REAL NOT NULL, end REAL NOT NULL, PRIMARY KEY(project_id,sequence_id,fingerprint)
    );
    CREATE TABLE IF NOT EXISTS sequence_landmarks(
      project_id TEXT NOT NULL REFERENCES projects(id), sequence_id TEXT NOT NULL, version TEXT NOT NULL,
      result TEXT NOT NULL, auto_mouth INTEGER NOT NULL, PRIMARY KEY(project_id,sequence_id)
    );
    CREATE TABLE IF NOT EXISTS sequence_attachments(
      project_id TEXT NOT NULL REFERENCES projects(id), sequence_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
      settings TEXT NOT NULL, PRIMARY KEY(project_id,sequence_id,fingerprint)
    );
    CREATE TABLE IF NOT EXISTS sequence_motion_adjustments(
      project_id TEXT NOT NULL REFERENCES projects(id), sequence_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
      speed REAL NOT NULL, intensity REAL NOT NULL, PRIMARY KEY(project_id,sequence_id,fingerprint)
    );
    CREATE TABLE IF NOT EXISTS sequence_output_settings(
      project_id TEXT PRIMARY KEY REFERENCES projects(id),fps INTEGER NOT NULL CHECK(fps IN (24,30))
    );
    CREATE INDEX IF NOT EXISTS seq_image_candidates ON imagegen_results(project_id,json_extract(meta,'$.sequenceKey')) WHERE state!='discarded';
  `);
  const rememberJob=(job,id,kind,scope)=>run('INSERT INTO sequence_job_requests VALUES (?,?,?,?,?)',job,id,kind,creative.read(id).version,JSON.stringify(scope??{}));
  const outputRate=id=>get('SELECT fps FROM sequence_output_settings WHERE project_id=?',id)?.fps??30;
  function setOutputRate(id,body){
    if(!get('SELECT id FROM projects WHERE id=?',id))throw err(404,'Project not found.');
    if(![24,30].includes(body?.fps))throw err(400,'Choose an output frame rate of 24 or 30 fps.');
    run('INSERT INTO sequence_output_settings VALUES (?,?) ON CONFLICT(project_id) DO UPDATE SET fps=excluded.fps',id,body.fps);
    invalidate(id);publish();return {fps:body.fps,approvals:approvalStatus(id,body.fps)};
  }
  function retryJob(job,options={}){
    const row=get(`SELECT r.*,j.state,j.detail FROM sequence_job_requests r JOIN jobs j ON j.id=r.job_id WHERE job_id=?`,job);
    if(!row)throw err(404,'This job has no saved sequence operation to retry.');
    if(!['failed','cancelled','interrupted'].includes(row.state)&&!(row.state==='completed'&&row.detail))
      throw err(409,'This job does not need a retry.');
    if(creative.read(row.project_id).version!==row.plan_version)
      throw err(409,'The Creative Plan has changed. Start this operation again from the current project.');
    const scope=JSON.parse(row.scope);
    if(row.kind==='prepare'){
      const failures=all("SELECT fingerprint,candidate_id FROM sequence_job_items WHERE job_id=? AND state='failed' ORDER BY updated",job);
      if(Array.isArray(options.fingerprints)){
        if(options.fingerprints.length>120||options.fingerprints.some(x=>typeof x!=='string'))throw err(400,'Select up to 120 failed artwork fingerprints.');
        const selected=new Set(options.fingerprints),available=new Set(failures.map(x=>x.fingerprint));
        if([...selected].some(x=>!available.has(x)))throw err(400,'A retry can include only failed items from this job.');
        return prepare(row.project_id,{...scope,selections:failures.filter(x=>selected.has(x.fingerprint)).map(x=>({fingerprint:x.fingerprint,candidateId:x.candidate_id}))});
      }
      if(failures.length)return prepare(row.project_id,{...scope,selections:failures.map(x=>({fingerprint:x.fingerprint,candidateId:x.candidate_id}))});
      return prepare(row.project_id,scope);
    }
    if(row.kind==='audio')return prepareAudio(row.project_id,scope);
    if(row.kind==='landmarks')return analyzeLandmarks(row.project_id,scope);
    throw err(409,'This sequence operation is not supported for retry.');
  }
  function load(id,{candidateId,fps}={}){
    fps??=outputRate(id);
    const project=get('SELECT id,format FROM projects WHERE id=?',id);
    if(!project)throw err(404,'Project not found.');
    const {draft:savedDraft,approved,config}=creative.read(id);
    if(!approved||!wantsSequences(config.details?.fields)||!isSequencePlan(savedDraft))throw err(409,'Approve a Creative Studio plan with shot sequences first.');
    const {draft,recovered}=recoverArtwork(savedDraft);
    const budgetText=config.details?.fields['Asset generation budget'];
    const budget=budgetText?.trim()?Number(budgetText):Infinity;
    const stored=all('SELECT * FROM sequence_frames WHERE project_id=?',id);
    const configQuality=effectiveGenerationQuality(config.quality,{quality:config.generation?.quality??'project'});
    const preservedFingerprints=new Set([...stored.map(x=>x.fingerprint),...all("SELECT json_extract(meta,'$.sequenceKey') AS key FROM imagegen_results WHERE project_id=?",id).map(x=>x.key)]);
    const savedAttachmentRows=all('SELECT * FROM sequence_attachments WHERE project_id=?',id),attachmentSettings=new Map();
    for(const scene of draft.scenes)for(const shot of scene.production?.shots??[])for(const seq of shot.sequences??[]){
      const saved=savedAttachmentRows.find(x=>x.sequence_id===seq.id);if(!saved)continue;
      const attachment=JSON.parse(saved.settings),parent=shot.sequences.find(x=>x.id===attachment.parent);
      if(parent&&saved.fingerprint===hash([seq,parent]))attachmentSettings.set(seq.id,attachment);
    }
    const resolveReference=(context,primaryId,visual,guided)=>{
      const resolved=imagegen.resolveFrameReference?.(id,context,primaryId,visual,guided);
      const selected=resolved?.selection.selectedId;
      if(!selected)return null;
      const chosen=resolved.candidates.find(c=>c.id===selected&&c.available);
      if(!chosen)return null;
      const compatibility=imagegen.referenceCompatibility(id,selected,chosen.kind,visual.renderingStyle);
      return compatibility.ok?{id:selected,asset:compatibility.entry.id}:null;
    };
    const savedReferenceEvidence=all(`SELECT f.fingerprint,r.meta FROM sequence_frames f JOIN imagegen_results r ON r.id=f.original_id
      WHERE f.project_id=? AND f.approved IS NOT NULL AND r.state!='discarded'`,id).flatMap(row=>{
        const m=JSON.parse(row.meta),ref=m.reference;
        if(!m.fullFrame||!m.frameBaseKey||!ref?.libraryId||!ref.asset)return [];
        return [{key:row.fingerprint,base:m.frameBaseKey,libraryId:ref.libraryId,asset:ref.asset,style:ref.styleReference?{libraryId:ref.styleReference.libraryId,asset:ref.styleReference.asset}:null}];
    });
    const options={format:project.format,quality:configQuality,config,fps,preservedFingerprints,resolveReference,savedReferenceEvidence,identityDependencies:imagegen.requirements?.dependencyKeys(id,draft),libraryRevisions:libraryRevisionMap(draft),budget,attachments:attachmentSettings,approvedAssets:stored.map(x=>({fingerprint:x.fingerprint,assetId:x.asset_id,approved:x.approved}))};
    let plan=planAssets(draft,options);
    // Avoid reading historical JSON in the common fully matched case. Older
    // approved bindings may have included the literal pose timestamp in their
    // fingerprint; only exact historical recipes are eligible for reuse.
    const currentKeys=new Set(plan.assets.map(a=>a.fingerprint));
    if(plan.assets.some(a=>a.fullFrame&&!a.assetId)&&stored.some(row=>row.approved&&!currentKeys.has(row.fingerprint))){
      const snapshots=all('SELECT draft FROM creative_history WHERE project_id=? AND approved IS NOT NULL ORDER BY version DESC LIMIT 30',id).flatMap(row=>{
        try{return [JSON.parse(row.draft)];}catch{return [];}
      });
      const historicalPoses=historicalPoseVariants(snapshots),historicalPositions=historicalStatePositions(snapshots);
      if(historicalPoses.size||historicalPositions.size)plan=planAssets(draft,{...options,historicalPoses,historicalPositions});
    }
    const candidates=all(`SELECT r.id,r.meta,r.scene_id,a.mime FROM imagegen_results r JOIN assets a ON a.id=r.id
      WHERE r.project_id=? AND r.state!='discarded' AND json_extract(r.meta,'$.sequenceKey') IS NOT NULL AND json_extract(r.meta,'$.matteOf') IS NULL ORDER BY r.rowid DESC`,id);
    const bindings=new Map(stored.map(x=>[x.fingerprint,x]));
    const byKey=new Map(),candidateCounts=new Map(),lineage=new Map();
    for(const c of candidates){
      const meta=JSON.parse(c.meta);
      const row={id:c.id,mime:c.mime,sceneId:c.scene_id,seconds:meta.seconds,alpha:meta.alpha,model:meta.model,meta};
      lineage.set(c.id,{key:meta.sequenceKey,source:meta.source?.asset??null,reference:meta.reference??null});
      const group=byKey.get(meta.sequenceKey)??[];
      const rank=candidateCounts.get(meta.sequenceKey)??0;candidateCounts.set(meta.sequenceKey,rank+1);
      if(rank<8||bindings.get(meta.sequenceKey)?.original_id===c.id||c.id===candidateId)group.push(row);
      byKey.set(meta.sequenceKey,group);
    }
    // A known replaced or revoked source makes descendants obsolete. Unbound
    // provisional sources remain supported when the optional gate is disabled.
    const staleSources=new Set(),children=new Map(),currentPlanKeys=new Set(plan.assets.map(a=>a.fingerprint)),checkedReferences=new Map();
    const actualReferenceCurrent=ref=>{if(!ref?.libraryId)return true;const key=ref.libraryId+':'+ref.asset;if(!checkedReferences.has(key)){const entry=get('SELECT asset_id,approved FROM library_entries WHERE id=?',ref.libraryId);checkedReferences.set(key,!!entry?.approved&&entry.asset_id===ref.asset&&!imagegen.requirements?.staleLibrary(id,ref.libraryId));}return checkedReferences.get(key);};
    for(const [candidate,info] of lineage){
      if(!actualReferenceCurrent(info.reference)||!actualReferenceCurrent(info.reference?.styleReference))staleSources.add(candidate);
      if(!info.source)continue;
      const source=lineage.get(info.source),bound=source&&bindings.get(source.key);
      // Editing a version of the SAME frame is not a dependency on another
      // frame's active binding; still propagate any stale ancestors across this edge.
      if(source?.key!==info.key&&source&&(!currentPlanKeys.has(source.key)||bound&&(!bound.approved||bound.original_id!==info.source)))staleSources.add(candidate);
      const list=children.get(info.source)??[];list.push(candidate);children.set(info.source,list);
    }
    const queue=[...staleSources];
    for(let i=0;i<queue.length;i++)for(const child of children.get(queue[i])??[])if(!staleSources.has(child)){staleSources.add(child);queue.push(child);}
    for(const group of byKey.values())for(const candidate of group)candidate.sourceOutdated=staleSources.has(candidate.id);
    for(const asset of plan.assets){
      const bound=bindings.get(asset.fingerprint);
      if(bound&&(asset.referenceOutdated||staleSources.has(bound.original_id)))bindings.set(asset.fingerprint,{...bound,approved:null});
      if(!bindings.get(asset.fingerprint)?.approved)asset.assetId=null;
    }
    const links=new Map(all("SELECT plan_id,scene_id FROM creative_scene_keys WHERE project_id=? AND present=1",id).map(x=>[x.plan_id,x.scene_id]));
    const shots=draft.scenes.flatMap(s=>s.production.shots.map(q=>({id:q.id,sceneId:s.production.id,localSceneId:links.get(s.production.id)??null,sceneTitle:s.title,title:q.title,seconds:q.seconds,sequences:q.sequences??[]})));
    const versions=all('SELECT * FROM sequence_frame_versions WHERE project_id=? ORDER BY rowid DESC',id);
    const byVersion=new Map(versions.map(v=>[v.fingerprint+':'+v.original_id,{...v,geometry:JSON.parse(v.geometry)}]));
    const allAdjustments=new Map(all('SELECT * FROM sequence_motion_adjustments WHERE project_id=?',id).map(a=>[a.sequence_id+':'+a.fingerprint,a]));
    const savedTiming=new Map(all('SELECT * FROM sequence_timing_overrides WHERE project_id=?',id).map(a=>[a.sequence_id+':'+a.fingerprint,a]));
    const adjustments=new Map(shots.flatMap(q=>q.sequences.flatMap(seq=>{
      const a=allAdjustments.get(seq.id+':'+hash(seq));
      const t=savedTiming.get(seq.id+':'+hash(seq));
      return a||t?[[seq.id,{speed:a?.speed??1,intensity:a?.intensity??1,...(t?{start:t.start,end:t.end}:{})}]]:[];
    })));
    const layerKeys=q=>new Map(q.sequences.map(seq=>[seq.id,seq]));
    const savedAttachments=new Map(savedAttachmentRows.map(a=>[a.sequence_id,a]));
    const attachments=new Map(shots.flatMap(q=>{
      const keys=layerKeys(q);
      return q.sequences.flatMap(seq=>{
        const prior=savedAttachments.get(seq.id);
        if(!prior)return [];
        const attachment=JSON.parse(prior.settings);
        const parent=keys.get(attachment.parent);
        return parent&&prior.fingerprint===hash([seq,parent])?[[seq.id,attachment]]:[];
      });
    }));
    const reviewRecords=new Map(all('SELECT fingerprint,candidate_id,basis,review FROM sequence_visual_reviews WHERE project_id=?',id).map(r=>[r.fingerprint+':'+r.candidate_id+':'+r.basis,r.review]));
    const visualRejected=new Map(),visualAccepted=new Set(),visualReviewed=new Set();
    for(const frame of plan.assets){const bound=bindings.get(frame.fingerprint);if(!bound?.approved||!frame.fullFrame)continue;
      const currentReview=candidateVisualReview(id,frame,bound.original_id,reviewRecords),assessment=currentReview.visualReview;
      if(assessment?.status==='accepted'&&currentReview.applicableReview)visualAccepted.add(frame.fingerprint);
      if(currentReview.applicableReview&&(assessment?.status==='accepted'||assessment?.override))visualReviewed.add(frame.fingerprint);
      if(assessment?.status==='needs-correction'&&!assessment.override)visualRejected.set(frame.fingerprint,assessment);
    }
    const loaded={candidateCounts,project,draft,recovered,plan,shots,byKey,bindings,budget,byVersion,config,adjustments,attachments,fps,staleSources,visualRejected,visualAccepted,visualReviewed};
    const saved=all('SELECT * FROM sequence_landmarks WHERE project_id=?',id);
    loaded.landmarks=new Map(saved.map(row=>{
      const frames=currentFrames(loaded,row.sequence_id);
      const current=frames&&frameSignature(frames)===row.version;
      return [row.sequence_id,{frames:current?JSON.parse(row.result):null,autoMouth:!!row.auto_mouth}];
    }));
    return loaded;
  }
  function libraryRevisionMap(draft){
    const ids=[...new Set([...(draft.artDirection?.referenceIds??[]),...[...(draft.characters??[]),...(draft.environments??[]),...(draft.props??[])].flatMap(x=>(x.identity??x).referenceIds??[])])];
    const values=new Map();for(const id of ids){const row=get('SELECT l.asset_id,l.approved,a.mime FROM library_entries l JOIN assets a ON a.id=l.asset_id WHERE l.id=?',id);values.set(id,row?.approved?'approved:'+row.asset_id:'stale:missing');}return values;
  }
  function currentFrames(loaded,sequenceId){
    const keys=loaded.plan.sequences.find(s=>s.sequenceId===sequenceId)?.assets;
    if(!keys?.length)return null;
    const frames=keys.map(key=>{
      const b=loaded.bindings.get(key);
      return b?.approved?loaded.byVersion.get(key+':'+b.original_id):null;
    });
    return frames.every(Boolean)?frames:null;
  }
  const frameSignature=frames=>hash(frames.map(f=>[f.asset_id,f.geometry,f.digest]));
  function analyzeLandmarks(id,body){
    const loaded=load(id);
    const shot=loaded.shots.find(q=>q.sequences.some(s=>s.id===body?.sequenceId&&s.kind==='character'));
    if(!shot?.localSceneId)throw err(400,'Select one character sequence.');
    if(body.enableMouth===true&&!shot.sequences.some(s=>s.kind==='dialogue'&&s.subjectId===shot.sequences.find(x=>x.id===body.sequenceId).subjectId))
      throw err(400,'Add a timed dialogue sequence for this character first.');
    const frames=currentFrames(loaded,body.sequenceId);
    if(!frames)throw err(409,'Prepare and approve each frame of the selected character sequence first.');
    const cached=loaded.landmarks.get(body.sequenceId);
    if(body.enableMouth===true&&cached?.frames?.some(r=>r.face)){
      if(lock.holder()?.kind==='sequence-landmarks')throw err(409,'Wait for landmark analysis to finish.');
      run('UPDATE sequence_landmarks SET auto_mouth=1 WHERE project_id=? AND sequence_id=?',id,body.sequenceId);
      invalidate(id);publish();return {ready:true};
    }
    const job=randomUUID(),version=frameSignature(frames),sceneId=shot.localSceneId;
    if(!lock.acquire('sequence-landmarks',job))throw err(409,'Wait for the active media job to finish.');
    try{tx(()=>{
      run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)',job,sceneId,'Analyze sequence landmarks','running','Analyzing approved artwork locally',null,null,Date.now(),Date.now(),null);
      rememberJob(job,id,'landmarks',body);
    });}
    catch(e){lock.release(job);throw e;}
    const controller=new AbortController(),task={controller,promise:null};
    active.set(job,task);publish();
    const beat=setInterval(()=>lock.beat(job),10_000);beat.unref?.();
    task.promise=(async()=>{
      try{
        const result=await detectLandmarks(frames.map(f=>({path:join(media,f.asset_id),crop:f.geometry})),controller.signal);
        const found=result.some(r=>r.face||r.hands.left||r.hands.right||Object.keys(r.pose).length);
        if(!found||body.enableMouth===true&&!result.some(r=>r.face))throw err(422,'No usable landmarks were found. Try a larger, clearer character view or keep the manual anchors.');
        const latest=currentFrames(load(id),body.sequenceId);
        if(!latest||frameSignature(latest)!==version)throw err(409,'Approved frames changed during analysis. The new result was not saved.');
        const keep=loaded.landmarks.get(body.sequenceId)?.autoMouth&&result.some(r=>r.face);
        tx(()=>{
          run(`INSERT INTO sequence_landmarks VALUES (?,?,?,?,?) ON CONFLICT(project_id,sequence_id) DO UPDATE SET
            version=excluded.version,result=excluded.result,auto_mouth=excluded.auto_mouth`,id,body.sequenceId,version,JSON.stringify(result),body.enableMouth===true||keep?1:0);
          run("UPDATE jobs SET state='completed',stage='Landmarks ready',updated=? WHERE id=?",Date.now(),job);
          run('INSERT INTO notices VALUES (?,?,?,?,?,0)',randomUUID(),job,'Sequence landmarks ready','Inspect the results before approving animation.',Date.now());
        });
        invalidate(id);
      }catch(e){
        const cancelled=controller.signal.aborted,detail=cancelled?'Cancelled. Previous analysis was kept.':e instanceof CreativeError?e.message:'Local landmark analysis did not finish.';
        run('UPDATE jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',cancelled?'cancelled':'failed',cancelled?'Cancelled':'Landmarks unavailable',detail,Date.now(),job);
      }finally{clearInterval(beat);lock.release(job);active.delete(job);publish();exporter?.kick?.();}
    })();
    return {id:job};
  }
  function disableMouth(id,body){
    const loaded=load(id);
    if(!loaded.landmarks.has(body?.sequenceId))throw err(404,'No automatic mouth artwork is active for that sequence.');
    if(lock.holder()?.kind==='sequence-landmarks')throw err(409,'Wait for landmark analysis to finish.');
    run('UPDATE sequence_landmarks SET auto_mouth=0 WHERE project_id=? AND sequence_id=?',id,body.sequenceId);
    invalidate(id);publish();return {sequenceId:body.sequenceId};
  }
  const visualReviewBasis=(frame,candidateId)=>hash(['visual-review-v1',frame.fingerprint,candidateId,frame.prompt,frame.negative,frame.visualContext??null,frame.uses]);
  function candidateVisualReview(id,frame,candidateId,records){
    if(!frame.fullFrame)return {};
    const basis=visualReviewBasis(frame,candidateId);
    const saved=records?records.get(frame.fingerprint+':'+candidateId+':'+basis):get('SELECT review FROM sequence_visual_reviews WHERE project_id=? AND fingerprint=? AND candidate_id=? AND basis=?',id,frame.fingerprint,candidateId,basis)?.review;
    const requiredCriteria=[];
    if(frame.guidedReview){
      const context=frame.visualContext,identities=context?.identities??[];
      if(identities.some(i=>i.kind==='character'))requiredCriteria.push('identity');
      if(identities.some(i=>i.kind==='background'||i.kind==='object'))requiredCriteria.push('environment');
      if(context?.stateIndex>0&&context.state!==context.previousState)requiredCriteria.push('progression');
      if(frame.compiler?.visibleText)requiredCriteria.push('text');
      const candidate=get('SELECT meta FROM imagegen_results WHERE project_id=? AND id=?',id,candidateId);
      if(candidate&&JSON.parse(candidate.meta).reference)requiredCriteria.push('reference');
    }
    const review=saved?JSON.parse(saved):null;
    const applicableReview=!!review&&requiredCriteria.every(key=>review.checks?.[key]==='pass'||review.checks?.[key]==='issue');
    return {visualReviewBasis:basis,visualReview:review?.status==='accepted'&&!applicableReview?null:review,requiredVisualCriteria:requiredCriteria,applicableReview};
  }
  function saveVisualReview(id,body){
    if(typeof body?.candidateId!=='string'||typeof body.fingerprint!=='string'||typeof body.basis!=='string'||body.confirm!==true)throw err(400,'Select the exact saved artwork and explicitly confirm its visual review.');
    if(body.acknowledge!==true&&(typeof body.notes!=='string'||body.notes.length>1500))throw err(400,'Review notes must be text up to 1500 characters.');
    const {plan,byKey,bindings}=load(id,{candidateId:body.candidateId});
    const frame=plan.assets.find(a=>a.fingerprint===body.fingerprint&&a.fullFrame);
    if(!frame||!(byKey.get(frame.fingerprint)??[]).some(c=>c.id===body.candidateId))throw err(404,'Choose a current complete-shot candidate in this project.');
    const basis=visualReviewBasis(frame,body.candidateId);
    if(body.basis!==basis)throw err(409,'The artwork directions changed. Reload and review the current version.');
    let review;
    if(body.acknowledge===true){
      const prior=candidateVisualReview(id,frame,body.candidateId).visualReview;
      if(prior?.status!=='needs-correction'||prior.override||prior.reviewedAt!==body.reviewedAt)throw err(409,'The failed visual assessment changed. Review this exact version again.');
      if(typeof body.overrideReason!=='string'||!body.overrideReason.trim()||body.overrideReason.length>500)throw err(400,'Explain why this visual issue is acceptable before acknowledging it.');
      review={...prior,override:{reason:body.overrideReason.trim(),acknowledgedAt:Date.now()}};
    }else{
      let outcome;try{outcome=validateVisualReview(body.checks,candidateVisualReview(id,frame,body.candidateId).requiredVisualCriteria);}catch(e){throw err(400,e.message);}
      review={...outcome,basis,notes:body.notes.trim(),reviewedAt:Date.now()};
    }
    tx(()=>{
      run('INSERT INTO sequence_visual_reviews VALUES (?,?,?,?,?) ON CONFLICT(project_id,fingerprint,candidate_id,basis) DO UPDATE SET review=excluded.review',id,frame.fingerprint,body.candidateId,basis,JSON.stringify(review));
      if(bindings.get(frame.fingerprint)?.original_id===body.candidateId&&review.status==='needs-correction'&&!review.override){
        for(const shotId of new Set(frame.uses.map(u=>u.shotId)))run('DELETE FROM sequence_shot_approvals WHERE project_id=? AND shot_id=?',id,shotId);
        run('DELETE FROM sequence_compose_approvals WHERE project_id=?',id);
      }
    });
    invalidate(id);publish();return {visualReview:review,message:review.override?'Visual issue acknowledged for this exact version. Review and approve the shot separately.':review.status==='needs-correction'?'Visual assessment saved. An unresolved visual issue blocks approval of shots using this image; preview remains available.':'Visual assessment saved. Technical artwork and shot approval remain separate.'};
  }
  function artworkCandidates(loaded,frame){
    return (loaded.byKey.get(frame.fingerprint)??[]).map(c=>({...c,prepared:loaded.byVersion.get(frame.fingerprint+':'+c.id)??null}));
  }
  function lifecycle(loaded,frame,candidates=artworkCandidates(loaded,frame),operation=null){
    return resolveArtworkLifecycle({binding:loaded.bindings.get(frame.fingerprint),candidates,referenceOutdated:frame.referenceOutdated,operation,visualRequired:frame.fullFrame===true});
  }
  function imageOperations(id){
    const states=new Map();
    const rows=all(`SELECT g.request,j.state,j.id FROM imagegen_jobs g JOIN jobs j ON j.id=g.job_id JOIN scenes s ON s.id=j.scene_id
      WHERE s.project_id=? ORDER BY j.created DESC,j.rowid DESC LIMIT 100`,id);
    for(const row of rows){
      const tasks=new Map(all('SELECT task_index,state FROM imagegen_image_tasks WHERE job_id=?',row.id).map(t=>[t.task_index,t.state]));
      let index=0;
      for(const item of JSON.parse(row.request).items??[]){
        const count=Number.isSafeInteger(item.count)&&item.count>0?item.count:1;
        if(item.sequenceKey){
          const state=tasks.get(index);
          // A running or waiting job outranks an older or newer finished one.
          if(['running','queued'].includes(row.state)&&state!=='completed'&&state!=='failed')states.set(item.sequenceKey,'generating');
          else if(!states.has(item.sequenceKey))states.set(item.sequenceKey,state==='failed'||row.state==='failed'&&state!=='completed'?'failed':null);
        }
        index+=count;
      }
    }
    return states;
  }
  // Reconcile missing plan-derived rows locally before computing any reference
  // gate or image fingerprint. The additive pass never edits or removes a saved reference.
  function loadWithReferences(id,options={}){
    const loaded=load(id,options);
    const reconciled=imagegen.requirements?.sync(id,{addOnly:true,notify:false});
    return reconciled?.added?load(id,options):loaded;
  }
  function inspect(id,{fps}={}){
    fps??=outputRate(id);
    if(![24,30].includes(fps))throw err(400,'Choose an output frame rate of 24 or 30 fps.');
    const loaded=loadWithReferences(id,{fps});
    const {plan,shots,byKey,bindings,budget,byVersion,adjustments,attachments,landmarks}=loaded;
    const characters=shots.flatMap(q=>q.sequences.filter(s=>s.kind==='character'));
    const landmarkReport=Object.fromEntries(characters.flatMap(s=>{
      const row=landmarks.get(s.id);
      if(!row)return [];
      const peers=characters.filter(x=>x.id!==s.id&&x.subjectId===s.subjectId).map(x=>landmarks.get(x.id)?.frames).filter(Boolean);
      return [[s.id,{autoMouth:row.autoMouth,stale:!row.frames,...(row.frames?describeConsistency(row.frames,peers):{})}]];
    }));
    const language=loaded.config.language,engine=localLanguageRoute(language)?.engine??null;
    const audio=audioRows(id,loaded,{}).map(({seq,shot,saved,voice,key})=>({
      id:seq.id,title:seq.name,shotId:shot.id,hasAudio:!!saved,kind:seq.kind,voice,language,engine:language==='English'?englishVoiceEngine(voice):engine,
      assetId:saved?.asset_id??null,versions:audioHistory(id,seq.id,key),
    }));
    const approvals=approvalStatus(id,fps);
    const missingRows=plan.assets.filter(x=>lifecycle(loaded,x).needsGeneration);
    const missing=missingRows.length;
    const timingSamples=[...byKey.values()].flatMap(x=>x.slice(0,1)).map(x=>({model:x.model,quality:x.meta?.quality,seconds:x.seconds}));
    const measuredCount=timingSamples.filter(s=>Number.isFinite(s.seconds)&&s.seconds>1).length;
    const timing=estimateGeneration(timingSamples,missing);
    const references=imagegen.requirements?.list().filter(r=>r.project_id===id)??[];
    const referenceCandidates=imagegen.referenceResults(id);
    const opening=openingGate(loaded,missingRows);
    const openingWaiting=openingGate(loaded,plan.assets).waiting;
    const referenceNeeds=requiredReferences(id,loaded,opening.ready,references,referenceCandidates,false,false,true);
    const referenceReadiness=requiredReferences(id,loaded,plan.assets,references,referenceCandidates,false,true);
    const missingReferences=referenceReadiness.filter(r=>r.stage==='missing');
    const visualReviews=new Map(all('SELECT fingerprint,candidate_id,basis,review FROM sequence_visual_reviews WHERE project_id=?',id).map(r=>[r.fingerprint+':'+r.candidate_id+':'+r.basis,r.review]));
    const prepRows=all('SELECT job_id,fingerprint,candidate_id,state,detail FROM sequence_job_items WHERE project_id=? ORDER BY updated DESC LIMIT 120',id);
    const prepJob=prepRows[0]?.job_id;
    const preparationResults=prepJob?{jobId:prepJob,items:prepRows.filter(x=>x.job_id===prepJob).map(x=>({fingerprint:x.fingerprint,candidateId:x.candidate_id,state:x.state,detail:x.detail}))}:null;
    const failedPreparation=preparationResults?{jobId:prepJob,items:preparationResults.items.filter(x=>x.state==='failed')}:null;
    const operations=imageOperations(id);
    const artworkRows=plan.assets.map(x=>{
      const candidates=artworkCandidates(loaded,x).map(c=>({...c,...candidateVisualReview(id,x,c.id,visualReviews)}));
      return {...x,candidateCount:loaded.candidateCounts.get(x.fingerprint)??0,candidates,binding:bindings.get(x.fingerprint)??null,lifecycle:lifecycle(loaded,x,candidates,operations.get(x.fingerprint)??(failedPreparation?.items.some(p=>p.fingerprint===x.fingerprint)?'failed':null))};
    });
    const currentSlots=plan.assets.length-missing;
    // Count recorded consumption, not estimates. Include discarded originals
    // because their compute was spent; exclude derived matte copies/imports.
    const imageUsage=get(`SELECT COUNT(*) AS samples,COALESCE(SUM(json_extract(meta,'$.seconds')),0) AS seconds FROM imagegen_results
      WHERE project_id=? AND json_extract(meta,'$.matteOf') IS NULL AND json_extract(meta,'$.model')!='local-import'
      AND json_type(meta,'$.seconds') IN ('integer','real') AND json_extract(meta,'$.seconds')>0`,id);
    const aiUsage=all(`SELECT process,state,json_extract(result_meta,'$.usage.input') AS input,json_extract(result_meta,'$.usage.output') AS output,json_extract(result_meta,'$.usage.reasoning') AS reasoning
      FROM creative_jobs WHERE project_id=? AND result_meta IS NOT NULL`,id);
    const totals={};
    for(const job of aiUsage){
      const row=totals[job.process]??={jobs:0,input:0,output:0,reasoning:0,inputSamples:0,outputSamples:0,reasoningSamples:0};
      row.jobs++;
      for(const key of ['input','output','reasoning'])if(Number.isFinite(job[key])&&job[key]>=0){row[key]+=job[key];row[key+'Samples']++;}
    }
    const generatedStates=new Map();
    for(const result of all(`SELECT id,meta FROM imagegen_results WHERE project_id=? AND json_extract(meta,'$.sequenceKey') IS NOT NULL AND json_extract(meta,'$.matteOf') IS NULL AND json_extract(meta,'$.model')!='local-import'`,id)){
      const meta=JSON.parse(result.meta);const key=meta.sequenceKey;
      if(!generatedStates.has(key))generatedStates.set(key,new Set());generatedStates.get(key).add(result.id);
    }
    const acceptedGeneratedStates=plan.assets.filter(frame=>loaded.visualAccepted.has(frame.fingerprint)&&generatedStates.get(frame.fingerprint)?.has(bindings.get(frame.fingerprint)?.original_id));
    const candidatesForAccepted=acceptedGeneratedStates.reduce((n,frame)=>n+generatedStates.get(frame.fingerprint).size,0);
    const resourceUsage={imageSamples:imageUsage.samples,imageSeconds:imageUsage.seconds,aiByProcess:totals,acceptedGeneratedStates:acceptedGeneratedStates.length,candidatesForAccepted,generatedCandidatesPerAcceptedState:acceptedGeneratedStates.length?candidatesForAccepted/acceptedGeneratedStates.length:null};
    const preflight={policy:loaded.config.generation?.productionMode??'fast',capabilities:'unverified',resourceUsage,summary:{planned:plan.assets.length,currentSlots,missing,readyMissing:opening.ready.length,deferred:opening.waiting.length,referenceBlockers:referenceNeeds.length,budgetRemaining:Number.isFinite(budget)?Math.max(0,budget-currentSlots):null,measuredSamples:measuredCount},findings:plan.assets.flatMap(a=>[
      ...(a.compiler?.conflicts??[]).map(f=>({...f,fingerprint:a.fingerprint})),
      ...(missingRows.some(m=>m.fingerprint===a.fingerprint)&&a.referenceOutdated?[{fingerprint:a.fingerprint,severity:'blocking',code:'stale-reference',detail:'A relevant approved reference is outdated; review the dependency before replacing artwork.'}]:[]),
      ...(a.compiler?.requiredOmissions?.length?[{fingerprint:a.fingerprint,severity:'blocking',code:'prompt-budget',detail:'Essential prompt fields omitted: '+a.compiler.requiredOmissions.join(', ')}]:[]),
      
      ...(loaded.visualRejected.has(a.fingerprint)?[{fingerprint:a.fingerprint,severity:'blocking',code:'visual-rejected',detail:'Active artwork needs visual correction.'}]:[]),
      ...(a.fullFrame&&bindings.get(a.fingerprint)?.approved&&!loaded.visualReviewed.has(a.fingerprint)?[{fingerprint:a.fingerprint,severity:loaded.config.generation?.productionMode==='guided'?'blocking':'warning',code:'visual-unreviewed',detail:'Active artwork has no current visual assessment.'}]:[])
    ])};
    return {...plan,preflight,openingFrameApproval:{enabled:loaded.config.generation?.productionMode==='guided'||loaded.config.generation?.approveOpeningFrameFirst===true,waiting:openingWaiting,readyMissing:opening.ready.length},nativeCutout:process.platform==='darwin',selectedFps:fps,preparationResults,failedPreparation,referenceReadiness,missingReferences,voiceOptions:language==='English'?voiceOptions():[],recoveredShots:loaded.recovered,referenceCandidates,references,referenceNeeds,summary:{...plan.summary,missing,estimatedSeconds:timing.seconds,measured:timing.measured,estimate:timing.basis},shots,audio,approvals,landmarks:landmarkReport,attachments:Object.fromEntries(attachments),adjustments:Object.fromEntries(adjustments),budget:Number.isFinite(budget)?budget:null,assets:artworkRows};
  }
  function candidateHistory(id,fingerprint,before,skip=[]){
    const {plan,byVersion,staleSources}=load(id);
    const frame=plan.assets.find(a=>a.fingerprint===fingerprint);
    if(!frame)throw err(404,'This frame is not part of the approved plan.');
    const cursor=before==null?Number.MAX_SAFE_INTEGER:Number(before);
    if(!Number.isSafeInteger(cursor)||cursor<1)throw err(400,'Invalid version history cursor.');
    if(skip.length>12||skip.some(x=>!/^[-0-9a-f]{36}$/.test(x)))throw err(400,'Invalid saved version selection.');
    const omit=skip.length?' AND r.id NOT IN ('+skip.map(()=>'?').join(',')+')':'';

    const rows=all(`SELECT r.rowid AS cursor,r.id,r.meta,r.scene_id,a.mime FROM imagegen_results r JOIN assets a ON a.id=r.id
      WHERE r.project_id=? AND (json_extract(r.meta,'$.sequenceKey') IN (?,?) OR json_extract(r.meta,'$.frameBaseKey')=?) AND r.state!='discarded'
      AND json_extract(r.meta,'$.matteOf') IS NULL AND r.rowid<?${omit} ORDER BY r.rowid DESC LIMIT 9`,id,fingerprint,frame.baseFingerprint,frame.baseFingerprint,cursor,...skip);
    const page=rows.slice(0,8);
    return {items:page.map(r=>{const meta=JSON.parse(r.meta);return {id:r.id,mime:r.mime,sceneId:r.scene_id,alpha:meta.alpha,model:meta.model,meta,outdated:meta.sequenceKey!==fingerprint,sourceOutdated:staleSources.has(r.id),...(meta.sequenceKey===fingerprint?candidateVisualReview(id,frame,r.id):{}),prepared:byVersion.get(meta.sequenceKey+':'+r.id)??null};}),
      next:rows.length>8?page.at(-1).cursor:null};
  }
  function frameDestination(id,fingerprint){
    const {plan,shots}=load(id);
    const asset=plan.assets.find(x=>x.fingerprint===fingerprint);
    if(!asset)throw err(404,'This image requirement is no longer part of the approved plan.');
    const scene=shots.find(q=>q.id===asset.uses[0].shotId)?.localSceneId;
    if(!scene)throw err(409,'The linked production scene no longer exists.');
    return scene;
  }
  const isFullFrame=(id,fingerprint)=>load(id).plan.assets.find(x=>x.fingerprint===fingerprint)?.fullFrame===true;
  const requirementKind=role=>['character','expression','face','mouth'].includes(role)?'character':role==='object'?'object':'background';
  function requiredReferences(id,loaded,frames,references,candidates,missingOnly=false,includeApproved=false,conditioningOnly=false){
    const prefs=migrateVisualConfig(loaded.config).generation, rows=new Map(references.map(r=>[r.key,r])), owners=new Map(references.map(r=>[r.id,r]));
    const result=new Map();
    for(const frame of frames){
      const primaryRequired=frame.fullFrame&&frame.visualContext?.primaryConditioningId;
      const conditioningGate=conditioningOnly&&frame.fullFrame&&(frame.guidedReview||primaryRequired);
      const dependencies=conditioningGate?(frame.conditioningIdentity?[frame.conditioningIdentity]:[]):frame.fullFrame&&frame.visualContext?.explicitVisibility?frame.visualContext.identities:frame.fullFrame?loaded.draft.scenes.flatMap(scene=>scene.production.shots.filter(shot=>frame.uses.some(use=>use.shotId===shot.id)).flatMap(shot=>[
        ...(prefs.characterConsistency?loaded.draft.characters.filter(c=>shot.characterIds?.includes(c.identity?.id)).map(c=>({kind:'character',name:c.name})):[]),
        ...(prefs.environmentConsistency?[{kind:'background',name:scene.environment}]:[]),
        ...(loaded.draft.props??[]).filter(p=>shot.objectIds?.includes(p.id)).map(p=>({kind:'object',name:p.name,shotRequired:true}))
      ])):[{kind:requirementKind(frame.role),name:frame.subjectName}];
      // Broad generation/readiness scope includes every normal dependency plus
      // the same explicit conditioning identity that can block the narrow gate.
      const scopedDependencies=[...dependencies,...(!conditioningGate&&primaryRequired&&frame.conditioningIdentity?[frame.conditioningIdentity]:[])];
      for(const dependency of scopedDependencies){
      if(!dependency.name)continue;
      const kind=dependency.kind,key=kind+':'+dependency.name.trim().toLowerCase(),row=rows.get(key);
      const explicitlyRequired=!!primaryRequired&&frame.visualContext.primaryConditioningId===dependency.id;
      // An object a shot uses is required for its references; an object only visible in a shot stays optional.
      if(!explicitlyRequired&&(kind==='character'?!prefs.characterConsistency:kind==='background'?!prefs.environmentConsistency:!row?.required&&!dependency.shotRequired))continue;
      const owner=owners.get(row?.identity_source)??row;
      const roster=kind==='character'?loaded.draft.characters:kind==='background'?loaded.draft.environments:loaded.draft.props;
      const identity=roster?.find(x=>x.name===dependency.name),spec=identity?.identity??identity;
      const current=imagegen.requirements?.referenceFor(id,kind,dependency.name);
      const referenceIds=[...new Set([...(spec?.referenceIds??[]),...(current?.library_id?[current.library_id]:[])])];
      const renderingStyle=migrateVisualConfig(loaded.config,loaded.draft.artDirection?.fields).renderingStyle;
      const approved=referenceIds.some(ref=>imagegen.referenceCompatibility?.(id,ref,kind,renderingStyle).ok);
      if(approved&&!includeApproved)continue;
      if(missingOnly&&owner&&owner.referenceStatus!=='missing')continue;
      const ownerKey=owner?.key??key;
      let need=result.get(ownerKey);
      if(!need){
        const matching=owner&&candidates.some(x=>x.requirement_id===owner.id&&!x.meta.inspection?.blocking?.length
          &&(x.meta.identityRevision?x.meta.identityRevision===owner.identityRevision:!owner.referenceStale));
        need={key:ownerKey,id:owner?.id??null,name:owner?.name??dependency.name,kind,stage:approved?'approved':owner?.referenceStatus==='approved'?'outdated':owner?.referenceStatus??(matching?'review':'missing'),frames:[]};
        result.set(ownerKey,need);
      }
      if(!need.frames.includes(frame.fingerprint))need.frames.push(frame.fingerprint);
      }
    }
    return [...result.values()];
  }
  function checkGenerationScope({shots},{sceneId,shotId,subjectId,sequenceId,actionId,requirementId,actionFrame,frame}){
    if(frame!==undefined&&(!sequenceId||!Number.isSafeInteger(frame)||frame<0))throw err(400,'Select one sequence and a valid frame.');
    if(actionFrame!==undefined&&(!sequenceId||!actionId||!Number.isSafeInteger(actionFrame)||actionFrame<0))throw err(400,'Select one action and a valid action frame.');
    if(requirementId!==undefined&&(typeof requirementId!=='string'||requirementId.length>128))throw err(400,'Invalid action requirement ID.');
    if(sceneId&&!shots.some(q=>q.sceneId===sceneId)||shotId&&!shots.some(q=>q.id===shotId)||sequenceId&&!shots.some(q=>q.sequences.some(s=>s.id===sequenceId)))throw err(404,'Production scope not found.');
    const selected=shots.filter(q=>(!sceneId||q.sceneId===sceneId)&&(!shotId||q.id===shotId)).flatMap(q=>q.sequences).filter(s=>!sequenceId||s.id===sequenceId);
    if(subjectId&&!selected.some(s=>s.subjectId===subjectId||s.actions?.some(a=>a.subjectId===subjectId)))throw err(404,'Subject scope not found.');
    if(actionId&&!selected.some(s=>s.actions?.some(a=>a.id===actionId)))throw err(404,'Action scope not found.');
    if(requirementId&&!selected.some(s=>s.actions?.length))throw err(404,'Action requirement scope not found.');
  }
  function checkGenerationBudget(loaded,count){
    const {project,plan,budget}=loaded,pending=imageOperations(project.id);
    if(count+plan.assets.filter(x=>!lifecycle(loaded,x).needsGeneration||pending.get(x.fingerprint)==='generating').length>budget)
      throw err(409,'This generation would exceed the saved image budget. Use a smaller scope or increase the budget in Creative Studio.');
  }
  function generationPrerequisites(id,loaded,frames,body={}){
    const gate=openingGate(loaded,frames,body);
    const references=imagegen.requirements?.list().filter(r=>r.project_id===id)??[];
    const candidates=imagegen.referenceResults(id);
    const needs=imagegen.requirements?requiredReferences(id,loaded,gate.ready,references,candidates,false,false,true):[];
    const bypass=body.bypassConsistency===true&&frames.length===1&&Number.isSafeInteger(body.frame);
    return {...gate,needs,bypass};
  }
  // Reference prompts are inspected before anything is generated; without an inspection this only says what to inspect.
  const referenceJob=async(id,requirementIds,body)=>typeof body.inspectionId==='string'
    ?imagegen.batch(id,{inspectionId:body.inspectionId,requirementIds,confirm:body.confirm===true})
    :{needsInspection:true,requirementIds,message:'Check the reference prompts, then generate.'};
  async function productionAssets(id,body={}){
    const loaded=loadWithReferences(id);
    if(body.referenceMode!==undefined&&!['missing','updated','all','regenerate'].includes(body.referenceMode))throw err(400,'Choose missing, updated or all required references.');
    if(body.referenceIds!==undefined&&(!Array.isArray(body.referenceIds)||body.referenceIds.length>120||body.referenceIds.some(id=>typeof id!=='string')))throw err(400,'Choose valid reference identifiers.');
    if(body.referenceKeys!==undefined&&(!Array.isArray(body.referenceKeys)||body.referenceKeys.length>120||body.referenceKeys.some(key=>typeof key!=='string'||key.length>240)))throw err(400,'Choose valid reference keys.');
    if(!imagegen.requirements)throw err(501,'Reference requirements are unavailable.');
    checkGenerationScope(loaded,body);
    const {sceneId,shotId,subjectId,sequenceId,actionId,requirementId,actionFrame,frame}=body;
    const selected=generationScope(loaded.plan,{sceneId,shotId,subjectId,sequenceId,actionId,requirementId,actionFrame,frame,missingOnly:body.referencesOnly!==true})
      .filter(a=>body.referencesOnly===true||lifecycle(loaded,a).needsGeneration&&imageOperations(id).get(a.fingerprint)!=='generating');
    const gate=body.referencesOnly===true?{ready:selected,waiting:[]}:generationPrerequisites(id,loaded,selected,body);
    const scoped=gate.ready;
    if(!scoped.length&&gate.waiting.length)return {awaitingOpeningApproval:true,deferred:gate.waiting.length,message:'Prepare and approve the opening frame before generating its remaining states.'};
    if(!scoped.length)return {message:body.referencesOnly===true?'No missing references in this selection. Existing drafts and approved references were kept.':'No missing artwork in this selection. Prepare or review the existing candidates.'};
    if(body.reviewFirst!==true&&body.referencesOnly!==true)checkGenerationBudget(loaded,scoped.length);
    const refs=imagegen.requirements.list().filter(r=>r.project_id===id);
    const candidates=imagegen.referenceResults(id);
    if(body.referencesOnly===true){
      // Regenerating covers every required identity, approved ones included. It only adds candidates.
      const again=body.referenceMode==='regenerate';
      const selectedReferences=requiredReferences(id,loaded,scoped,refs,candidates,false,again).filter(r=>again?true:body.referenceMode==='updated'?r.stage==='outdated':body.referenceMode==='all'?['missing','outdated','failed'].includes(r.stage):r.stage==='missing').filter(r=>(!body.referenceIds||body.referenceIds.includes(r.id))&&(!body.referenceKeys||body.referenceKeys.includes(r.key)));
      const unresolved=selectedReferences.filter(r=>!r.id);
      if(unresolved.length)throw err(409,'Reference requirements could not be reconciled for '+unresolved.map(r=>r.name).join(', ')+'. Review these identities in the approved creative plan. No generation was started.');
      const referenceIds=selectedReferences.map(r=>r.id);
      if(!referenceIds.length)return {referenceIds:[],message:'No missing references in this selection. Existing drafts and approved references were kept.'};
      const job=await referenceJob(id,referenceIds,body);
      return {message:(again?'New reference candidates':'Missing references')+' are being generated. Existing drafts and approved references were kept.',...job,references:true,referenceIds};
    }
    const missing=requiredReferences(id,loaded,scoped,refs,candidates,false,false,true);
    const prefs=migrateVisualConfig(loaded.config).generation;
    if(missing.length){
      const referenceIds=missing.flatMap(r=>r.id?[r.id]:[]);
      const ready=missing.flatMap(r=>r.id&&r.stage!=='review'?[r.id]:[]);
      if(body.reviewFirst===true||prefs.referenceGeneration==='manual'||!ready.length)return {awaitingApproval:true,references:referenceIds,referenceIds,
        message:missing.some(r=>r.stage!=='review')?'Create or choose the required references below, then approve them before generating artwork.':'Approve the required references below, then generate artwork for this selection.'};
      const job=await referenceJob(id,ready,body);
      return {message:'Reference candidates are being generated. Approve them below, then generate artwork for this selection.',...job,references:true,referenceIds};
    }
    if(body.reviewFirst===true)return {referenceIds:[],message:'Your required references are ready. Use Generate artwork to start.'};
    return generate(id,body);
  }
  async function generate(id,body,inspectOnly=false){
    const loaded=loadWithReferences(id);
    const revision=imagegen.generationRevision?.(id);
    const {project,plan,shots,byKey,bindings}=loaded;
    const {sceneId,shotId,subjectId,sequenceId,actionId,requirementId,actionFrame,frame,confirm}=body??{};
    checkGenerationScope(loaded,body??{});
    // A batch redo names each frame and the prompt to remake it with.
    const corrections=body?.corrections;
    if(corrections!==undefined){
      const text=v=>typeof v==='string'&&v.length<=4000&&!v.includes('\0');
      if(inspectOnly||body.replace!==true||!corrections||typeof corrections!=='object'||Array.isArray(corrections))throw err(400,'Choose the pictures to remake.');
      const entries=Object.values(corrections);
      if(!entries.length||entries.length>120||entries.some(c=>!c||!text(c.positive)||!c.positive.trim()||c.negative!==undefined&&!text(c.negative)))throw err(400,'Give each picture a prompt of up to 4000 characters, for at most 120 pictures.');
      if(['positive','negative','seed','sourceId','maskId','referenceId','poseAssetId','inspectionReceipt','frame'].some(k=>body[k]!==undefined))throw err(400,'A batch redo takes only the per-picture prompts.');
    }
    const redo=body?.replace===true||inspectOnly;
    // A frame can have its own model; it wins over the run's choice.
    const own=body?.models??{};
    if(typeof own!=='object'||Array.isArray(own)||Object.keys(own).length>300||Object.values(own).some(v=>v!=='sdxl'&&v!=='animagine'))throw err(400,'Choose Stable Diffusion XL or Animagine XL for each frame.');
    let pose=null;
    if(body?.poseAssetId){
      if(frame===undefined)throw err(400,'Pose guidance applies to a single character frame.');
      const guide=get('SELECT a.id,a.mime,a.bytes FROM assets a JOIN scenes s ON a.scene_id=s.id WHERE a.id=? AND s.project_id=?',body.poseAssetId,id);
      if(!guide||!['image/png','image/jpeg','image/webp'].includes(guide.mime)||guide.bytes>16*1024*1024)throw err(400,'Choose a valid pose image from this project.');
      const strength=body.poseStrength??.7;
      if(typeof strength!=='number'||!Number.isFinite(strength)||strength<.1||strength>1)throw err(400,'Use pose strength from 0.1 to 1.');
      pose={asset:guide.id,mime:guide.mime,detect:body.poseDetect===true,strength};
    }
    if(redo&&!inspectOnly&&!confirm)throw err(409,'Confirm before making new versions.');
    const selectable=generationScope(plan,{sceneId,shotId,subjectId,sequenceId,actionId,requirementId,actionFrame,frame,missingOnly:!redo});
    const selected=selectable.filter(x=>(!corrections||Object.hasOwn(corrections,x.fingerprint))&&(inspectOnly||redo&&frame!==undefined||(redo?lifecycle(loaded,x).hasArtwork:lifecycle(loaded,x).needsGeneration)));
    // "Generate missing" must not add a second copy of a frame already running or waiting.
    const pending=imageOperations(id);
    if(!redo&&!inspectOnly&&selected.length&&selected.every(x=>pending.get(x.fingerprint)==='generating'))throw err(409,'These frames are already being generated or waiting their turn.','busy');
    if(!redo&&!inspectOnly)selected.splice(0,selected.length,...selected.filter(x=>pending.get(x.fingerprint)!=='generating'));
    if(corrections&&selected.length!==Object.keys(corrections).length)throw err(409,'Some of these pictures changed. Refresh the review and try again.');
    const gate=generationPrerequisites(id,loaded,selected,body??{});
    const rows=inspectOnly?selected:gate.ready;
    if(!inspectOnly&&gate.needs.length&&!gate.bypass)throw err(409,'Approve a compatible current reference before generating this selection: '+gate.needs.map(r=>r.name).join(', ')+'. Review required references first.');
    if(!inspectOnly&&!rows.length&&gate.waiting.length)throw err(409,'Prepare and approve the opening frame before generating its remaining states.');
    if(redo&&!rows.length)throw err(409,'No frames with an image match this selection.');
    const newCount=rows.filter(x=>lifecycle(loaded,x).needsGeneration&&pending.get(x.fingerprint)!=='generating').length;
    if(!inspectOnly)checkGenerationBudget(loaded,newCount);
    const queuedKeys=new Set(rows.map(x=>x.fingerprint));
    const generationRows=rows.map(x=>{
      const chosen=x.uses.find(u=>(!sceneId||sceneId===u.sceneId)&&(!shotId||shotId===u.shotId)&&(!sequenceId||sequenceId===u.sequenceId)&&(!actionId||actionId===u.actionId)&&(!requirementId||requirementId===u.requirementId)&&(actionFrame===undefined||actionFrame===u.actionFrame)&&(frame===undefined||frame===u.frame));
      const planned=shots.find(q=>q.id===chosen.shotId), seq=planned.sequences.find(s=>s.id===chosen.sequenceId);
      const action=chosen.actionId?seq.actions?.find(a=>a.id===chosen.actionId):null;
      const link=get('SELECT scene_id FROM creative_scene_keys WHERE project_id=? AND plan_id=? AND present=1',id,chosen.sceneId);
      if(!link)throw err(409,'The production scene is no longer available.');
      if(pose&&seq.kind!=='character'&&!(x.fullFrame&&x.visualContext?.identities.some(i=>i.kind==='character')))throw err(400,'Pose guidance requires a visible character in this frame.');
      const sequence=plan.sequences.find(s=>s.sequenceId===chosen.sequenceId);
      const previousActionFrame=chosen.actionId&&chosen.actionFrame>0?plan.assets.find(asset=>asset.uses.some(use=>use.sequenceId===chosen.sequenceId&&use.actionId===chosen.actionId&&use.actionFrame===chosen.actionFrame-1)):null;
      const previousKey=chosen.actionId?previousActionFrame?.fingerprint:sequence?.assets[chosen.frame-1],previous=bindings.get(previousKey);
      const history=byKey.get(x.fingerprint)?.[0]?.meta;
      const openingKey=sequence?.fullFrame&&sequence.method==='frames'?sequence.assets[0]:null;
      const openingBinding=openingKey&&chosen.frame>0?bindings.get(openingKey):null;
      const guided=loaded.config.generation?.productionMode==='guided';
      const gated=(guided||loaded.config.generation?.approveOpeningFrameFirst===true)&&!!openingKey;
      const acceptedPrevious=previous?.approved&&!loaded.visualRejected.has(previousKey)&&(!guided||!x.fullFrame||loaded.visualAccepted.has(previousKey));
      const acceptedOpening=openingBinding?.approved&&!loaded.visualRejected.has(openingKey)&&(!guided||loaded.visualAccepted.has(openingKey));
      if(guided&&x.fullFrame&&body?.sourceId&&!plan.assets.some(a=>loaded.visualAccepted.has(a.fingerprint)&&bindings.get(a.fingerprint)?.original_id===body.sourceId))throw err(409,'Guided production requires a visually accepted source artwork. Choose an accepted frame or remove the source.');
      const provisional=!gated&&!chosen.actionId&&!previous?.approved&&previousKey
        ?byKey.get(previousKey)?.find(c=>currentCandidate(c)&&c.id!==previous?.original_id&&c.meta.inspection&&c.meta.checkpoint&&candidateVisualReview(id,plan.assets.find(a=>a.fingerprint===previousKey)??{},c.id).visualReview?.status!=='needs-correction'):null;
      return {...x,openingFingerprint:openingKey??null,actionId:chosen.actionId??null,actionFrame:chosen.actionFrame??null,requirementId:chosen.requirementId??null,
        pose,choice:Object.hasOwn(own,x.fingerprint)?own[x.fingerprint]:undefined,previous:acceptedPrevious?previous.original_id:gated&&acceptedOpening?openingBinding.original_id:provisional?.id??null,
        dependency:!gated&&!chosen.actionId&&previousKey!==x.fingerprint&&queuedKeys.has(previousKey)?previousKey:null,seed:history?.seed,checkpoint:body?.checkpoint??null,sceneId:link.scene_id,
        name:action?seq.name+' · '+action.name+' · '+x.change:seq.name+' · frame '+(chosen.frame+1)};
    });
    if(inspectOnly){const items=await imagegen.inspectSequences(project,generationRows,body??{},revision);for(const item of items){if(gate.waiting.some(x=>x.fingerprint===item.sequenceKey))item.warnings.push('Opening-frame approval is required before generating this state.');const needs=gate.needs.filter(x=>x.frames.includes(item.sequenceKey));if(needs.length)item.warnings.push((gate.bypass?'Explicit one-frame bypass of':'Approve compatible current')+' required references: '+needs.map(r=>r.name).join(', '));}return {items,readiness:{waiting:gate.waiting,missingReferences:gate.needs,bypass:gate.bypass,budgetExceeded:plan.assets.filter(x=>!lifecycle(loaded,x).needsGeneration).length+newCount>loaded.budget}};}
    const job=await imagegen.generateSequences(project,generationRows,{...body,confirm:confirm===true},revision);
    return gate.waiting.length?{...job,deferred:gate.waiting.length,message:rows.length+' images queued; '+gate.waiting.length+' dependent states wait for opening-frame approval. Existing candidates are kept.'}:job;
  }
  async function processFrame(asset,candidate){
    const original=await readFile(join(media,candidate.id));
    // New artwork is opaque even where an older plan asks for transparency. Saved transparent images keep their crop.
    let geometry=describeFrame(original,asset.alpha&&!!candidate.alpha);
    if(['background','midground','foreground'].includes(asset.role))geometry={...geometry,x:0,y:0,width:geometry.w,height:geometry.h};
    return {geometry,assetId:candidate.id,digest:createHash('sha256').update(original).digest('hex')};
  }
  function scopedAssets(plan,scope){
    const {sceneId,shotId,sequenceId,fingerprint}=scope??{};
    return plan.assets.filter(a=>(!fingerprint||a.fingerprint===fingerprint)&&a.uses.some(u=>
      (!sceneId||u.sceneId===sceneId)&&(!shotId||u.shotId===shotId)&&(!sequenceId||u.sequenceId===sequenceId)));
  }
  function prepare(id,scope){
    const {plan,byKey,byVersion}=load(id,{candidateId:scope?.candidateId});
    if(scope?.candidateId&&!scope.fingerprint)throw err(400,'Select the artwork frame that matches this candidate.');
    if(scope?.refineCutout===true||scope?.segment===true)throw err(410,'Wanderer no longer makes cutouts. Saved artwork is unchanged.');
    let selections=null;
    if(scope?.selections!==undefined){
      if(!Array.isArray(scope.selections)||!scope.selections.length||scope.selections.length>120||scope.selections.some(x=>!x||typeof x.fingerprint!=='string'||typeof x.candidateId!=='string'))throw err(400,'Choose up to 120 exact prepared artwork candidates.');
      selections=new Map(scope.selections.map(x=>[x.fingerprint,x.candidateId]));
      if(selections.size!==scope.selections.length)throw err(400,'Each artwork can appear once in a preparation batch.');
    }
    const items=scopedAssets(plan,scope).filter(asset=>!selections||selections.has(asset.fingerprint)).flatMap(asset=>{
      const candidates=byKey.get(asset.fingerprint)??[];
      const candidateId=selections?.get(asset.fingerprint)??scope?.candidateId;
      const candidate=candidateId?candidates.find(c=>c.id===candidateId):candidates.find(currentCandidate);
      if(candidate&&(asset.referenceOutdated||!currentCandidate(candidate))){if(candidateId)throw err(409,'This artwork has an outdated source or reference. Generate a current candidate instead.');return [];}
      return candidate&&!byVersion.has(asset.fingerprint+':'+candidate.id)?[{asset,candidate}]:[];
    });
    if(!items.length)throw err(409,'No generated frames in this scope need preparation.');
    if(items.length>120)throw err(409,'Prepare up to 120 frames at a time. Choose a smaller scope.');
    const job=randomUUID(),sceneId=items[0].candidate.sceneId;
    // Preparing is local resizing, not ComfyUI generation, so it runs alongside image jobs.
    // It still waits for a video render, another preparation, and any other job in this scene.
    if(lock.holder()?.kind==='export'||get("SELECT r.job_id FROM sequence_job_requests r JOIN jobs j ON j.id=r.job_id WHERE r.kind='prepare' AND j.state='running'")||get("SELECT id FROM jobs j WHERE j.scene_id=? AND j.state='running' AND j.id NOT IN (SELECT job_id FROM imagegen_jobs)",sceneId))
      throw err(409,'Wait for the current media job to finish.');
    try{
      tx(()=>{run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)',job,sceneId,'Prepare sequence artwork','running','Checking images',0,items.length,Date.now(),Date.now(),null);
        rememberJob(job,id,'prepare',scope);for(const {asset,candidate} of items)run('INSERT INTO sequence_job_items VALUES (?,?,?,?,?,?,?)',job,id,asset.fingerprint,candidate.id,'pending',null,Date.now());});
    }catch(e){lock.release(job);throw e;}
    const controller=new AbortController();
    // A large selection can outlast the lock's 60 s staleness window.
    const heartbeat=setInterval(()=>lock.beat(job),10_000);heartbeat.unref();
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
            run("UPDATE sequence_job_items SET state='completed',detail=NULL,updated=? WHERE job_id=? AND fingerprint=? AND candidate_id=?",Date.now(),job,asset.fingerprint,candidate.id);
            count++;
          }catch(e){
            if(controller.signal.aborted)throw e;
            const detail=String(e.message??'Unable to prepare frame.').slice(0,240);
            failures.push(label+': '+detail);
            run("UPDATE sequence_job_items SET state='failed',detail=?,updated=? WHERE job_id=? AND fingerprint=? AND candidate_id=?",detail,Date.now(),job,asset.fingerprint,candidate.id);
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
      }finally{clearInterval(heartbeat);lock.release(job);active.delete(job);publish();exporter?.kick?.();}
    })();
    return {id:job};
  }
  function approveFrames(id,scope){
    const {plan,byKey,byVersion,bindings}=load(id,{candidateId:scope?.candidateId});
    if(scope?.candidateId&&!scope.fingerprint)throw err(400,'Select the exact frame to replace.');
    // A recorded visual rejection is never approved over. Bulk approval skips it and says so; a single approval refuses it.
    const rejected=[];
    const rows=scopedAssets(plan,scope).flatMap(a=>{
      const binding=bindings.get(a.fingerprint);
      if(binding?.approved&&!scope?.candidateId)return [];
      const candidates=byKey.get(a.fingerprint)??[];
      if(scope?.candidateId){const exact=candidates.find(c=>c.id===scope.candidateId);if(exact&&(a.referenceOutdated||!currentCandidate(exact)))throw err(409,'This artwork has an outdated source or reference. Generate a current candidate instead.');}
      if(a.referenceOutdated)return [];
      const selected=candidates.find(c=>currentCandidate(c)&&(scope?.candidateId?scope.candidateId===c.id:c.id!==binding?.original_id)&&byVersion.has(a.fingerprint+':'+c.id));
      const v=selected?byVersion.get(a.fingerprint+':'+selected.id):null;
      const recorded=v?candidateVisualReview(id,a,v.original_id).visualReview:null;
      if(recorded?.status==='needs-correction'&&!recorded.override){
        if(scope?.candidateId)throw err(409,'This artwork failed its visual review. Acknowledge the issue with a reason, then approve it.','needs_acknowledgement');
        rejected.push(a.fingerprint);return [];
      }
      return v?[v]:[];
    });
    if(!rows.length&&rejected.length)throw err(409,`${rejected.length} prepared picture${rejected.length===1?' needs':'s need'} correction. Acknowledge each visual issue with a reason, then approve it.`,'needs_acknowledgement');
    if(!rows.length)throw err(409,'No new prepared artwork in this scope. Prepare it before approving.');
    let dependentFrames=0;
    tx(()=>{
      const replaced=new Set();
      for(const v of rows){
        const prior=bindings.get(v.fingerprint);
        if(prior&&prior.original_id!==v.original_id)replaced.add(prior.original_id);
        run(`INSERT INTO sequence_frames VALUES (?,?,?,?,?,?) ON CONFLICT(project_id,fingerprint) DO UPDATE SET
          original_id=excluded.original_id,asset_id=excluded.asset_id,updated=excluded.updated,approved=excluded.approved`,id,v.fingerprint,v.original_id,v.asset_id,Date.now(),Date.now());
        // Approving is your acceptance of this exact picture: the visual record says every required check passed.
        const frame=plan.assets.find(a=>a.fingerprint===v.fingerprint&&a.fullFrame);
        if(frame){
          const current=candidateVisualReview(id,frame,v.original_id),required=current.requiredVisualCriteria,prior=current.visualReview;
          const checks=Object.fromEntries(visualReviewCriteria.map(c=>[c.id,c.optional&&!required.includes(c.id)?'not-applicable':'pass']));
          // An acknowledged rejection keeps its original findings and reason beside the acceptance.
          const acknowledgedIssue=prior?.status==='needs-correction'?{status:prior.status,checks:prior.checks,notes:prior.notes,reviewedAt:prior.reviewedAt,override:prior.override??null}:undefined;
          const review={checks,status:'accepted',basis:visualReviewBasis(frame,v.original_id),notes:'Accepted when approved.',reviewedAt:Date.now(),...(acknowledgedIssue?{acknowledgedIssue}:{})};
          run('INSERT OR REPLACE INTO sequence_visual_reviews (project_id,fingerprint,candidate_id,basis,review) VALUES (?,?,?,?,?)',id,frame.fingerprint,v.original_id,review.basis,JSON.stringify(review));
        }
      }
      // Approved descendants conditioned on an earlier frame are stale after
      // that frame is replaced. Keep their versions for inspection and restore.
      while(replaced.size){
        const old=[...replaced];replaced.clear();
        for(const originalId of old)for(const child of all(`SELECT f.fingerprint,f.original_id FROM sequence_frames f
          JOIN imagegen_results r ON r.id=f.original_id WHERE f.project_id=? AND f.approved IS NOT NULL
          AND json_extract(r.meta,'$.source.asset')=?
          AND f.fingerprint<>COALESCE((SELECT json_extract(parent.meta,'$.sequenceKey') FROM imagegen_results parent WHERE parent.id=?),'')`,id,originalId,originalId)){
          run('UPDATE sequence_frames SET approved=NULL WHERE project_id=? AND fingerprint=?',id,child.fingerprint);
          replaced.add(child.original_id);dependentFrames++;
        }
      }
    });
    const approved=rows.filter(v=>get('SELECT approved FROM sequence_frames WHERE project_id=? AND fingerprint=?',id,v.fingerprint)?.approved).length;
    invalidate(id);publish();return {approved,dependentFrames,needsAcknowledgement:rejected.length};
  }
  const alphaVersions=r=>new Map([...r.bindings].flatMap(([key,v])=>{
    const version=r.byVersion.get(key+':'+v.original_id);
    return version&&v.approved?[[key,{assetId:v.asset_id,...version}]]:[];
  }));
  function audioRows(id,loaded,scope){
    const {shots,config}=loaded;
    return shots.filter(q=>(!scope.sceneId||q.sceneId===scope.sceneId)&&(!scope.shotId||q.id===scope.shotId)).flatMap(q=>q.sequences.filter(s=>s.method==='audio'&&(!scope.sequenceId||s.id===scope.sequenceId)).map(seq=>{
      const identity=seq.kind==='narration'?narrationVoiceKey:seq.kind==='dialogue'?seq.subjectId:null;
      const voice=identity?(get('SELECT voice FROM sequence_voices WHERE project_id=? AND identity=?',id,identity)?.voice??localVoices[0]):localVoices[0];
      const key=audioKey(seq,config.language,voice);
      const saved=get('SELECT * FROM sequence_audio WHERE project_id=? AND sequence_id=? AND key=?',id,seq.id,key);
      return {seq,shot:q,key,saved,voice,identity};
    }));
  }
  function setVoice(id,body){
    const loaded=load(id);
    if(typeof body?.sequenceId!=='string'||!body.sequenceId)throw err(400,'Select a narration or dialogue sequence.');
    const item=audioRows(id,loaded,{sequenceId:body.sequenceId}).find(x=>x.identity);
    if(loaded.config.language!=='English'||!item||!voiceOptions().some(v=>v.id===body.voice))throw err(400,'Choose a supported and available local voice.');
    if(lock.holder())throw err(409,'Wait for the active media job to finish before changing the voice.');
    run('INSERT INTO sequence_voices VALUES (?,?,?) ON CONFLICT(project_id,identity) DO UPDATE SET voice=excluded.voice',id,item.identity,body.voice);
    invalidate(id);publish();return {voice:body.voice};
  }
  function audioHistory(id,sequenceId,key){
    return all(`SELECT id,key,asset_id,duration,metadata,created FROM sequence_audio_history WHERE project_id=? AND sequence_id=?
      UNION ALL SELECT NULL,key,asset_id,duration,metadata,created FROM sequence_audio WHERE project_id=? AND sequence_id=? AND key!=?
      ORDER BY created DESC LIMIT 12`,id,sequenceId,id,sequenceId,key).map(v=>({
      id:v.id,assetId:v.asset_id,duration:v.duration,created:v.created,compatible:v.key===key,
      source:JSON.parse(v.metadata).source??'saved audio',
    }));
  }
  function storeAudio(id,sequenceId,key,assetId,duration,meta){
    const previous=get('SELECT * FROM sequence_audio WHERE project_id=? AND sequence_id=? AND key=?',id,sequenceId,key);
    if(previous)run('INSERT INTO sequence_audio_history VALUES (?,?,?,?,?,?,?,?)',randomUUID(),id,sequenceId,key,
      previous.asset_id,previous.duration,previous.metadata,previous.created);
    run(`INSERT INTO sequence_audio VALUES (?,?,?,?,?,?,?) ON CONFLICT(project_id,sequence_id,key) DO UPDATE SET
      asset_id=excluded.asset_id,duration=excluded.duration,metadata=excluded.metadata,created=excluded.created`,id,sequenceId,key,assetId,duration,meta,Date.now());
  }
  function restoreAudio(id,body){
    if(lock.holder())throw err(409,'Wait for the current media job before changing audio versions.');
    const {sequenceId,versionId}=body??{};
    if(typeof sequenceId!=='string'||typeof versionId!=='string')throw err(400,'Choose a cue and a saved version.');
    const row=audioRows(id,load(id),{sequenceId})[0];
    const version=get('SELECT * FROM sequence_audio_history WHERE id=? AND project_id=? AND sequence_id=?',versionId,id,sequenceId);
    if(!row||!version)throw err(404,'Saved cue version not found.');
    if(row.key!==version.key)throw err(409,'This recording is from a different script, voice or speaking window. Review it in history.');
    if(row.saved?.asset_id===version.asset_id&&row.saved?.metadata===version.metadata)return {sequenceId,assetId:version.asset_id};
    tx(()=>storeAudio(id,sequenceId,row.key,version.asset_id,version.duration,version.metadata));invalidate(id);publish();
    return {sequenceId,assetId:version.asset_id};
  }
  async function prepareAudio(id,scope){
    const loaded=load(id),rows=audioRows(id,loaded,scope??{});
    const source=scope?.sourceId?get(`SELECT a.* FROM assets a JOIN scenes s ON s.id=a.scene_id WHERE a.id=? AND s.project_id=? AND a.mime IN ('audio/wav','audio/mpeg')`,scope.sourceId,id):null;
    if(scope?.sourceId&&(!source||!scope.sequenceId||rows.length!==1))throw err(400,'Choose one audio sequence and a WAV or MP3 from this project.');
    const transcript=scope?.transcript;
    if(transcript!==undefined&&(!source||!['dialogue','narration'].includes(rows[0]?.seq.kind)||typeof transcript!=='string'||!transcript.trim()||transcript.length>500||transcript.includes('\0')))
      throw err(400,'Supply a spoken transcript of up to 500 characters for one imported dialogue or narration cue.');
    if(scope?.analyse===true&&(!source||rows[0]?.seq.kind!=='dialogue'))throw err(400,'Select one dialogue recording for phonetic analysis.');
    if(scope?.replaceSpeech===true&&(!scope.sequenceId||rows.length!==1||!['dialogue','narration'].includes(rows[0].seq.kind)))
      throw err(400,'Select one speech sequence to replace.');
    const todo=rows.filter(x=>source||!x.saved||scope?.replaceSpeech===true);
    if(!todo.length)throw err(409,'No new timed audio needs preparation.');
    if(todo.length>100)throw err(409,'Prepare audio for up to 100 cues at a time.');
    const owner=get('SELECT scene_id FROM creative_scene_keys WHERE project_id=? AND plan_id=? AND present=1',id,todo[0].shot.sceneId);
    if(!owner)throw err(409,'The audio scene no longer exists.');
    const job=randomUUID();
    if(!lock.acquire('sequence-audio',job))throw err(409,'Wait for the current media job to finish.');
    try{tx(()=>{
      run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)',job,owner.scene_id,'Prepare sequence audio','running','Preparing timed audio',0,todo.length,Date.now(),Date.now(),null);
      rememberJob(job,id,'audio',scope);
    });}
    catch(e){lock.release(job);throw e;}
    const controller=new AbortController(),signal=controller.signal;
    const task={controller,promise:null};active.set(job,task);publish();
    const heartbeat=setInterval(()=>lock.beat(job),10_000);heartbeat.unref();
    task.promise=(async()=>{
      const failures=[];let done=0,saved=0;
      try{
        for(const {seq,shot,key,voice} of todo){
          signal.throwIfAborted();
          run('UPDATE jobs SET stage=?,updated=? WHERE id=?','Audio · '+seq.name,Date.now(),job);lock.beat(job);publish();
          let assetId=source?.id, staged=null;
          try{
            const result=await buildAudio(seq,loaded.config.language,{input:source?join(media,source.id):null,mime:source?.mime,analyse:scope?.analyse===true,transcript:transcript?.trim(),voice,signal});
            signal.throwIfAborted();
            if(result.bytes){
              assetId=randomUUID();staged=join(media,assetId+'.part');
              await writeFile(staged,result.bytes,{mode:0o600,flag:'wx'});
              await rename(staged,join(media,assetId));
            }
            const sceneId=get('SELECT scene_id FROM creative_scene_keys WHERE project_id=? AND plan_id=? AND present=1',id,shot.sceneId)?.scene_id;
            try{
              tx(()=>{
                if(result.bytes)run('INSERT INTO assets (id,scene_id,name,mime,bytes,created) VALUES (?,?,?,?,?,?)',assetId,sceneId,seq.name+'.wav','audio/wav',result.bytes.length,Date.now());
                storeAudio(id,seq.id,key,assetId,result.duration,JSON.stringify({
                  source:source?'imported recording':result.engine??'local synthesis',transcript:transcript?.trim()??null,phones:result.phones??[],visemes:result.visemes??[],captions:result.captions??[],
                }));
              });
            }catch(e){if(result.bytes)await rm(join(media,assetId),{force:true});throw e;}
            invalidate(id);saved++;
          }catch(e){
            if(signal.aborted)throw e;
            failures.push(String(e.message??'Unable to create local audio.').slice(0,175));
          }finally{if(staged)await rm(staged,{force:true}).catch(()=>{});}
          run('UPDATE jobs SET done=?,updated=? WHERE id=?',++done,Date.now(),job);publish();
        }
        const detail=failures.length?saved+' ready, '+failures.length+' need attention. '+failures.slice(0,2).join('; '):null;
        tx(()=>{
          run('UPDATE jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',saved?'completed':'failed',saved?'Audio prepared':'Audio not prepared',detail,Date.now(),job);
          run('INSERT INTO notices VALUES (?,?,?,?,?,0)',randomUUID(),job,saved?'Sequence audio prepared':'Audio preparation failed',detail??saved+' timed audio cues are ready.',Date.now());
        });
      }catch(e){
        run('UPDATE jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',signal.aborted?'cancelled':'failed',signal.aborted?'Cancelled':'Audio stopped','Completed audio was preserved.',Date.now(),job);
      }finally{clearInterval(heartbeat);lock.release(job);active.delete(job);publish();exporter?.kick?.();}
    })();
    return {id:job};
  }
  function compile(id,scope={},loaded=load(id),fps=loaded.fps??30){
    const attachments=new Map(loaded.attachments);
    const selected=loaded.shots.filter(q=>(!scope.shotId||q.id===scope.shotId)&&(!scope.sceneId||q.sceneId===scope.sceneId));
    for(const q of selected)for(const s of q.sequences){
      const attachment=attachments.get(s.id);
      if(!attachment?.track)continue;
      const frames=loaded.landmarks.get(attachment.parent)?.frames;
      const poses=frames&&trackPoints(frames,attachment.track);
      if(!poses?.some(Boolean))throw err(409,'Reanalyze the approved parent frames for '+s.name+' or switch to manual anchors.');
      attachments.set(s.id,{...attachment,poses});
    }
    const shots=compileShots(loaded.draft,loaded.plan,alphaVersions(loaded),{...scope,allowAudio:true,adjustments:loaded.adjustments,attachments,fps});
    const audio=audioRows(id,loaded,scope);
    return shots.map(shot=>{
      const rows=audio.filter(a=>a.shot.id===shot.id);
      const raw=rows.map(({seq,saved})=>{
        if(!saved)throw err(409,'Prepare timed audio for '+seq.name+' before preview or approval.');
        const {phones,visemes,captions}=JSON.parse(saved.metadata);
        return {id:seq.id,kind:seq.kind,subjectId:seq.subjectId,src:saved.asset_id,start:seq.start,duration:saved.duration,phones,visemes,captions};
      });
      const cues=loaded.config.captions===false?[]:raw.flatMap(a=>a.captions.map(c=>({start:Math.min(a.start+a.duration,a.start+c.start),end:Math.min(a.start+a.duration,a.start+c.end),text:c.text}))).filter(c=>c.end>c.start);
      const tracked={...shot,layers:shot.layers.map(l=>{
        const result=loaded.landmarks.get(l.id);
        if(l.kind!=='character'||!result?.autoMouth)return l;
        if(!result.frames)throw err(409,'Reanalyze the approved character frames or disable automatic mouth artwork for '+shot.title+'.');
        const existing=shot.layers.filter(x=>x.kind==='mouth'&&x.subjectId===l.subjectId);
        return {...l,autoMouthFrames:result.frames.map(r=>r.face),autoMouthExcluded:existing.map(x=>[x.start,x.end])};
      })};
      return {...bindMouth(tracked,raw),audio:mixTracks(raw).map(({phones:_p,visemes:_v,captions:_c,...x})=>x),cues};
    });
  }
  const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const has=id=>wantsSequences(creative.read(id).config.details?.fields);
  const shotSignature=q=>hash(['sequence-shot-v2',q.fps??30,q]);
  function approvalStatus(id,fps=outputRate(id)){
    if(![24,30].includes(fps))throw err(400,'Choose an output frame rate of 24 or 30 fps.');
    const creativeState=creative.read(id);
    if(!creativeState.approved||!has(id)||!isSequencePlan(creativeState.draft))return {visuals:false,compose:false,shots:[]};
    const refs=hash([[...(imagegen.requirements?.dependencyKeys(id,creativeState.draft)??[])].sort(),[...libraryRevisionMap(creativeState.draft)].sort(),all("SELECT l.id,l.asset_id,l.approved FROM library_entries l WHERE l.id IN (SELECT json_extract(meta,'$.reference.libraryId') FROM imagegen_results WHERE project_id=? UNION SELECT json_extract(meta,'$.reference.styleReference.libraryId') FROM imagegen_results WHERE project_id=?) ORDER BY l.id",id,id)]);
    const cached=approvalCache.get(id);
    if(cached?.version===creativeState.version&&cached.refs===refs&&cached.fps===fps)return cached.value;
    const loaded=load(id,{fps}),prior=new Map(all('SELECT * FROM sequence_shot_approvals WHERE project_id=?',id).map(x=>[x.shot_id,x.fingerprint]));
    const status=loaded.shots.map(q=>{
      try{
        const compiled=compile(id,{shotId:q.id},loaded,fps)[0];
        const fingerprint=shotSignature(compiled);
        if(loaded.plan.assets.some(a=>loaded.visualRejected.has(a.fingerprint)&&a.uses.some(u=>u.shotId===q.id)))throw err(409,'This shot has artwork marked Needs correction. Resolve or explicitly acknowledge the visual issue before approving the shot.');
        if(loaded.config.generation?.productionMode==='guided'&&loaded.plan.assets.some(a=>a.fullFrame&&a.uses.some(u=>u.shotId===q.id)&&!loaded.visualReviewed.has(a.fingerprint)))throw err(409,'Guided production requires a visual assessment for each active complete-shot artwork. Review or explicitly acknowledge the outstanding visual issue before approving the shot.');
        if(compiled.actionWarnings?.length)throw new CreativeError(409,compiled.actionWarnings[0].detail+' Adjust the action timing or select a frame rate where every state is visible.');
        return {id:q.id,sceneId:q.sceneId,approved:prior.get(q.id)===fingerprint,ready:true,fingerprint};
      }catch(e){
        if(!(e instanceof CreativeError))throw e;
        return {id:q.id,sceneId:q.sceneId,approved:false,ready:false,reason:e.message};
      }
    });
    const visuals=!!status.length&&status.every(s=>s.approved);
    const composedVersion=visuals?compositionSignature(id,status):null;
    const compose=!!composedVersion&&get('SELECT fingerprint FROM sequence_compose_approvals WHERE project_id=?',id)?.fingerprint===composedVersion;
    const value={visuals,compose:!!compose,shots:status};
    if(approvalCache.size>=100)approvalCache.delete(approvalCache.keys().next().value);
    approvalCache.set(id,{version:creativeState.version,refs,fps,value});
    return value;
  }
  function adjustMotion(id,body){
    const {shots,adjustments,attachments}=load(id), shot=shots.find(q=>q.sequences.some(s=>s.id===body?.sequenceId)), seq=shot?.sequences.find(q=>q.id===body?.sequenceId);
    if(!seq||!['frames','procedural'].includes(seq.method))throw err(400,'Choose an animation or camera sequence.');
    const {speed,intensity}=body;
    if(typeof speed!=='number'||!Number.isFinite(speed)||speed<.5||speed>2||typeof intensity!=='number'||!Number.isFinite(intensity)||intensity<0||intensity>2)
      throw err(400,'Use speed 0.5–2 and intensity 0–2.');
    const {start=seq.start,end=seq.end}=body,timingChanged=start!==seq.start||end!==seq.end;
    if(typeof start!=='number'||!Number.isFinite(start)||typeof end!=='number'||!Number.isFinite(end)||start<0||end>shot.seconds||end<=start)
      throw err(400,'Timing must stay within the shot and have positive duration.');
    if(timingChanged){
      if(seq.kind==='background')throw err(400,'Keep the base background in place for the entire shot.');
      if(shot.sequences.some(x=>x.id!==seq.id&&x.track===seq.track&&
        start<(adjustments.get(x.id)?.end??x.end)&&end>(adjustments.get(x.id)?.start??x.start)))throw err(400,'Timing would overlap another clip on the same track.');
    }
    const parent=attachments.get(seq.id);
    const startOf=s=>adjustments.get(s.id)?.start??s.start,endOf=s=>adjustments.get(s.id)?.end??s.end;
    if(parent){
      const root=shot.sequences.find(s=>s.id===parent.parent);
      if(root&&(start<startOf(root)||end>endOf(root)))throw err(400,'Keep the attached layer within its parent timing.');
    }
    if(shot.sequences.some(s=>attachments.get(s.id)?.parent===seq.id&&(start>startOf(s)||end<endOf(s))))
      throw err(400,'Keep the parent active for the full length of its attached layers.');
    tx(()=>{
      if(!timingChanged)run('DELETE FROM sequence_timing_overrides WHERE project_id=? AND sequence_id=? AND fingerprint=?',id,seq.id,hash(seq));
      else run(`INSERT INTO sequence_timing_overrides VALUES (?,?,?,?,?) ON CONFLICT(project_id,sequence_id,fingerprint) DO UPDATE SET start=excluded.start,end=excluded.end`,id,seq.id,hash(seq),start,end);
      if(speed===1&&intensity===1)run('DELETE FROM sequence_motion_adjustments WHERE project_id=? AND sequence_id=? AND fingerprint=?',id,seq.id,hash(seq));
      else run(`INSERT INTO sequence_motion_adjustments VALUES (?,?,?,?,?) ON CONFLICT(project_id,sequence_id,fingerprint) DO UPDATE SET speed=excluded.speed,intensity=excluded.intensity`,id,seq.id,hash(seq),speed,intensity);
    });
    invalidate(id);publish();return {sequenceId:seq.id,speed,intensity};
  }
  function attachLayer(id,body){
    const {shots,adjustments,landmarks}=load(id),shot=shots.find(q=>q.sequences.some(s=>s.id===body?.sequenceId));
    const seq=shot?.sequences.find(s=>s.id===body.sequenceId);
    if(!seq||!['object','face','expression','mouth'].includes(seq.kind)||!['static','frames'].includes(seq.method))throw err(400,'Select a prepared expression, mouth, face or prop layer.');
    if(body.parent==='')run('DELETE FROM sequence_attachments WHERE project_id=? AND sequence_id=?',id,seq.id);
    else{
      const parent=shot.sequences.find(s=>s.id===body.parent&&s.kind==='character'&&['static','frames'].includes(s.method));
      const coord=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
      const {x,y,scale,poses=[],track=''}=body;
      const allowed=seq.kind==='object'?['','left-hand','right-hand']:seq.kind==='mouth'?['','mouth']:['','face'];
      if(!allowed.includes(track)||track&&!(landmarks.get(parent?.id)?.frames&&trackPoints(landmarks.get(parent.id).frames,track).some(Boolean)))
        throw err(409,'Analyze approved parent frames with the required face or hand model before choosing automatic tracking.');
      if(!parent||seq.kind!=='object'&&seq.subjectId!==parent.subjectId||(adjustments.get(seq.id)?.start??seq.start)<(adjustments.get(parent.id)?.start??parent.start)||(adjustments.get(seq.id)?.end??seq.end)>(adjustments.get(parent.id)?.end??parent.end)||
        !coord(x)||!coord(y)||typeof scale!=='number'||!Number.isFinite(scale)||scale<.01||scale>1||
        !Array.isArray(poses)||poses.length>24||poses.some(p=>p!==null&&(!p||!coord(p.x)||!coord(p.y))))
        throw err(400,'Use a compatible parent covering the overlay playback time, normalized anchors from 0 to 1, and a scale from .01 to 1.');
      tx(()=>{run('DELETE FROM sequence_attachments WHERE project_id=? AND sequence_id=?',id,seq.id);
      run(`INSERT INTO sequence_attachments VALUES (?,?,?,?) ON CONFLICT(project_id,sequence_id,fingerprint) DO UPDATE SET settings=excluded.settings`,
        id,seq.id,hash([seq,parent]),JSON.stringify({parent:parent.id,x,y,scale,poses,...(track?{track}:{})}));});
    }
    invalidate(id);publish();return {sequenceId:seq.id};
  }
  function preview(id,body){
    if(!body?.shotId&&!body?.sceneId&&body?.all!==true)throw err(400,'Select a shot, scene or the whole project for preview.');
    const {shotId,sceneId}=body,fps=body.fps??outputRate(id);
    if(![24,30].includes(fps))throw err(400,'Choose an output frame rate of 24 or 30 fps.');
    const loaded=load(id,{fps});
    const shots=body.composition===true?composed(id,loaded,fps).filter(q=>(!shotId||q.id===shotId)&&(!sceneId||loaded.shots.find(s=>s.id===q.id)?.sceneId===sceneId)):
      compile(id,{shotId,sceneId},loaded,fps);
    if(!shots.length)throw err(404,'Select a valid shot or scene.');
    let seconds=0;
    const timeline=shots.map(s=>{const playStart=seconds;seconds+=s.seconds;return {...s,playStart,playEnd:seconds};});
    const reviewVersions=body.composition===true?null:Object.fromEntries(shots.map(q=>[q.id,shotSignature(q)]));
    return {seconds,fps,shots:timeline,reviewVersions,actionWarnings:shots.flatMap(q=>q.actionWarnings??[])};
  }
  function approveShots(id,body){
    const fps=body?.fps??outputRate(id),status=approvalStatus(id,fps),rows=status.shots.filter(s=>(!body?.sceneId||body.sceneId===s.sceneId)&&(!body?.shotId||body.shotId===s.id));
    if(!rows.length)throw err(404,'Choose a saved scene or shot.');
    const hasScope=body?.shotId||body?.sceneId;
    if(hasScope&&rows.some(s=>!s.ready))throw err(409,rows.find(s=>!s.ready).reason);
    const approved=rows.filter(s=>s.ready);
    if(!approved.length)throw err(409,'No shots are ready for approval.');
    if(body?.expectedVersions!==undefined){
      const versions=body.expectedVersions;
      if(!versions||typeof versions!=='object'||Array.isArray(versions)||Object.keys(versions).length>576||
        Object.values(versions).some(v=>typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v)))throw err(400,'Invalid shot review versions.');
      if(approved.length!==Object.keys(versions).length||approved.some(s=>!Object.hasOwn(versions,s.id)||versions[s.id]!==s.fingerprint))
        throw err(409,'Shot versions changed since you reviewed them. Open a new preview before approving.');
    }
    tx(()=>{
      for(const s of approved)run(`INSERT INTO sequence_shot_approvals VALUES (?,?,?,?) ON CONFLICT(project_id,shot_id) DO UPDATE SET
        fingerprint=excluded.fingerprint,approved=excluded.approved`,id,s.id,s.fingerprint,Date.now());
    });
    invalidate(id);publish();return approvalStatus(id,fps);
  }
  const compositionRow=id=>get('SELECT version,basis,edits FROM sequence_composition_edits WHERE project_id=?',id);
  const basisOf=shots=>hash(shots.map(shotSignature));
  function composition(id,{fps=outputRate(id)}={}){
    const row=compositionRow(id),shots=compile(id,{},load(id,{fps}),fps);
    return {version:row?.version??0,stale:!!row?.edits&&row.basis!==basisOf(shots),edits:row?.edits?JSON.parse(row.edits):null,
      shots:shots.map(q=>({id:q.id,title:q.title,seconds:q.seconds,layers:q.layers.map(l=>({id:l.id,kind:l.kind,start:l.start,end:l.end})),
        audio:q.audio.map(t=>({id:t.id,kind:t.kind,start:t.start,end:t.start+t.duration}))}))};
  }
  function saveComposition(id,body){
    if(!get('SELECT id FROM projects WHERE id=?',id)||!has(id))throw err(404,'Sequence project not found.');
    const row=compositionRow(id),fps=body?.fps??outputRate(id);
    if(!Number.isSafeInteger(body?.version)||body.version!==(row?.version??0))throw err(409,'Another editor changed the composition. Reload it before saving.');
    const shots=body.edits===null?null:compile(id,{},load(id,{fps}),fps),edits=shots?normalizeComposition(shots,body.edits):null;
    run(`INSERT INTO sequence_composition_edits VALUES (?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET
      version=excluded.version,basis=excluded.basis,edits=excluded.edits`,id,body.version+1,edits?basisOf(shots):null,edits?JSON.stringify(edits):null);
    invalidate(id);publish();return {version:body.version+1,edits};
  }
  function composed(id,loaded,fps=loaded.fps??30){
    const shots=compile(id,{},loaded,fps),row=compositionRow(id);
    if(!row?.edits)return shots;
    if(row.basis!==basisOf(shots))throw err(409,'The source shots changed. Review and save the timeline again, or reset to automatic composition.');
    return applyComposition(shots,JSON.parse(row.edits));
  }
  function compositionSignature(id,status){
    const raw=hash(status.map(s=>s.fingerprint)),row=compositionRow(id);
    if(!row?.edits)return raw;
    return row.basis===raw?hash([raw,row.edits]):null;
  }
  function approveComposition(id,fps=outputRate(id)){
    const a=approvalStatus(id,fps);
    if(!a.visuals)throw err(409,'Approve all sequence shots before approving the composition.');
    const version=compositionSignature(id,a.shots);
    if(!version)throw err(409,'The source shots changed. Review and save the timeline again before approving.');
    run(`INSERT INTO sequence_compose_approvals VALUES (?,?,?) ON CONFLICT(project_id) DO UPDATE SET
      fingerprint=excluded.fingerprint,approved=excluded.approved`,id,version,Date.now());
    invalidate(id);publish();return approvalStatus(id,fps);
  }
  function revokeComposition(id){run('DELETE FROM sequence_compose_approvals WHERE project_id=?',id);invalidate(id);publish();}
  function exportVersion(id,scene=null,known=null,fps=outputRate(id)){
    const status=known??approvalStatus(id,fps);
    const planId=scene?get('SELECT plan_id FROM creative_scene_keys WHERE project_id=? AND scene_id=? AND present=1',id,scene)?.plan_id:null;
    const shots=scene?status.shots.filter(s=>s.sceneId===planId):status.shots;
    return shots.length&&shots.every(s=>s.approved)&& (scene||status.compose)?(scene?hash(shots.map(x=>x.fingerprint)):compositionSignature(id,shots)):null;
  }
  function exportSnapshot(id,opts){
    const fps=opts?.fps??outputRate(id),loaded=load(id,{fps}),status=approvalStatus(id,fps);
    let sceneId;
    if(opts.sceneId){
      sceneId=get('SELECT plan_id FROM creative_scene_keys WHERE project_id=? AND scene_id=? AND present=1',id,opts.sceneId)?.plan_id;
      if(!sceneId||status.shots.filter(s=>s.sceneId===sceneId).some(s=>!s.approved))throw err(409,'Approve this scene’s shots before rendering.');
    }else if(!status.compose)throw err(409,'Approve the automatic composition before exporting the complete project.');
    const asset=id=>{
      const a=get('SELECT id,mime FROM assets WHERE id=?',id);
      if(!a)throw err(409,'A sequence asset is missing. Review the affected shot.');
      return a;
    };
    const scenes=(sceneId?compile(id,{sceneId},loaded,fps):composed(id,loaded,fps)).map(q=>({
      id:q.id,seconds:q.seconds,layers:[],asset:null,fixedLength:true,motion:{seconds:q.seconds},sound:null,
      sequence:{...q,layers:q.layers.map(l=>mapSequenceLayerFrames(l,f=>({...f,asset:asset(f.src)}))),
        audio:q.audio.map(t=>({...t,asset:asset(t.src)}))}
    }));
    return {format:loaded.project.format,options:opts,scenes,sequenceVersion:exportVersion(id,opts.sceneId,status,fps)};
  }
  function cancel(id){const job=active.get(id);if(!job)return false;job.controller.abort();return true;}
  async function close(){const tasks=[...active.values()];for(const x of tasks)x.controller.abort();await Promise.allSettled(tasks.map(x=>x.promise));}
  return {load,isFullFrame,inspect,setOutputRate,generate,retryJob,productionAssets,inspectGeneration:(id,body)=>generate(id,body,true),candidateHistory,saveVisualReview,frameDestination,prepare,approveFrames,prepareAudio,restoreAudio,setVoice,compile,has,approvalStatus,approveShots,preview,adjustMotion,attachLayer,analyzeLandmarks,disableMouth,approveComposition,revokeComposition,composition,saveComposition,exportSnapshot,exportVersion,cancel,close,isSequencePlan};
}
