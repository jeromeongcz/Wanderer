import {invalidArtworkStates} from '../../shared/artwork-planning.ts';
import {canConfirmStill,stillDecisionBasis,missingMotionDirection} from '../../shared/motion-coverage.ts';
import {confirmSavedScenePlans,narrativeSchema,scenePlanningSchema,narrativePrompt,scenePlanningPrompt,compileNarrative,compileScene,stagedStatus,retainStaging,approveNarrative,scriptFingerprint,recoverNarrativeOutline,missingNarrativeContext,missingNarrativeSchema,missingNarrativePrompt,compileMissingNarrative,reviewExistingScene,assertSceneSpeech} from './staged.mjs';
import {proposeLegacyRecovery} from './recovery-proposals.mjs';
import {validateBeforeNormalization} from './validation-rules.mjs';
import {repairCandidates,scopedRepair,reviewRepairResults} from './scoped-repair.mjs';
import { proposeSafeBackgrounds } from '../../shared/scene-plan-repair.ts';
import {proposeLocalRepairs,proposeMotionLinkRepairs} from '../../shared/local-plan-repair.ts';
import {effectiveGenerationQuality} from '../../shared/image-generation-v2.ts';
import {synchronizeSpeech} from './speech-sync.mjs';
import {planSpeechRebalance,planLengthen,manualRetime,planShotRebalance,planShotRebalanceAll,manualShotRetime,shotSpeechSeconds} from './speech-rebalance.mjs';
import {renewPlanningReceipts,onlyTimingChanged} from './staged.mjs';
import {migrateVisualConfig} from '../../shared/image-generation-v2.ts';
import {planAssets} from '../sequence/assets.mjs';
import {generateLongSequencePlan} from './continuation.mjs';
import { wantsSequences } from '../../shared/sequences.ts';
import { inspectProduction } from '../../shared/creative-review.ts';
import { createHash, randomUUID } from 'node:crypto';
import { guardVisual, targetedRefinement, validateProduction } from './production.mjs';
import { CreativeError, throwValidation, providers, createProviders } from './providers.mjs';
import { buildPrompt, buildSourcePrompt, decodePlan, validateSuggestedSources, sourcesSchema, configDefault, factualKinds, planSchema, sequencePlanSchema, processes, sceneSchema, settingsInput, validatePlan, validateScene } from './schema.mjs';

const projectContext=(p,continuity)=>[p.premise,p.kind,p.format,p.title,p.title_custom,continuity];
const error=(status,message,code)=>new CreativeError(status,message,code);
const parse=(v, fallback=null)=>v?JSON.parse(v):fallback;
const stringify=JSON.stringify;
const hash=obj=>createHash('sha256').update(stringify(obj)).digest('hex');
const processNames=new Map(processes);
const emptyRoutes={default:null,overrides:{}};
const now=Date.now;
const isObject=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exactRoute=(catalog,value)=>{
  if(!isObject(value)||!providers.includes(value.provider)||typeof value.model!=='string'||typeof value.reasoning!=='string')
    throw error(400,'Select a provider, model and supported reasoning.');
  const offered=catalog.find(m=>m.id===value.model);
  if(!offered?.reasoning.includes(value.reasoning))throw error(400,'Selected model or reasoning is not available in the provider catalog.');
  return {provider:value.provider,model:value.model,reasoning:value.reasoning};
};
export function routeFor(routes,process){return routes.overrides[process]??routes.default;}

export function createCreative({store,publish,adapters=createProviders(),seriesContext=()=>null,backupRepair}){
  const {get,all,run,tx}=store;
  store.exec(`
    CREATE TABLE IF NOT EXISTS creative_plans (
      project_id TEXT PRIMARY KEY REFERENCES projects(id),
      config TEXT NOT NULL, draft TEXT, approved INTEGER, version INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS creative_links (
      project_id TEXT NOT NULL REFERENCES projects(id),
      position INTEGER NOT NULL, scene_id TEXT NOT NULL UNIQUE REFERENCES scenes(id),
      PRIMARY KEY(project_id,position)
    );
    CREATE TABLE IF NOT EXISTS creative_scene_keys (
      project_id TEXT NOT NULL REFERENCES projects(id), plan_id TEXT NOT NULL,
      scene_id TEXT NOT NULL UNIQUE REFERENCES scenes(id), present INTEGER NOT NULL,
      PRIMARY KEY(project_id,plan_id)
    );
    CREATE TABLE IF NOT EXISTS creative_history (
      project_id TEXT NOT NULL REFERENCES projects(id), version INTEGER NOT NULL,
      draft TEXT NOT NULL, approved INTEGER, created INTEGER NOT NULL, PRIMARY KEY(project_id,version)
    );
    CREATE TABLE IF NOT EXISTS creative_routes (id INTEGER PRIMARY KEY CHECK(id=1), prefs TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS creative_limits (provider TEXT PRIMARY KEY, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS creative_cache (
      key TEXT PRIMARY KEY, result TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS creative_stage_cache (
      key TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), stage TEXT NOT NULL,
      result TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS creative_jobs (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), process TEXT NOT NULL,
      scene_position INTEGER, state TEXT NOT NULL, stage TEXT NOT NULL, route TEXT NOT NULL,
      result_meta TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL, detail TEXT
    );
    CREATE TABLE IF NOT EXISTS creative_job_inputs (
      job_id TEXT PRIMARY KEY REFERENCES creative_jobs(id), spec TEXT NOT NULL, fingerprint TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_creative_job ON creative_jobs(state) WHERE state='running';
    CREATE TABLE IF NOT EXISTS creative_repair_attempts (
      project_id TEXT NOT NULL REFERENCES projects(id), version INTEGER NOT NULL,
      job_id TEXT NOT NULL UNIQUE REFERENCES creative_jobs(id), proposal TEXT,
      PRIMARY KEY(project_id,version)
    );
    CREATE TABLE IF NOT EXISTS creative_response_receipts (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES creative_jobs(id),
      project_id TEXT NOT NULL REFERENCES projects(id), ordinal INTEGER NOT NULL,
      spec TEXT, fingerprint TEXT, prompt_hash TEXT NOT NULL, schema_hash TEXT NOT NULL,
      result TEXT NOT NULL, result_meta TEXT, created INTEGER NOT NULL,
      UNIQUE(job_id,ordinal)
    );
    CREATE INDEX IF NOT EXISTS creative_response_project ON creative_response_receipts(project_id,created);
    CREATE TABLE IF NOT EXISTS creative_rejected (job TEXT PRIMARY KEY, result TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS timing_notices (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL,
      created INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS creative_notices (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES creative_jobs(id),
      title TEXT NOT NULL, detail TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0
    );
  `);
  // Preserve existing legacy rejected payloads; no global eviction of paid responses.
  const catalogs=new Map();
  const probes=new Map();
  const active=new Map();
  const recoveryChecks=new Map();
  const recoveryPreviews=new Map();
  const previewReceipt=(inputToken,draft,mode)=>{
    const token=hash([inputToken,mode,draft]);
    recoveryPreviews.set(token,{inputToken,mode,draft:structuredClone(draft)});
    while(recoveryPreviews.size>40)recoveryPreviews.delete(recoveryPreviews.keys().next().value);
    return token;
  };
  const reviewedDraft=(input,token,mode)=>{
    const preview=recoveryPreviews.get(token);
    if(!preview||preview.mode!==mode||preview.inputToken!==input.token)throw error(409,'The saved response or draft changed, or its preview expired. Preview it again before applying.');
    return structuredClone(preview.draft);
  };
  const notice=(job,title,detail)=>run('INSERT INTO creative_notices VALUES (?,?,?,?,?,0)',randomUUID(),job,title,detail,now());
  const projectBy=id=>{
    const p=get('SELECT * FROM projects WHERE id=?',id);
    if(!p)throw error(404,'Project not found.');
    return p;
  };
  const routes=()=>parse(get('SELECT prefs FROM creative_routes WHERE id=1')?.prefs,emptyRoutes);
  const links=id=>Object.fromEntries(all('SELECT position,scene_id FROM creative_links WHERE project_id=?',id).map(x=>[x.position,x.scene_id]));
  const validation=(id,extra={})=>({production:true,namespace:id,...extra});
  const read=id=>{
    const row=get('SELECT * FROM creative_plans WHERE project_id=?',id);
    const draft=parse(row?.draft);
    const config=row?parse(row.config):null;
    // Retired preference: ignore historical values without rewriting saved drafts or receipts.
    if(config)delete config.minActionsPerShot;
    const baseline=row?get('SELECT draft FROM creative_history WHERE project_id=? AND approved IS NOT NULL AND version<? ORDER BY version DESC LIMIT 1',id,row.version):null;
    const existingSceneAssets=Object.fromEntries(all('SELECT k.plan_id FROM creative_scene_keys k JOIN scenes s ON s.id=k.scene_id WHERE k.project_id=? AND s.asset_id IS NOT NULL',id).map(x=>[x.plan_id,true]));
    const lastTiming=row?get('SELECT title,detail,created FROM timing_notices WHERE project_id=? ORDER BY created DESC,rowid DESC LIMIT 1',id)??null:null;
    return row?{lastTiming,staging:stagedStatus(draft,projectBy(id),config),config,draft:draft&&!draft.schemaVersion?validateProduction(draft,draft,validation(id,{sceneLinks:links(id)})):draft,approved:row.approved,version:row.version,approvedVersion:row.approved?row.version:null,previousApproved:parse(baseline?.draft),existingSceneAssets,
      history:all('SELECT version,created,approved IS NOT NULL AS approved FROM creative_history WHERE project_id=? ORDER BY version DESC LIMIT 30',id).map(x=>({...x,approved:!!x.approved}))}:
      {config:configDefault,draft:null,approved:null,version:0};
  };
  function persist(id,c){
    run(`INSERT INTO creative_plans VALUES (?,?,?,?,?)
      ON CONFLICT(project_id) DO UPDATE SET config=excluded.config,draft=excluded.draft,approved=excluded.approved,version=excluded.version`,
      id,stringify(c.config),c.draft?stringify(c.draft):null,c.approved,c.version);
    if(c.draft){
      run('INSERT OR IGNORE INTO creative_history VALUES (?,?,?,?,?)',id,c.version,stringify(c.draft),c.approved,now());
      run('DELETE FROM creative_history WHERE project_id=? AND version NOT IN (SELECT version FROM creative_history WHERE project_id=? ORDER BY version DESC LIMIT 30) AND version IS NOT (SELECT MAX(version) FROM creative_history WHERE project_id=? AND approved IS NOT NULL)',id,id,id);
    }
    // A project whose title the user never typed is named by its creative plan.
    const planTitle=typeof c.draft?.title==='string'?c.draft.title.trim().slice(0,100):'';
    if(planTitle)run('UPDATE projects SET title=?,updated=? WHERE id=? AND title_custom=0',planTitle,now(),id);
    run('UPDATE projects SET updated=? WHERE id=?',now(),id);
  }
  const conflict=()=>error(409,'This plan changed in another action. Reload before saving.');
  function requireVersion(body,c){
    if(body.version!==c.version)throw conflict();
  }
  function stats(){
    const recoveryStatus=j=>{
      if(!j.rejected||!['plan','scene-shots'].includes(j.process)||!['failed','interrupted','cancelled'].includes(j.state)||j.current_approval!==null||parse(j.spec)?.version!==j.current_version)return null;
      if(get("SELECT id FROM creative_jobs WHERE state='running'"))return {eligible:false,reason:'Wait for the active creative job to finish.'};
      const key=[j.id,j.current_version,j.project_updated].join(':');
      if(recoveryChecks.has(key))return recoveryChecks.get(key);
      let result;
      try{
        const input=prepareRejected(j.id);compileRecovery(input);
        result={eligible:true};
      }catch(e){result={eligible:false,reason:e instanceof Error?e.message:'This stored response cannot be recovered.'};}
      recoveryChecks.set(key,result);
      while(recoveryChecks.size>200)recoveryChecks.delete(recoveryChecks.keys().next().value);
      return result;
    };
    return {
      aiRoutes:routes(),aiLimits:all('SELECT provider FROM creative_limits').map(x=>x.provider),
      creative: Object.fromEntries(all('SELECT project_id FROM creative_plans').map(x=>[x.project_id,read(x.project_id)])),
      jobs:all('SELECT j.*, i.job_id IS NOT NULL AS retryable, i.spec, r.job IS NOT NULL AS rejected, p.version AS current_version, p.approved AS current_approval, project.updated AS project_updated FROM creative_jobs j LEFT JOIN creative_job_inputs i ON i.job_id=j.id LEFT JOIN creative_rejected r ON r.job=j.id LEFT JOIN creative_plans p ON p.project_id=j.project_id LEFT JOIN projects project ON project.id=j.project_id ORDER BY j.created DESC LIMIT 150').map(j=>({
        id:j.id,scene_id:null,project_id:j.project_id,name:processNames.get(j.process)||'Creative Studio',
        process:j.process,state:j.state,stage:j.stage,done:active.get(j.id)?.done??null,total:active.get(j.id)?.total??null,created:j.created,updated:j.updated,detail:j.detail,
        route:parse(j.route),creativeRetry:!!j.retryable&&['failed','interrupted','cancelled','limit'].includes(j.state),
        creativeRecover:recoveryStatus(j)?.eligible??false,
        creativeRecoveryIssue:recoveryStatus(j)?.reason,
        creativeRecoveryReview:['plan','scene-shots'].includes(j.process)&&['failed','interrupted','cancelled'].includes(j.state)&&!!j.rejected,
        resultMeta:parse(j.result_meta),
      })),
      notices:all(`SELECT id,job_id,title,detail,created,seen FROM creative_notices
        UNION ALL SELECT id,'' AS job_id,title,detail,created,seen FROM timing_notices ORDER BY created DESC LIMIT 100`),
      unread:get('SELECT (SELECT count(*) FROM creative_notices WHERE seen=0)+(SELECT count(*) FROM timing_notices WHERE seen=0) AS count').count,
    };
  }
  async function catalog(provider,renew=false,connect=false){
    if(!providers.includes(provider))throw error(400,'Unknown provider.');
    const cached=catalogs.get(provider);
    if(!renew&&!connect&&cached&&cached.until>now())return cached.models;
    if(probes.has(provider)&&!connect)return probes.get(provider);
    const task=(async()=>{
      if(connect)await adapters[provider].connect?.();
      const models=await adapters[provider].catalog();
      if(!Array.isArray(models)||!models.length)throw error(503,'No compatible models were reported by this provider.');
      catalogs.set(provider,{models,until:now()+5*60_000});
      return models;
    })();
    if(!connect)probes.set(provider,task);
    try{return await task;}
    finally{if(!connect&&probes.get(provider)===task)probes.delete(provider);}
  }
  async function verifyOpenRouterKey(key){
    const adapter=adapters['OpenRouter Free'];
    if(typeof adapter?.connect!=='function')throw error(503,'OpenRouter key verification is not available.');
    await adapter.connect(key);
  }
  async function signIn(provider){
    if(!providers.includes(provider))throw error(400,'Unknown provider.');
    if(!adapters[provider].signIn)throw error(400,provider+' has no sign-in. Configure it on the server.');
    await adapters[provider].signIn();
  }
  async function saveRoutes(body){
    if(!isObject(body.overrides)||Object.keys(body.overrides).length>processes.length)throw error(400,'Invalid routing overrides.');
    const validate=async value=>{
      if(!isObject(value)||!providers.includes(value.provider))throw error(400,'Select a provider.');
      return exactRoute(await catalog(value.provider),value);
    };
    const next={default:body.default===null?null:await validate(body.default),overrides:{}};
    for(const [process,route] of Object.entries(body.overrides)){
      if(!processNames.has(process))throw error(400,'Unknown AI process.');
      next.overrides[process]=await validate(route);
    }
    run(`INSERT INTO creative_routes VALUES (1,?) ON CONFLICT(id) DO UPDATE SET prefs=excluded.prefs`,stringify(next));
    publish();return next;
  }
  function saveConfig(id,body){
    projectBy(id);
    const c=read(id);requireVersion(body,c);
    if(c.approved)throw error(409,'Unlock the approved plan before changing its brief.');
    const config=settingsInput(body.config);
    // Keep prior draft visible even if a duration or source edit requires revalidation.
    persist(id,{...c,config,version:c.version+1});
    publish();return read(id);
  }
  function initialize(id,config){
    projectBy(id);
    const normalized=settingsInput(config);
    persist(id,{config:normalized,draft:null,approved:null,version:0});
    return read(id);
  }
  function seedSceneKeys(id,c){
    for(const row of all('SELECT position,scene_id FROM creative_links WHERE project_id=?',id)){
      const key=c.draft?.scenes[row.position]?.production?.id;
      if(key)run('INSERT OR IGNORE INTO creative_scene_keys VALUES (?,?,?,1)',id,key,row.scene_id);
    }
  }
  function saveDraft(id,body,afterPersist){
    const p=projectBy(id), c=read(id);requireVersion(body,c);
    if(c.approved)throw error(409,'Unlock the approved plan before editing.');
    const opts=validation(id,{workInProgress:body.draft?.schemaVersion===2});
    const validated=validatePlan(body.draft,c.config,p.kind,false,opts);
    const narrativeEdited=!!c.draft?.stagedPlanning&&scriptFingerprint(c.draft,p,c.config)!==scriptFingerprint(validated,p,c.config);
    if(narrativeEdited&&c.staging?.scriptApproved)throw error(409,'Unlock the approved script before changing its narrative. Existing scene plans and media will be kept.');
    const draft=retainStaging(c.draft,guardVisual(c.draft,validatePlan(narrativeEdited?validated:synchronizeSpeech(c.draft,validated,error),c.config,p.kind,false,opts)));
    if(draft.stagedPlanning){
      // Existing incomplete states may be repaired individually; do not introduce new placeholders.
      const previous=new Set(invalidArtworkStates(c.draft).map(x=>JSON.stringify(x)));
      const introduced=invalidArtworkStates(draft).find(x=>!previous.has(JSON.stringify(x)));
      if(introduced)throw error(400,introduced.message,'validation');
    }
    tx(()=>{persist(id,{...c,draft,version:c.version+1});afterPersist?.(c.version+1);});publish();return read(id);
  }
  /**
   * Preview, then apply, a rebalance of scene lengths so speech fits its scene. The total length is unchanged.
   * Applying is refused while the script is approved: scene lengths are part of the approved script.
   */
  /**
   * A timing change is held to the full approval rules, not the lenient draft rules: it may not add any problem the saved
   * plan does not already have.
   */
  function timingCheck(id,p,c,nextConfig=c.config){
    const problems=(draft,config)=>{
      try{validatePlan(structuredClone(draft),config,p.kind,false,validation(id));return [];}
      catch(e){if(!(e instanceof CreativeError))throw e;return e.issues??[e.message];}
    };
    let known;
    return draft=>{
      known??=new Set(problems(c.draft,c.config));
      const added=problems(draft,nextConfig).filter(issue=>!known.has(issue));
      if(added.length)throw error(409,'This timing change would break the plan, so nothing was changed. '+added[0]);
    };
  }
  // Timing changes are calculations, not jobs, so each one leaves its own notice saying what changed.
  function timingNotice(project,title,detail){
    run('INSERT INTO timing_notices VALUES (?,?,?,?,?,0)',randomUUID(),project.id,title,
      `${project.title}: ${detail} Calculated on this computer; no AI was used.`,now());
    run('DELETE FROM timing_notices WHERE id NOT IN (SELECT id FROM timing_notices ORDER BY created DESC,rowid DESC LIMIT 100)');
  }
  function speechRebalance(id,body){
    const p=projectBy(id),c=read(id);requireVersion(body,c);
    if(c.approved||!c.draft)throw error(409,'Unlock the approved plan before rebalancing scene lengths.');
    if(!c.draft.scenes?.length)throw error(400,'Add scenes before rebalancing.');
    const validate=timingCheck(id,p,c);
    // Scopes: scene (default), shot inside one scene, all (scenes then shots). Manual lengths replace the automatic plan.
    const scope=body.scope??'scene';
    let result,config=c.config;
    const longer=planLengthen(c.draft);
    if(scope==='lengthen'){
      if(longer.duration>600)throw error(409,'The speech would need more than 600 seconds. Shorten the script instead.');
      result=longer;config={...c.config,duration:Math.max(c.config.duration,longer.duration)};
      if(result.changes.length)timingCheck(id,p,c,config)(result.draft);
    }
    else if(body.shotTargets!==undefined)result=manualShotRetime(c.draft,body.sceneIndex,body.shotTargets,validate);
    else if(body.targets!==undefined)result=manualRetime(c.draft,body.targets,validate,c.config.duration);
    else if(scope==='shot'){if(!Number.isSafeInteger(body.sceneIndex))throw error(400,'Choose a scene for shot rebalancing.');result=planShotRebalance(c.draft,body.sceneIndex,validate);}
    else if(scope==='all'){const scenes=planSpeechRebalance(c.draft,validate),shots=planShotRebalanceAll(scenes.draft,validate);result={draft:shots.draft,changes:[...scenes.changes,...shots.changes],unresolved:[...scenes.unresolved,...shots.unresolved],transfers:[...scenes.transfers,...shots.transfers]};}
    else if(scope==='scene')result=planSpeechRebalance(c.draft,validate);
    else throw error(400,'Choose scene, shot, all or longer timing.');
    const sceneLengthsChanged=result.draft.scenes.some((s,i)=>s.seconds!==c.draft.scenes[i]?.seconds);
    // Receipts for the retimed scenes are renewed deterministically; scenes that cannot be renewed need replanning.
    const renewal=renewPlanningReceipts(c.draft,result.draft,p,config,{sourceRevision:c.version,validation:'retimed and validated'});
    const next=renewal.stagedPlanning?{...result.draft,stagedPlanning:renewal.stagedPlanning}:result.draft;
    const proposal=hash([id,c.version,c.draft,next,config]);
    const scriptApproved=!!c.staging?.scriptApproved&&sceneLengthsChanged;
    if(body.confirm!==true){
      const sceneName=(i)=>c.draft.scenes[i]?.title??'Scene';
      return {version:c.version,proposal,changes:result.changes,duration:c.config.duration,lengthenTo:longer.duration,lengthen:scope==='lengthen',
        unresolved:result.unresolved.map(x=>x.index!==undefined?{scene:sceneName(x.index),missing:x.missing}:{scene:sceneName(x.sceneIndex)+' · '+x.shot,missing:x.missing}),
        transfers:result.transfers.map(t=>t.sceneIndex!==undefined?{from:t.from,to:t.to,seconds:t.seconds,scene:sceneName(t.sceneIndex)}:{from:sceneName(t.from),to:sceneName(t.to),seconds:t.seconds}),
        renewedReceipts:renewal.renewals.map(r=>({scene:r.title,from:r.previousSeconds,to:r.revisedSeconds,reason:r.reason})),
        replanScenes:renewal.replanScenes,modelRequestsIfAuthorized:renewal.replanScenes.length,
        requiresScriptReapproval:scriptApproved,changed:result.changes.length>0};
    }
    if(body.proposal!==proposal)throw conflict();
    if(!result.changes.length)throw error(409,'Nothing to rebalance: the selected timing already fits its speech.');
    if(scriptApproved)throw error(409,'Unlock the approved script before rebalancing. Scene lengths are part of the approved script; approve it again afterwards.');
    tx(()=>{
      const latest=read(id);requireVersion(body,latest);
      if(latest.approved||hash([latest.config,latest.draft])!==hash([c.config,c.draft]))throw conflict();
      persist(id,{...c,config,draft:next,version:c.version+1});
      const over=next.scenes.flatMap(s=>s.production?.shots??[]).filter(q=>shotSpeechSeconds(q)>q.seconds).length;
      const count=result.changes.length,what=count+(count===1?' length changed':' lengths changed');
      timingNotice(p,scope==='lengthen'?'Video lengthened':'Timing updated',
        (scope==='lengthen'?`the video is now ${config.duration}s (was ${c.config.duration}s); ${what}.`:`${what}; the video stays ${config.duration}s.`)+
        (over?` ${over} ${over===1?'shot still has':'shots still have'} more speech than time.`:' Every shot has room for its speech.')+
        (sceneLengthsChanged&&c.staging?' Approve the script again.':''));
    });
    publish();
    return read(id);
  }
  /**
   * Restore scene plans that went stale only because their timing changed. Needs an approved script (so the new lengths were
   * accepted), a saved version where every plan was current, and no other change since. No model is called.
   */
  function restoreReceipts(id,body){
    const p=projectBy(id),c=read(id);requireVersion(body,c);
    const stale=c.staging?.scenes.filter(s=>!s.planned)??[];
    if(c.approved||!c.draft||!stale.length)return {available:false,reason:'Every scene plan is current.'};
    if(!c.staging.scriptApproved)return {available:false,reason:'Approve the script first, so the new scene lengths are accepted.'};
    const earlier=all('SELECT version,draft FROM creative_history WHERE project_id=? ORDER BY version DESC LIMIT 30',id)
      .map(r=>({version:r.version,draft:parse(r.draft)})).find(r=>r.draft&&onlyTimingChanged(r.draft,c.draft,p,c.config));
    if(!earlier)return {available:false,reason:'Something other than timing changed, so these scenes need planning again.'};
    const renewal=renewPlanningReceipts(earlier.draft,c.draft,p,c.config,{sourceRevision:earlier.version,validation:'only timing changed'});
    const draft={...c.draft,stagedPlanning:{...c.draft.stagedPlanning,planned:renewal.stagedPlanning.planned,renewals:renewal.stagedPlanning.renewals}};
    const restored=stagedStatus(draft,p,c.config).scenes.filter(s=>s.planned&&stale.some(x=>x.id===s.id));
    if(restored.length!==stale.length)return {available:false,reason:'Not every scene can be restored safely; plan the remaining scenes again.'};
    if(body.confirm!==true)return {available:true,fromVersion:earlier.version,scenes:restored.map(s=>s.title)};
    timingCheck(id,p,c)(draft);
    tx(()=>{const latest=read(id);requireVersion(body,latest);persist(id,{...c,draft,version:c.version+1});
      timingNotice(p,'Scene plans restored',`${restored.length} scene ${restored.length===1?'plan is':'plans are'} current again, from saved version ${earlier.version}.`);});
    publish();
    return {available:true,restored:restored.length};
  }
  function timingRepair(id,body){
    const p=projectBy(id),c=read(id);requireVersion(body,c);
    if(c.approved||!c.draft||!wantsSequences(c.config.details?.fields))throw error(409,'Choose an unapproved sequence draft to review local repairs.');
    const library=all('SELECT l.*, a.mime,a.bytes FROM library_entries l JOIN assets a ON a.id=l.asset_id WHERE l.approved IS NOT NULL');
    const scope=body.scope??'blockers';
    if(!['blockers','motion'].includes(scope))throw error(400,'Invalid local repair scope.');
    const motion=scope==='motion';
    const propose=motion?proposeMotionLinkRepairs:proposeLocalRepairs;
    const allIssues=draft=>inspectProduction({draft,previous:c.previousApproved,config:c.config,kind:p.kind,concept:p.premise,library,existingSceneAssets:c.existingSceneAssets}).issues;
    const review=draft=>allIssues(draft).filter(i=>motion?((i.severity==='Warning'||i.severity==='Unverified')&&i.text.startsWith('Animation readiness:')):i.severity==='Blocking');
    const before=review(c.draft);
    const {changes}=propose(c.draft);
    const matches=(issue,change)=>issue.id===change.id;
    const available=changes.filter(change=>before.some(issue=>issue.repairId===change.id));
    // Bind the receipt to both the exact offered edits and their review context.
    const context=project=>[project.kind,project.premise,project.format];
    const proposal=hash([id,c.version,scope,c.config,c.draft,context(p),before,available]);
    if(body.proposal===undefined)return {version:c.version,scope,proposal,changes:available,total:before.length,repairable:before.filter(issue=>available.some(change=>matches(issue,change))).length,unresolved:before.filter(issue=>!available.some(change=>matches(issue,change))).map(({id,text,repairability,sceneId,shotId})=>({id,text,repairability,sceneId,shotId}))};
    if(body.proposal!==proposal)throw conflict();
    if(body.confirm!==true||!Array.isArray(body.selected)||!body.selected.length||body.selected.some(id=>typeof id!=='string'||!available.some(x=>x.id===id))||new Set(body.selected).size!==body.selected.length)
      throw error(400,'Review and confirm the selected local repairs.');
    const result=propose(c.draft,new Set(body.selected));
    const reviewed=available.filter(change=>body.selected.includes(change.id));
    if(result.changes.length!==body.selected.length||hash(result.changes)!==hash(reviewed))throw conflict();
    // Revalidate a copy without saving any incidental normalization. Existing
    // structural failures may remain in a historical draft, but never accept a
    // newly revealed or changed structural failure as a successful repair.
    const structuralIssues=draft=>{
      try{validatePlan(structuredClone(draft),c.config,p.kind,false,validation(id,{workInProgress:draft.schemaVersion===2}));return [];}
      catch(e){if(!(e instanceof CreativeError)||e.status!==400)throw e;return e.issues??[e.message];}
    };
    const priorStructural=structuralIssues(c.draft),nextStructural=structuralIssues(result.draft);
    if(nextStructural.length){
      if(priorStructural.length>=50||nextStructural.length>=50)throw error(409,'Too many structural errors to verify a safe partial repair.');
      const counts=new Map();
      for(const issue of priorStructural)counts.set(issue,(counts.get(issue)??0)+1);
      for(const issue of nextStructural){
        const n=counts.get(issue)??0;
        if(!n)throw error(409,'The repair would introduce or reveal a different structural error. Nothing was saved. '+issue);
        counts.set(issue,n-1);
      }
      if(!motion&&result.changes.some(c=>c.edits.some(e=>'field' in e))&&nextStructural.length>=priorStructural.length)
        throw error(409,'Cannot verify the selected technical correction until the other structural errors are resolved.');
    }
    const after=review(result.draft);
    if(motion){const oldBlockers=allIssues(c.draft).filter(i=>i.severity==='Blocking');const nextBlockers=allIssues(result.draft).filter(i=>i.severity==='Blocking');if(hash(oldBlockers)!==hash(nextBlockers))throw error(409,'Motion repair would change creative blockers. Nothing was saved.');}
    const key=i=>i.id??stringify([i.area,i.sceneId,i.shotId,i.sequenceId,i.text]);
    const remaining=new Map();
    for(const i of before)remaining.set(key(i),(remaining.get(key(i))??0)+1);
    for(const i of after){
      const n=remaining.get(key(i))??0;
      if(!n)throw error(409,'The repair would introduce a new finding. Nothing was saved.');
      remaining.set(key(i),n-1);
    }
    if(after.some(i=>result.changes.some(change=>matches(i,change))))throw error(409,'A selected local finding remains. Nothing was saved.');
    // Same synchronous versioned persistence as ordinary draft saving. No media writes
    // or provider calls; downstream fingerprints are checked on reapproval.
    tx(()=>{
      const latest=read(id);requireVersion(body,latest);
      if(latest.approved||hash([latest.config,latest.draft,context(projectBy(id))])!==hash([c.config,c.draft,context(p)]))throw conflict();
      persist(id,{...c,draft:result.draft,version:c.version+1});
    });
    publish();
    return {...read(id),timingRepair:{before:before.length,resolved:before.length-after.length,remaining:after.length,
      changed:result.changes.reduce((n,c)=>n+c.edits.length,0),aiRequests:0,aiTokens:0}};
  }
  async function productionRepair(id,body){
    projectBy(id);
    const c=read(id);requireVersion(body,c);
    if(c.approved||!c.draft||!wantsSequences(c.config.details?.fields))throw error(409,'Choose an unapproved sequence draft to review repairs.');
    const shotId=body.shotId;
    if(shotId!==undefined&&(typeof shotId!=='string'||!c.draft.scenes.some(s=>s.production?.shots.some(q=>q.id===shotId))))
      throw error(400,'Choose a shot from the current draft.');
    const {draft,changes}=proposeSafeBackgrounds(c.draft,shotId,{fullFrame:true});
    const proposal=hash(shotId===undefined?[id,c.version,changes,draft]:[id,c.version,shotId,changes,draft]);
    if(body.proposal===undefined)return {version:c.version,proposal,changes};
    if(body.proposal!==proposal)throw conflict();
    if(!changes.length)throw error(409,'There are no safe complete-frame repairs to apply.');
    if(!backupRepair)throw error(503,'The plan could not be backed up; no repairs were applied.');
    await backupRepair();
    // saveDraft rechecks the reviewed revision after the online backup completes.
    return saveDraft(id,{version:c.version,draft});
  }
  async function scopedProductionRepair(id,body){
    const p=projectBy(id),c=read(id);requireVersion(body,c);
    if(c.approved||!c.draft||!wantsSequences(c.config.details?.fields))throw error(409,'Choose an unapproved sequence draft.');
    const current=get('SELECT job_id,proposal FROM creative_repair_attempts WHERE project_id=? AND version=?',id,c.version);
    // Re-diagnose older generic rejections from their retained response, without
    // asking the provider or applying a new candidate. Only unchanged shots
    // and unchanged project context are eligible for this read-only operation.
    const diagnoseRejections=saved=>{
      const rejected=saved?.skipped??[];
      if(!rejected.length||!saved?.draft||saved.context!==hash([p.premise,p.format,p.kind]))return rejected;
      const receipt=get('SELECT result FROM creative_response_receipts WHERE job_id=? AND project_id=? ORDER BY ordinal DESC LIMIT 1',current.job_id,id);
      if(!receipt)return rejected;
      try{
        const raw=parse(receipt.result);
        if(!Array.isArray(raw?.replacements))return rejected;
        const oldShots=saved.draft.scenes.flatMap(s=>s.production?.shots??[]);
        const newShots=c.draft.scenes.flatMap(s=>s.production?.shots??[]);
        const eligible=repairCandidates(c.draft);
        return rejected.map(row=>{
          if(row.reason!=='A proposed state has invalid timing, description or visible identities.')return row;
          const q=eligible.find(q=>q.sequences.some(s=>s.id===row.sequenceId));
          if(!q||hash(oldShots.find(s=>s.id===q.id)??null)!==hash(newShots.find(s=>s.id===q.id)??null))return row;
          try{
            const evaluated=scopedRepair(c.draft,[q.id]).apply({replacements:raw.replacements.filter(r=>r?.sequenceId===row.sequenceId)});
            const reason=evaluated.skipped.find(s=>s.sequenceId===row.sequenceId)?.reason;
            return reason?{...row,reason}:row;
          }catch{return row;}
        });
      }catch{return rejected;}
    };
    if(body.operation==='review'){
      const saved=parse(current?.proposal);
      const candidates=repairCandidates(c.draft);
      // Older versions stored rejected model output separately. Read only the
      // saved response for the exact job bound to this project's current revision.
      const skipped=diagnoseRejections(saved);
      let results=(saved?.results??[]).map(r=>!r.usable?{...r,reason:skipped.find(s=>s.sequenceId===r.sequenceId)?.reason??r.reason}:r),recovered=saved?.recovered===true;
      if(current&&!saved){
        const rejected=get('SELECT r.result,j.detail FROM creative_rejected r JOIN creative_jobs j ON j.id=r.job WHERE r.job=? AND j.project_id=?',current.job_id,id);
        if(rejected){
          try{
            results=reviewRepairResults(parse(rejected.result),candidates,()=>rejected.detail??'This earlier result did not pass validation.');
            recovered=results.length>0;
          }catch{/* A non-JSON response has no structured candidates to show. */}
        }
      }
      return {version:c.version,candidates,route:routeFor(routes(),'shot')??null,
        attempt:current?{jobId:current.job_id,proposal:saved?.changes??null,skipped,results,recovered}:null};
    }
    if(body.operation==='confirm-still'){
      if(body.confirm!==true||typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>500)throw error(400,'Confirm the intended still composition and provide its creative reason.');
      if(get("SELECT id FROM creative_jobs WHERE state IN ('queued','running')"))throw error(409,'Wait for the active job to finish.');
      if(parse(current?.proposal)?.changes?.length)throw error(409,'Review or dismiss pending proposals first.');
      const draft=structuredClone(c.draft);
      const shots=draft.scenes.flatMap(s=>s.production?.shots??[]).filter(q=>q.id===body.shotId);
      if(shots.length!==1||!missingMotionDirection(shots)||!canConfirmStill(shots[0]))throw error(409,'The affected shot is not eligible for an intentional still decision. Review its current composition.');
      shots[0].intentionalStill={reason:body.reason.trim(),basis:stillDecisionBasis(shots[0])};
      if(!backupRepair)throw error(503,'The plan could not be backed up; no changes applied.');
      await backupRepair();
      const latestAttempt=get('SELECT job_id,proposal FROM creative_repair_attempts WHERE project_id=? AND version=?',id,c.version);
      if(latestAttempt?.job_id!==current?.job_id||latestAttempt?.proposal!==current?.proposal||get("SELECT id FROM creative_jobs WHERE state IN ('queued','running')"))throw conflict();
      return saveDraft(id,{version:c.version,draft});
    }
    if(body.operation==='dismiss'){
      if(body.confirm!==true||!current?.proposal||body.jobId!==current.job_id)throw error(409,'Review the saved proposals before dismissing them.');
      if(get("SELECT id FROM creative_jobs WHERE state='running'"))throw error(409,'Wait for the active job to finish.');
      const saved=parse(current.proposal);
      const ids=new Set(saved.changes.map(s=>s.sequenceId));
      if(!ids.size)throw error(409,'There are no pending proposals to dismiss.');
      const results=(saved.results??[]).map(r=>ids.has(r.sequenceId)&&!r.approved?{...r,usable:false,dismissed:true,reason:'Dismissed by the user without applying.'}:r);
      tx(()=>run('UPDATE creative_repair_attempts SET proposal=? WHERE project_id=? AND version=? AND job_id=?',stringify({...saved,changes:[],results}),id,c.version,current.job_id));
      publish();return {dismissed:ids.size,version:c.version};
    }
    if(body.operation==='apply'){
      if(body.confirm!==true||!current?.proposal||body.jobId!==current.job_id)throw error(409,'Review the saved proposal before applying.');
      const candidate=parse(current.proposal);
      const applied=body.sequenceId===undefined?candidate.changes:candidate.changes.filter(change=>change.sequenceId===body.sequenceId);
      if(!applied.length)throw error(409,'This change is no longer in the proposal. Review the remaining changes.');
      const selected=new Set(applied.map(change=>change.sequenceId));
      const remaining=candidate.changes.filter(change=>!selected.has(change.sequenceId));
      const replacements=new Map(candidate.draft.scenes.flatMap(s=>(s.production?.shots??[]).flatMap(q=>(q.sequences??[]).filter(x=>selected.has(x.id)).map(x=>[x.id,x]))));
      const draft=structuredClone(c.draft);
      const newMovements=new Map(applied.filter(change=>change.newIntent).map(change=>[change.sequenceId,change.newIntent]));
      // Pull new intents only from the validated candidate, never the client.
      const candidateIntents=new Map(candidate.draft.scenes.flatMap(s=>(s.production?.shots??[]).flatMap(q=>(q.motionIntents??[]).map(m=>[m.id,{shotId:q.id,m}]))));
      let count=0;
      for(const scene of draft.scenes)for(const shot of scene.production?.shots??[]){
        if(shot.sequences)shot.sequences=shot.sequences.map(seq=>{
          const replacement=replacements.get(seq.id);
          if(!replacement)return seq;
          const added=newMovements.get(seq.id);
          if(added){
            const validated=candidateIntents.get(added.id);
            if(!validated||validated.shotId!==shot.id||!validated.m.sequenceIds?.includes(seq.id)||shot.motionIntents?.some(m=>m.id===added.id))throw conflict();
            shot.motionIntents=[...(shot.motionIntents??[]),validated.m];
            delete shot.intentionalStill;
          }
          count++;
          return replacement;
        });
      }
      if(count!==selected.size||replacements.size!==selected.size)throw conflict();
      if(!backupRepair)throw error(503,'The plan could not be backed up; no repairs were applied.');
      await backupRepair();
      const latestProject=projectBy(id);
      const latestAttempt=get('SELECT job_id,proposal FROM creative_repair_attempts WHERE project_id=? AND version=?',id,c.version);
      if(latestAttempt?.job_id!==current.job_id||latestAttempt?.proposal!==current.proposal||hash([latestProject.premise,latestProject.format,latestProject.kind])!==candidate.context)throw conflict();
      return saveDraft(id,{version:c.version,draft},nextVersion=>{
        // Rebind the unapproved changes atomically to the saved draft version.
        const results=(candidate.results??[]).map(r=>r.usable&&selected.has(r.sequenceId)?{...r,approved:true}:r);
        if(remaining.length||results.length)run('UPDATE creative_repair_attempts SET version=?,proposal=? WHERE project_id=? AND version=? AND job_id=?',
          nextVersion,stringify({...candidate,changes:remaining,results}),id,c.version,current.job_id);
      });
    }
    if(body.operation!=='start'||body.confirm!==true)throw error(400,'Confirm the selected repair scope before using the AI provider.');
    if(!Array.isArray(body.shotIds))throw error(400,'Select affected shots to repair.');
    if((body.previousJobId??null)!==(current?.job_id??null))throw error(409,'The latest repair attempt changed. Review the scope again before requesting another proposal.');
    if(hash(body.route??null)!==hash(routeFor(routes(),'shot')??null))throw error(409,'The configured repair provider changed. Review the route again.');
    const prior=parse(current?.proposal);
    if(prior?.changes?.length)throw error(409,'Review and approve the pending proposals before requesting a replacement batch.');
    const rejected=diagnoseRejections(prior);
    const selected=new Set(body.shotIds);
    const previousRejections=rejected.filter(r=>repairCandidates(c.draft).some(q=>selected.has(q.id)&&q.sequences.some(s=>s.id===r.sequenceId)));
    if(previousRejections.length&&body.confirmRetry!==true)throw error(409,'The selected scope includes rejected proposals. Review their reasons and explicitly confirm a new AI attempt.');
    return generate(id,{version:c.version},null,body.shotIds,previousRejections);
  }
  function restore(id,body){
    const p=projectBy(id),c=read(id);requireVersion(body,c);
    if(c.approved)throw error(409,'Unlock the approved plan before restoring an older draft.');
    if(!Number.isSafeInteger(body.restoreVersion))throw error(400,'Select a saved version.');
    const row=get('SELECT draft FROM creative_history WHERE project_id=? AND version=?',id,body.restoreVersion);
    if(!row)throw error(404,'Saved plan version not found.');
    const prior=parse(row.draft);
    const scope=body.scope;
    if(!scope)return saveDraft(id,{version:body.version,draft:prior});
    if(!c.draft||!['characters','environments','props','artDirection'].includes(scope.key))throw error(400,'Choose a visual specification.');
    const draft=structuredClone(c.draft);
    if(scope.key==='artDirection'){
      if(!prior.artDirection)throw error(404,'Project style was not present in that version.');
      draft.artDirection={...prior.artDirection,approved:false,locked:false};
    }else{
      const meta=value=>value.identity??value;
      const former=(prior[scope.key]??[]).find(x=>meta(x).id===scope.id);
      const target=(draft[scope.key]??[]).find(x=>meta(x).id===scope.id);
      if(!former||!target)throw error(404,'This identity was not present in both versions.');
      // Restore guidance and description without renaming references in existing scenes.
      if(target.identity){target.identity={...former.identity,approved:false,locked:false};target.description=former.description;}
      else Object.assign(target,former,{name:target.name,approved:false,locked:false});
    }
    return saveDraft(id,{version:body.version,draft});
  }
  function unlockScript(id,body){
    projectBy(id);const c=read(id);requireVersion(body,c);
    if(c.approved||!c.draft?.stagedPlanning||body.confirm!==true||get("SELECT id FROM creative_jobs WHERE state='running'"))throw error(409,'Confirm unlocking an unapproved staged script when no creative job is running.');
    const draft={...c.draft,stagedPlanning:{...c.draft.stagedPlanning,approvedScript:null}};
    tx(()=>persist(id,{...c,draft,version:c.version+1}));publish();return read(id);
  }
  function approveScript(id,body){
    const p=projectBy(id),c=read(id);requireVersion(body,c);
    if(c.approved)throw error(409,'Unlock the approved plan before editing its script.');
    if(factualKinds.has(p.kind)&&body.confirmSources!==true)throw error(400,'Confirm the reviewed sources support this script.');
    const draft=approveNarrative(c.draft,p,c.config,id);
    tx(()=>persist(id,{...c,draft,version:c.version+1}));publish();return read(id);
  }
  function confirmScenePlan(id,body){
    const p=projectBy(id),c=read(id);requireVersion(body,c);
    if(c.approved||body.confirm!==true||get("SELECT id FROM creative_jobs WHERE state='running'"))throw error(409,'Review the existing scene before confirming its production plan.');
    const scene=c.draft?.scenes.find(s=>s.production?.id===body.sceneId);
    const draft=reviewExistingScene(c.draft,scene,p,c.config,id);
    tx(()=>persist(id,{...c,draft,version:c.version+1}));publish();return read(id);
  }
  // Confirms all saved scene plans that pass review, without AI. The plan is not approved here; approval still needs every scene.
  function confirmScenePlans(id,body){
    const p=projectBy(id),c=read(id);requireVersion(body,c);
    if(c.approved||body.confirm!==true||get("SELECT id FROM creative_jobs WHERE state='running'"))throw error(409,'Confirm the saved scenes when no creative job is running and the plan is not approved.');
    const {draft,confirmed,needsAttention}=confirmSavedScenePlans(c.draft,p,c.config,id);
    if(confirmed.length){tx(()=>persist(id,{...c,draft,version:c.version+1}));publish();}
    return {...read(id),confirmation:{confirmed,needsAttention}};
  }
  function approve(id,body){
    const p=projectBy(id),c=read(id);requireVersion(body,c);
    if(c.approved)return c;
    if(!c.draft)throw error(400,'Save a valid draft before approval.');
    if(c.staging&&!c.staging.complete)throw error(409,'Approve the script and complete Scene & Shot Planning for every scene before approving the production plan.');
    const draft=retainStaging(c.draft,validatePlan(c.draft,c.config,p.kind,false,validation(id,{requireSequences:wantsSequences(c.config.details?.fields)})));
    if(c.staging)for(const scene of draft.scenes)assertSceneSpeech(draft,scene);
    const library=all(`SELECT l.*, a.mime,a.bytes FROM library_entries l JOIN assets a ON a.id=l.asset_id WHERE l.approved IS NOT NULL`);
    const review=inspectProduction({draft,previous:c.previousApproved,config:c.config,kind:p.kind,concept:p.premise,library,existingSceneAssets:c.existingSceneAssets});
    const blocking=review.issues.find(issue=>issue.severity==='Blocking');
    if(blocking)throw error(400,blocking.text);
    // Use the same frame planning rules before committing approval as Visuals uses afterwards.
    if(wantsSequences(c.config.details?.fields))try{
      planAssets(draft,{quality:effectiveGenerationQuality(c.config.quality,{quality:c.config.generation?.quality??'project'}),config:c.config,format:p.format});
    }catch(e){if(e instanceof CreativeError)throw error(400,e.message);throw e;}
    if(factualKinds.has(p.kind)&&body.confirmSources!==true)
      throw error(400,'Confirm that the script and storyboard are supported by the cited research.');
    tx(()=>{
      persist(id,{...c,draft,approved:now(),version:c.version+1});
      if(body.continue===true)run('UPDATE projects SET step=1 WHERE id=?',id);
      const previous=c.previousApproved?.scenes??[];
      if(previous.length&&JSON.stringify(previous.map(s=>[s.production.id,s.seconds]))!==JSON.stringify(draft.scenes.map(s=>[s.production.id,s.seconds])))
        run('DELETE FROM compose_approvals WHERE project_id=?',id);
      run('DELETE FROM creative_links WHERE project_id=?',id);
      run('UPDATE creative_scene_keys SET present=0 WHERE project_id=?',id);
      for(const [i,planned] of draft.scenes.entries()){
        const planId=planned.production.id;
        const mapping=get('SELECT scene_id FROM creative_scene_keys WHERE project_id=? AND plan_id=?',id,planId);
        const scene=mapping?.scene_id??randomUUID();
        if(mapping){
          run('UPDATE scenes SET title=? WHERE id=? AND project_id=?',planned.title,scene,id);
          const old=previous.find(x=>x.production.id===planId);
          if(old&&old.seconds!==planned.seconds)run("UPDATE scene_motion SET fingerprint='creative-duration-changed' WHERE scene_id=? AND approved IS NOT NULL",scene);
        }else run('INSERT INTO scenes VALUES (?,?,?,?,?)',scene,id,planned.title,null,now());
        run('INSERT INTO creative_scene_keys VALUES (?,?,?,1) ON CONFLICT(project_id,plan_id) DO UPDATE SET present=1',id,planId,scene);
        run('INSERT INTO creative_links VALUES (?,?,?)',id,i,scene);
      }
    });
    publish();return read(id);
  }
  function unlock(id,body){
    projectBy(id);
    const c=read(id);requireVersion(body,c);
    if(c.approved){tx(()=>{seedSceneKeys(id,c);run('INSERT OR IGNORE INTO creative_history VALUES (?,?,?,?,?)',id,c.version,stringify(c.draft),c.approved,now());persist(id,{...c,approved:null,version:c.version+1});});publish();}
    return read(id);
  }
  function retry(job,body){
    if(body.confirm!==true)throw error(400,'Confirm the retry before sending to the AI provider.');
    const row=get(`SELECT j.state,j.project_id,i.spec,i.fingerprint FROM creative_jobs j JOIN creative_job_inputs i ON i.job_id=j.id WHERE j.id=?`,job);
    if(!row||!['failed','cancelled','interrupted','limit'].includes(row.state))throw error(409,'This creative job cannot be retried.');
    return generate(row.project_id,{...parse(row.spec),force:true},row.fingerprint);
  }
  function prepareRejected(job,body={}){
    const row=get(`SELECT j.project_id,j.process,j.state,j.route,j.created,i.spec,i.fingerprint,r.result
      FROM creative_jobs j JOIN creative_job_inputs i ON i.job_id=j.id
      JOIN creative_rejected r ON r.job=j.id WHERE j.id=?`,job);
    if(!row||!['plan','scene-shots'].includes(row.process)||!['failed','interrupted','cancelled'].includes(row.state))throw error(409,'This job has no recoverable creative plan response.');
    const id=row.project_id,p=projectBy(id),c=read(id),spec=parse(row.spec);
    if(c.approved||spec?.version!==c.version)throw conflict();
    if(get("SELECT id FROM creative_jobs WHERE state='running'"))throw error(409,'Wait for the active creative job before recovering this response.');
    const route=parse(row.route),visual=migrateVisualConfig(c.config,
      (c.previousApproved?.artDirection??(c.draft?.artDirection?.approved?c.draft.artDirection:null))?.fields);
    const stageScene=spec.stage==='scene-shots'?c.draft?.scenes.find(s=>s.production?.id===spec.sceneId):null;
    if(spec.stage==='scene-shots'&&(!c.staging?.scriptApproved||!stageScene))throw conflict();
    const prompt=spec.stage==='script'?narrativePrompt(p,c.config,seriesContext(p),spec.includeExisting?c.draft:null):spec.stage==='script-missing'?missingNarrativePrompt(c.draft,p,c.config):spec.stage==='scene-shots'?scenePlanningPrompt(c.draft,stageScene,p,c.config):buildPrompt(p,{...c.config,renderingStyle:visual.renderingStyle},null,null,null,seriesContext(p),spec.includeExisting?c.draft:null);
    const continued=wantsSequences(c.config.details?.fields)&&(c.config.duration>90||c.config.sceneCount>8);
    // A later app release may improve prompt wording. In that case the old
    // fingerprint cannot be reproduced, but an unchanged draft revision and
    // project timestamp still prove the rejected response belongs here.
    if(spec.context&&hash(projectContext(p,seriesContext(p)))!==spec.context)throw conflict();
    if(hash([spec.stage?'creative-staged-v4:'+spec.stage:continued?'creative-production-v3-batches':'creative-production-v2',id,route,prompt])!==row.fingerprint&&p.updated>row.created)
      throw error(409,'The project or creative brief changed since this response. Keep the current draft and start a new request.');
    const raw=decodePlan(body.candidate===undefined?row.result:body.candidate);
    if(!isObject(raw)||stringify(raw).length>600_000)throw error(400,'Enter a structured plan under 600,000 characters.');
    const token=hash([job,id,c.version,p.updated,row.fingerprint,raw]);
    return {id,p,c,raw,token,spec,stageScene};
  }
  function validateRecovery({id,p,c,raw,spec,stageScene}){
    if(spec?.stage==='script')return compileNarrative(raw,c.draft,p,c.config,id);
    if(spec?.stage==='script-missing')return compileMissingNarrative(raw,c.draft,p,c.config,id);
    if(spec?.stage==='scene-shots')return compileScene(raw,c.draft,stageScene,p,c.config,id);
    validateBeforeNormalization(raw,c.config);
    const requireSequences=wantsSequences(c.config.details?.fields);
    const draft=guardVisual(c.draft,validatePlan(raw,c.config,p.kind,true,
      validation(id,{ai:true,baseline:c.draft,requireV2:requireSequences||raw.schemaVersion!==undefined,requireSequences})),true);
    return draft;
  }
  function compileRecovery(input){
    const draft=validateRecovery(input);
    if(input.spec?.stage)return draft;
    const {id,p,c}=input,opts=validation(id,{workInProgress:draft.schemaVersion===2});
    const validated=validatePlan(draft,c.config,p.kind,false,opts);
    return retainStaging(c.draft,guardVisual(c.draft,validatePlan(synchronizeSpeech(c.draft,validated,error),c.config,p.kind,false,opts)));
  }
  function previewRejected(job,body={}){
    const input=prepareRejected(job,body);
    const {id,p,c,raw,token}=input;
    try{
      const draft=compileRecovery(input);
      const corrections=[];
      for(const [si,scene] of draft.scenes.entries()){
        const scenes=raw.scenes?.[si]?.production?.shots??[];
        for(const [qi,shot] of (scene.production?.shots??[]).entries()){
          for(const seq of shot.sequences??[]){
            const before=scenes[qi]?.sequences?.find(s=>s.id===seq.id);
            if(before&&stringify(before.poses)!==stringify(seq.poses)&&corrections.length<50)
              corrections.push(scene.title+' / '+shot.title+' / '+seq.name+': pose timing updated: '+(before.poses??[]).join('; ')+' → '+(seq.poses??[]).join('; '));
            for(const [ai,after] of (seq.actions??[]).entries()){
              const old=before?.actions?.[ai];
              if(!old||old.name!==after.name)continue;
              const changes=[];
              const t=after.timing;
              if(t.type==='interval'&&(t.start!==old.timing?.start||t.end!==old.timing?.end))
                changes.push(`timing ${old.timing?.start}–${old.timing?.end}s → ${t.start}–${t.end}s`);
              if(t.type==='event'&&t.at!==old.timing?.at)changes.push(`cue ${old.timing?.at}s → ${t.at}s`);
              if(old.speed!==undefined&&old.speed!==after.speed)changes.push(`speed ${old.speed} → ${after.speed}`);
              const times=a=>(a.visualStates??[]).map(s=>s.at);
              if(stringify(times(old))!==stringify(times(after)))changes.push(`visual states ${times(old).join(', ')}s → ${times(after).join(', ')}s`);
              if(changes.length&&corrections.length<50)corrections.push(scene.title+' / '+shot.title+' / '+after.name+': '+changes.join('; '));
            }
          }
        }
      }
      return {token:previewReceipt(token,draft,'production'),corrections,issues:[],scenes:draft.scenes.length,shots:draft.scenes.reduce((n,s)=>n+(s.production?.shots.length??0),0),
        ...(body.candidate===undefined?{candidate:raw}:{})};
    }catch(e){
      if(!(e instanceof CreativeError)||e.status!==400&&e.status!==409)throw e;
      let proposal=null,narrativeRecovery=null;
      if(!input.spec?.stage)try{proposal=proposeLegacyRecovery(raw);}catch{/* Malformed responses remain available for manual review. */}
      if(!input.spec?.stage||input.spec.stage==='script')try{
        const narrative=recoverNarrativeOutline(raw,c.draft,p,c.config,id);
        const duration=narrative.scenes.reduce((n,s)=>n+s.seconds,0);
        narrativeRecovery={token:previewReceipt(token,narrative,'narrative'),scenes:narrative.scenes.length,duration,missingSeconds:c.config.duration-duration};
      }catch{/* Do not offer an invalid narrative import. */}
      return {issues:e.issues??[e.message],corrections:[],...(narrativeRecovery?{narrativeRecovery}:{}),...(proposal?{proposedCandidate:proposal.candidate,proposalCorrections:proposal.corrections}:{}),...(body.candidate===undefined?{candidate:raw}:{})};
    }
  }
  function recoverRejected(job,body={}){
    const input=prepareRejected(job,body);
    if(body.mode==='narrative'){
      if(body.confirm!==true||input.spec?.stage&&input.spec.stage!=='script')throw conflict();
      const {id,c}=input,draft=reviewedDraft(input,body.token,'narrative');
      tx(()=>{persist(id,{...c,draft,version:c.version+1});run("UPDATE creative_jobs SET state='completed',stage='Narrative recovered',detail=?,updated=? WHERE id=?",'Imported only the saved narrative outline. Production details were not imported; complete the missing script scenes before approval.',now(),job);notice(job,'Narrative outline recovered','Review the script and complete any missing duration. No additional AI request was used.');});publish();return read(id);
    }
    const {id,c}=input,draft=reviewedDraft(input,body.token,'production');
    tx(()=>{persist(id,{...c,draft,version:c.version+1});run("UPDATE creative_jobs SET state='completed',stage='Saved response recovered',detail=?,updated=? WHERE id=?",'Recovered the exact previewed draft without another provider request.',now(),job);notice(job,'Creative draft recovered','Review the recovered draft before approval.');});publish();return read(id);
  }
  async function generate(id,body,expectedFingerprint=null,repairShotIds=null,priorRepairRejections=[]){
    const p=projectBy(id),c=read(id);requireVersion(body,c);
    if(c.approved)throw error(409,'Unlock the approved plan before making a new draft.');
    if(c.config.mode==='Manual'&&body.reuseSaved!==true)throw error(409,'Manual mode does not call an AI provider. Edit or import a draft locally.');
    const sourcesMode=body.sources===true;
    const stage=body.stage??null;
    if(c.staging?.scriptApproved&&!stage&&(body.target?.type==='text'||body.scene!=null))throw error(409,'Unlock the approved script before refining its narrative.');
    if(stage!==null&&!['script','script-missing','scene-shots'].includes(stage))throw error(400,'Unknown staged creative operation.');
    if(stage&&(sourcesMode||body.target||body.scene!=null||repairShotIds!==null))throw error(400,'Choose one creative operation.');
    if(stage==='script-missing'&&!missingNarrativeContext(c.draft,c.config))throw error(409,'Save a partial script with valid missing duration and scene capacity first.');
    const batchIds=stage==='scene-shots'&&body.sceneIds!==undefined?body.sceneIds:null;
    const batchMode=body.sceneBatch??'missing';
    if(body.sceneBatch!==undefined&&(batchIds===null||!['all','missing'].includes(batchMode)))throw error(400,'Choose all scenes or missing scenes for a scene batch.');
    if(batchIds!==null){
      const eligible=c.staging?.scenes.filter(s=>batchMode==='all'||!s.planned).map(s=>s.id)??[];
      if(!Array.isArray(batchIds)||batchIds.length<1||batchIds.length>24||new Set(batchIds).size!==batchIds.length||batchIds.some(id=>typeof id!=='string'||!eligible.includes(id)))throw error(400,'Choose distinct eligible scenes from the approved script, up to its 24-scene limit.');
      if(batchMode==='all'&&(batchIds.length!==eligible.length||batchIds.some((id,i)=>id!==eligible[i])))throw error(400,'Generate all scenes in their approved script order.');
    }
    const stageScene=stage==='scene-shots'?c.draft?.scenes.find(s=>s.production?.id===(batchIds?.[0]??body.sceneId)):null;
    if(stage==='scene-shots'&&(!c.staging?.scriptApproved||!stageScene))throw error(409,'Approve the current script and select a scene before planning shots.');
    const visual=migrateVisualConfig(c.config,(c.previousApproved?.artDirection??(c.draft?.artDirection?.approved?c.draft.artDirection:null))?.fields);
    if(!sourcesMode&&stage!=='script'&&stage!=='script-missing'&&visual.requiresStyleConfirmation)throw error(409,'Confirm a rendering style in the production brief before regenerating this legacy project.');

    const requireSequences=wantsSequences(c.config.details?.fields);
    if(sourcesMode&&c.config.details&&c.config.details.research!=='automatic')throw error(400,'Choose automatic source suggestions in the production brief.');
    if(sourcesMode&&(body.target||body.scene!=null))throw error(400,'Choose one creative operation.');
    const repair=repairShotIds!==null?scopedRepair(c.draft,repairShotIds,priorRepairRejections):null;
    const target=repair??(body.target?targetedRefinement(body.target,c.draft??{scenes:[],characters:[],environments:[],props:[]},c.config):null);
    const scene=sourcesMode||target?null:body.scene??null;
    if(scene!==null&&(!Number.isSafeInteger(scene)||scene<0||!c.draft?.scenes[scene]))throw error(400,'Choose a scene to refine.');
    if(scene!==null)validatePlan(c.draft,c.config,p.kind,false,validation(id));
    // An empty change means "AI decides what to improve"; a typed change means "AI follows my instruction".
    const change=scene!==null&&typeof body.change==='string'?body.change.trim().slice(0,500):null;
    const referToExisting=body.includeExisting===true||(expectedFingerprint===null&&body.force===true);
    const process=stage==='script'||stage==='script-missing'?'plan':stage==='scene-shots'?'scene-shots':target?.process??(sourcesMode?'research':scene===null?'plan':'scene');
    const route=routeFor(routes(),process);
    if(!route)throw error(400,'Choose and save a default AI route or a process override first.');
    if(get("SELECT id FROM creative_jobs WHERE state='running'"))throw error(409,'Another creative job is already running.');
    const continuity=seriesContext(p);
    const prompt=stage==='script'?narrativePrompt(p,c.config,continuity,referToExisting?c.draft:null):stage==='script-missing'?missingNarrativePrompt(c.draft,p,c.config):stage==='scene-shots'?scenePlanningPrompt(c.draft,stageScene,p,c.config):target?.prompt??(sourcesMode?buildSourcePrompt(p,c.config):buildPrompt(p,{...c.config,renderingStyle:visual.renderingStyle},scene===null?null:c.draft,scene,change,continuity,scene===null&&referToExisting?c.draft:null));
    if(Buffer.byteLength(prompt)>28_000)throw error(400,'Shorten the creative brief and source evidence before generation.');
    const continued=!stage&&requireSequences&&process==='plan'&&!target&&!sourcesMode&&scene===null&&(c.config.duration>90||c.config.sceneCount>8);
    const key=hash([stage?'creative-staged-v4:'+stage:continued?'creative-production-v3-batches':'creative-production-v2',id,route,prompt]);
    if(expectedFingerprint&&expectedFingerprint!==key)throw error(409,'The brief, provider route or target changed. Start a new request from Creative Studio.');
    // Plain notes about what was fixed automatically in an AI answer; shown to the user with the result.
    const repairNotes=[];
    const compileStage=(raw,baseline,selected,project=p)=>stage==='script'?compileNarrative(raw,baseline.draft,project,baseline.config,id):stage==='script-missing'?compileMissingNarrative(raw,baseline.draft,project,baseline.config,id):compileScene(raw,baseline.draft,selected,project,baseline.config,id,repairNotes);
    if(body.reuseSaved===true){
      if(!stage||batchIds&&batchIds.length>1)throw error(400,'Choose a single staged response to reuse.');
      const saved=get('SELECT result FROM creative_stage_cache WHERE key=? AND project_id=? AND stage=?',key,id,stage);
      if(!saved)throw error(404,'No compatible saved response was found. No AI request was sent.');
      const draft=compileStage(saved.result,c,stageScene);
      tx(()=>persist(id,{...c,draft,version:c.version+1}));publish();return {cached:true,...(repairNotes.length?{repairs:[...repairNotes]}:{})};
    }
    const cached=get('SELECT result FROM creative_cache WHERE key=?',key);
    if(!stage&&!repair&&!sourcesMode&&cached&&body.force!==true){
      const raw=parse(cached.result);
      if(!target&&scene===null)validateBeforeNormalization(raw,c.config);
      const draft=retainStaging(c.draft,target?guardVisual(c.draft,target.apply(raw),true):scene===null?guardVisual(c.draft,validatePlan(raw,c.config,p.kind,true,validation(id,{requireSequences})),true):validateScene(raw,c.draft,scene,c.config,p.kind));
      tx(()=>persist(id,{...c,draft,version:c.version+1}));publish();return {cached:true};
    }
    const locked=get('SELECT provider FROM creative_limits WHERE provider=?',route.provider);
    if(locked&&body.confirmLimit!==true)throw error(429,'Provider is paused after a usage limit. Explicitly confirm a new attempt in Settings.');
    const job=randomUUID(),controller=new AbortController();
    tx(()=>{
      if(locked)run('DELETE FROM creative_limits WHERE provider=?',route.provider);
      run('INSERT INTO creative_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?)',job,id,process,scene,'running','Checking provider',
        stringify(route),null,now(),now(),null);
      if(repair)run(`INSERT INTO creative_repair_attempts (project_id,version,job_id,proposal) VALUES (?,?,?,NULL)
        ON CONFLICT(project_id,version) DO UPDATE SET job_id=excluded.job_id,proposal=NULL`,id,c.version,job);
      else run('INSERT INTO creative_job_inputs VALUES (?,?,?)',job,stringify({version:c.version,context:hash(projectContext(p,continuity)),includeExisting:referToExisting,...(stage?{stage,...(stageScene?{sceneId:stageScene.production.id}:{})}:target?{target:target.payload}:sourcesMode?{sources:true}:scene!==null?{scene,change}:{})}),key);
    });
    const state={controller,promise:null};
    active.set(job,state);publish();
    state.promise=(async()=>{
      let resultMeta=null,received=null,receiptOrdinal=0;
      const update=(stage)=>{run('UPDATE creative_jobs SET stage=?,updated=? WHERE id=?',stage,now(),job);publish();};
      try{
        exactRoute(await catalog(route.provider),route);
        controller.signal.throwIfAborted();
        update('Waiting for '+route.provider);
        const request=async(input,schema)=>{
          // Full-plan scene counts can be constrained before inference; continuation batches have their own count.
          const fullPlan=schema===planSchema||schema===sequencePlanSchema;
          const responseSchema=!continued&&(fullPlan||schema===narrativeSchema)
            ?{...schema,properties:{...schema.properties,scenes:{...schema.properties.scenes,
              ...(c.config.sceneCount>0?{minItems:c.config.sceneCount}:{}),maxItems:c.config.sceneCount||Math.min(24,c.config.duration)}}}:schema;
          // A staged request already has bounded schema arrays and prompt size. Apply
          // an explicit output cap only to the provider that supports it.
          const outputBudget=stage&&route.provider==='OpenRouter Free'?(stage==='scene-shots'?12000:8000):null;
          const answer=await adapters[route.provider].generate(route,input,responseSchema,outputBudget,controller.signal);
          // Commit before returning to any parser/compiler, cancellation check,
          // or validation. Every constituent batch response has its own receipt.
          const savedInput=get('SELECT spec,fingerprint FROM creative_job_inputs WHERE job_id=?',job);
          const raw=typeof answer.result==='string'?answer.result:stringify(answer.result);
          if(typeof raw!=='string')throw error(400,'The provider did not return a recoverable result.');
          const metadata={actualModel:answer.actualModel??null,actualReasoning:answer.actualReasoning??null,usage:answer.usage??null};
          tx(()=>{
            run('INSERT INTO creative_response_receipts VALUES (?,?,?,?,?,?,?,?,?,?,?)',randomUUID(),job,id,++receiptOrdinal,savedInput?.spec??null,savedInput?.fingerprint??null,hash(input),hash(responseSchema),raw,stringify(metadata),now());
            // The most recent independent stage response is recoverable if the
            // app stops before validation. Multi-request legacy continuation
            // retains its raw receipts but cannot import a constituent batch
            // as a whole plan.
            if((stage||!continued&&!target&&!sourcesMode&&scene===null)&&raw.length<=600_000)run('INSERT OR REPLACE INTO creative_rejected VALUES (?,?,?)',job,raw,now());
          });
          return answer;
        };
        // One deliberate batch can plan all eligible scenes in the script. Each
        // completed scene is atomically persisted before the next request.
        // A failed scene retains its exact input revision for no-token recovery.
        if(batchIds&&batchIds.length>1){
          let expected=c.version,totalUsage=null,model=null,reasoning=null;
          const sumUsage=(a,b)=>Object.fromEntries(['input','output','reasoning'].map(k=>[k,Number.isFinite(a?.[k])&&Number.isFinite(b?.[k])?a[k]+b[k]:null]));
          for(const [index,sceneId] of batchIds.entries()){
            controller.signal.throwIfAborted();received=null;
            const current=read(id),project=projectBy(id);
            if(current.version!==expected||current.approved||!current.staging?.scriptApproved||hash(projectContext(project,seriesContext(project)))!==hash(projectContext(p,continuity)))throw conflict();
            const selected=current.draft.scenes.find(s=>s.production?.id===sceneId);
            if(!selected)throw conflict();
            const input=scenePlanningPrompt(current.draft,selected,project,current.config);
            if(Buffer.byteLength(input)>28_000)throw error(400,'Selected scene context is too long. Shorten its production brief.');
            const fingerprint=hash(['creative-staged-v4:scene-shots',id,route,input]);
            run('UPDATE creative_job_inputs SET spec=?,fingerprint=? WHERE job_id=?',stringify({version:current.version,context:hash(projectContext(project,seriesContext(project))),stage:'scene-shots',sceneId}),fingerprint,job);
            update('Planning scene '+(index+1)+' of '+batchIds.length+' · '+selected.title);
            const answer=await request(input,scenePlanningSchema);
            controller.signal.throwIfAborted();
            received=answer.result;
            totalUsage=index===0?answer.usage??null:sumUsage(totalUsage,answer.usage);
            model=index===0?answer.actualModel??null:model===answer.actualModel?model:null;
            reasoning=index===0?answer.actualReasoning??null:reasoning===answer.actualReasoning?reasoning:null;
            resultMeta={actualModel:model,actualReasoning:reasoning,usage:totalUsage};
            const proposed=compileStage(received,current,selected,project);
            const latest=read(id),after=projectBy(id);
            if(latest.version!==expected||latest.approved||hash(projectContext(after,seriesContext(after)))!==hash(projectContext(project,continuity)))throw conflict();
            tx(()=>{persist(id,{...current,draft:proposed,version:expected+1});run('INSERT OR REPLACE INTO creative_stage_cache VALUES (?,?,?,?,?)',fingerprint,id,stage,typeof received==='string'?received:stringify(received),now());run('UPDATE creative_jobs SET result_meta=?,updated=? WHERE id=?',stringify(resultMeta),now(),job);run('DELETE FROM creative_rejected WHERE job=?',job);});
            expected++;received=null;publish();
          }
          tx(()=>{run("UPDATE creative_jobs SET state='completed',stage='Scene batch saved',result_meta=?,detail=?,updated=? WHERE id=?",stringify(resultMeta),repairNotes.length?'Adjusted automatically: '+repairNotes.join(' '):null,now(),job);notice(job,'Scene planning batch saved',batchIds.length+' scenes saved independently. Review them before approval.'+(repairNotes.length?' Adjusted automatically: '+repairNotes.join(' '):''));});
          return;
        }
        const result=continued?await generateLongSequencePlan({generate:request,prompt,config:c.config,signal:controller.signal,progress:update}):
          await request(prompt,stage==='script'?narrativeSchema:stage==='script-missing'?missingNarrativeSchema:stage==='scene-shots'?scenePlanningSchema:target?.schema??(sourcesMode?sourcesSchema:scene===null?(requireSequences?sequencePlanSchema:planSchema):sceneSchema));
        controller.signal.throwIfAborted();
        received=result.result;
        resultMeta={actualModel:result.actualModel??null,actualReasoning:result.actualReasoning??null,usage:result.usage??null};
        update('Validating result');
        if(sourcesMode){
          const merged=validateSuggestedSources(result.result,c.config);
          const latest=read(id),current=projectBy(id);
          if(latest.version!==c.version||current.premise!==p.premise||latest.approved)
            throw error(409,'Project changed while the provider was working. Your sources were preserved.');
          tx(()=>{
            persist(id,{...c,config:{...c.config,sources:merged},version:c.version+1});
            run("UPDATE creative_jobs SET state='completed',stage='Sources suggested',result_meta=?,updated=? WHERE id=?",stringify(resultMeta),now(),job);
            notice(job,'Source suggestions ready','Open each suggested source, check it, then tick “I checked this source” in Script Writing.');
          });
          return;
        }
        let parsed=result.result;
        if(typeof parsed==='string'&&target){
          if(parsed.length>100_000)throw error(400,'The refinement is too large.');
          try{parsed=parse(parsed);}catch{throw error(400,'The provider did not return a structured refinement.');}
        }
        if(repair){
          const candidate=repair.apply(parsed);
          let proposed=c.draft;
          if(candidate.changes.length){
            try{
              proposed=validatePlan(candidate.draft,c.config,p.kind,false,validation(id,{workInProgress:true}));
            }catch(e){
              if(!(e instanceof CreativeError))throw e;
              candidate.skipped.push(...candidate.changes.map(change=>({sequenceId:change.sequenceId,title:change.title,reason:e.message})));
              candidate.changes=[];
              candidate.results=candidate.results.map(r=>r.usable?{...r,usable:false,reason:e.message}:r);
            }
          }
          const stage=candidate.changes.length?'Repair proposal ready':candidate.results.length?'Repair results saved':'No repair suggested';
          const detail=candidate.changes.length?`${candidate.changes.length} usable. ${candidate.results.filter(r=>!r.usable).length} not usable. No draft changes applied.`:
            candidate.results.length?'Results were saved for review, but none passed validation. No draft changes applied.':'The provider returned no repair suggestions. No draft changes applied.';
          const latest=read(id),current=projectBy(id);
          const ctx=project=>hash([project.premise,project.format,project.kind]);
          if(latest.version!==c.version||latest.approved||ctx(current)!==ctx(p))throw conflict();
          tx(()=>{
            run('UPDATE creative_repair_attempts SET proposal=? WHERE job_id=?',stringify({draft:proposed,changes:candidate.changes,skipped:candidate.skipped,results:candidate.results,context:ctx(p)}),job);
            run("UPDATE creative_jobs SET state='completed',stage=?,detail=?,result_meta=?,updated=? WHERE id=?",stage,detail,stringify(resultMeta),now(),job);
            notice(job,stage,detail);
          });
          return;
        }
        const rawPlan=!stage&&scene===null&&!target?decodePlan(parsed):null;
        if(rawPlan)validateBeforeNormalization(rawPlan,c.config);
        const partial=!!rawPlan&&rawPlan.schemaVersion===undefined;
        const recoveredPlanGaps=!!rawPlan&&Array.isArray(rawPlan.scenes)&&rawPlan.scenes.some(s=>
          !Number.isSafeInteger(s?.seconds)||s.seconds<1||!Array.isArray(s?.production?.shots)||s.production.shots.length===0);
        const draft=stage?compileStage(parsed,c,stageScene):retainStaging(c.draft,target?guardVisual(c.draft,target.apply(parsed),true):scene===null?guardVisual(c.draft,validatePlan(rawPlan,c.config,p.kind,true,validation(id,{ai:true,baseline:c.draft,requireV2:requireSequences||!partial,requireSequences})),true):
          validateScene(result.result,c.draft,scene,c.config,p.kind));
        const latest=read(id),current=projectBy(id);
        if(latest.version!==c.version||current.premise!==p.premise||current.title!==p.title||current.kind!==p.kind||current.format!==p.format||latest.approved||seriesContext(current)!==continuity)
          throw error(409,'Project changed while the provider was working. The current plan was preserved.');
        tx(()=>{
          persist(id,{...c,draft,version:c.version+1});
          run('DELETE FROM creative_rejected WHERE job=?',job);
          if(stage)run('INSERT OR REPLACE INTO creative_stage_cache VALUES (?,?,?,?,?)',key,id,stage,typeof parsed==='string'?parsed:stringify(parsed),now());
          else run('INSERT OR REPLACE INTO creative_cache VALUES (?,?,?)',key,stringify(target?parsed:scene===null?draft:draft.scenes[scene]),now());
          run("UPDATE creative_jobs SET state='completed',stage='Draft saved',result_meta=?,detail=?,updated=? WHERE id=?",stringify(resultMeta),repairNotes.length?'Adjusted automatically: '+repairNotes.join(' '):null,now(),job);
          notice(job,'Creative draft ready',stage==='script'||stage==='script-missing'?'Script saved. Review and approve it before planning scenes and shots.':stage==='scene-shots'?'Selected scene shot plan saved. Other scenes and the approved script are preserved.':partial?'Recovered a valid legacy script and storyboard. Review and complete the missing V2 production guidance before approval.':recoveredPlanGaps?'Recovered incomplete scene timing or missing shot details from the scene direction. Review affected shots before approval.':'Review the new draft in Creative Studio before approving.');
        });
      }catch(e){
        const status=controller.signal.aborted?'cancelled':e.code==='limit'?'limit':'failed';
        const detail=status==='cancelled'?'Creative job cancelled. The saved plan was kept.':e instanceof CreativeError?e.message:'The provider attempt failed. No fallback or automatic retry was used.';
        tx(()=>{
          if(status==='limit')run('INSERT OR REPLACE INTO creative_limits VALUES (?,?)',route.provider,now());
          // A paid answer that could not be used is kept on this computer, so the cause can be fixed without paying again.
          if(received!==null&&status==='failed'){
            const text=typeof received==='string'?received:stringify(received);
            if(text.length<=600_000){run('INSERT OR REPLACE INTO creative_rejected VALUES (?,?,?)',job,text,now());}
          }
          run('UPDATE creative_jobs SET state=?,stage=?,detail=?,result_meta=?,updated=? WHERE id=?',status,
            status==='limit'?'Usage limit reached':status==='cancelled'?'Cancelled':'Draft not saved',detail,resultMeta?stringify(resultMeta):null,now(),job);
          notice(job,status==='limit'?'Provider limit reached':status==='cancelled'?'Creative job cancelled':'Creative job failed',detail);
        });
      }finally{active.delete(job);publish();}
    })();
    return {id:job,cached:false};
  }
  /** Looks at pictures one at a time. Uses the same job record, cancel, limit pause and recovery as planning. */
  function runReview(id,{route,total,step,summary,confirmLimit=false}){
    projectBy(id);
    if(get("SELECT id FROM creative_jobs WHERE state='running'"))throw error(409,'Another creative job is already running.');
    const locked=get('SELECT provider FROM creative_limits WHERE provider=?',route.provider);
    if(locked&&!confirmLimit)throw error(429,'Provider is paused after a usage limit. Explicitly confirm a new attempt in Settings.');
    const job=randomUUID(),controller=new AbortController();
    tx(()=>{
      if(locked)run('DELETE FROM creative_limits WHERE provider=?',route.provider);
      run('INSERT INTO creative_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?)',job,id,'review',null,'running','Checking provider',stringify(route),null,now(),now(),null);
    });
    const state={controller,promise:null,done:0,total};
    active.set(job,state);publish();
    const update=stage=>{run('UPDATE creative_jobs SET stage=?,updated=? WHERE id=?',stage,now(),job);publish();};
    const finish=(status,stage,detail,title)=>tx(()=>{
      run('UPDATE creative_jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',status,stage,detail,now(),job);
      notice(job,title,detail);
    });
    state.promise=(async()=>{
      let unreadable=0,streak=0;
      try{
        const models=await catalog(route.provider);
        exactRoute(models,route);
        if(models.find(m=>m.id===route.model)?.textOnly)throw error(400,'This model cannot look at pictures. Choose another model for Quality review.');
        for(let i=0;i<total;i++){
          controller.signal.throwIfAborted();
          update(`Reviewing ${i+1} of ${total}`);
          const read=await step(i,async(prompt,schema,images)=>{
            const answer=await adapters[route.provider].generate(route,prompt,schema,null,controller.signal,images);
            controller.signal.throwIfAborted();
            return answer.result;
          });
          if(read){streak=0;}else{unreadable++;if(++streak===3)throw error(502,'Three answers in a row could not be read, so the review stopped. Finished reviews are kept.');}
          state.done++;
        }
        finish('completed','Review finished',summary(unreadable),'Artwork review finished');
      }catch(e){
        const status=controller.signal.aborted?'cancelled':e.code==='limit'?'limit':'failed';
        const detail=(status==='cancelled'?'Review cancelled.':e instanceof CreativeError?e.message:'The provider attempt failed. No fallback or automatic retry was used.')+` ${state.done} of ${total} finished reviews are kept.`;
        if(status==='limit')run('INSERT OR REPLACE INTO creative_limits VALUES (?,?)',route.provider,now());
        finish(status,status==='limit'?'Usage limit reached':status==='cancelled'?'Cancelled':'Review stopped',detail,status==='limit'?'Provider limit reached':'Artwork review stopped');
      }finally{active.delete(job);publish();}
    })();
    return {id:job};
  }
  const reviewRoute=()=>routeFor(routes(),'review')??null;
  // Raw response history is intentionally paginated and scoped to a project.
  // Do not send full payloads with the polling state endpoint.
  function responseHistory(id,body={}){
    projectBy(id);
    const offset=body.offset??0;
    if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)throw error(400,'Invalid response history offset.');
    const rows=all(`SELECT r.id,r.job_id,r.ordinal,r.created,length(CAST(r.result AS BLOB)) AS bytes,
      r.spec,r.fingerprint,r.prompt_hash,r.schema_hash,r.result_meta,j.process,j.state,j.route,
      EXISTS(SELECT 1 FROM creative_rejected x WHERE x.job=j.id) AS rejected
      FROM creative_response_receipts r JOIN creative_jobs j ON j.id=r.job_id
      WHERE r.project_id=? ORDER BY r.created DESC,r.id DESC LIMIT 26 OFFSET ?`,id,offset);
    return {items:rows.slice(0,25).map(x=>({...x,spec:parse(x.spec),route:parse(x.route),result_meta:parse(x.result_meta),rejected:!!x.rejected})),nextOffset:rows.length>25?offset+25:null,total:get('SELECT count(*) AS n FROM creative_response_receipts WHERE project_id=?',id).n};
  }
  function responseDetail(id,receipt){
    projectBy(id);
    const row=get('SELECT result FROM creative_response_receipts WHERE project_id=? AND id=?',id,receipt);
    if(!row)throw error(404,'Saved response not found in this project.');
    return {result:row.result};
  }
  function responseRetention(id,body={}){
    projectBy(id);
    const keep=body.keep;
    if(!Number.isSafeInteger(keep)||keep<0||keep>100000)throw error(400,'Choose a valid number of completed responses to retain.');
    if(get("SELECT id FROM creative_jobs WHERE project_id=? AND state='running'",id))throw error(409,'Wait for this project’s creative job to finish.');
    // Failed/interrupted/cancelled results and any job with a rejected
    // recovery candidate are not eligible for this cleanup.
    const removable=all(`SELECT r.id,length(CAST(r.result AS BLOB)) AS bytes FROM creative_response_receipts r
      JOIN creative_jobs j ON j.id=r.job_id WHERE r.project_id=? AND j.state='completed'
      AND NOT EXISTS(SELECT 1 FROM creative_rejected x WHERE x.job=j.id)
      ORDER BY r.created DESC,r.id DESC LIMIT -1 OFFSET ?`,id,keep);
    const token=hash([id,keep,removable]);
    const result={token,count:removable.length,bytes:removable.reduce((n,x)=>n+x.bytes,0)};
    if(body.token===undefined)return result;
    if(body.confirm!==true||body.token!==token)throw conflict();
    tx(()=>{for(const row of removable)run('DELETE FROM creative_response_receipts WHERE project_id=? AND id=?',id,row.id);});
    publish();return result;
  }
  function recover(){
    tx(()=>{
      for(const {project_id:id} of all('SELECT DISTINCT project_id FROM creative_links'))seedSceneKeys(id,read(id));
      for(const {id} of all("SELECT id FROM creative_jobs WHERE state='running'")){
        const detail='The server stopped while this job was running. The saved plan was kept. Check provider usage before manually retrying.';
        run("UPDATE creative_jobs SET state='interrupted',stage='Interrupted',detail=?,updated=? WHERE id=?",detail,now(),id);
        notice(id,'Creative job interrupted',detail);
      }
    });
  }
  return {confirmScenePlans,runReview,reviewRoute,responseHistory,responseDetail,responseRetention,stats,read,catalog,verifyOpenRouterKey,signIn,saveRoutes,initialize,saveConfig,saveDraft,timingRepair,speechRebalance,restoreReceipts,productionRepair,scopedProductionRepair,generate,approve,approveScript,unlockScript,confirmScenePlan,unlock,restore,recover,retry,recoverRejected,previewRejected,
    clearLimit(provider){if(!providers.includes(provider))throw error(400,'Unknown provider.');run('DELETE FROM creative_limits WHERE provider=?',provider);publish();},
    mark(id){for(const table of ['creative_notices','timing_notices'])if(id)run('UPDATE '+table+' SET seen=1 WHERE id=?',id);else run('UPDATE '+table+' SET seen=1');},
    cancel(job){const s=active.get(job);if(!s)return false;s.controller.abort();return true;},
    async close(){const jobs=[...active.values()];for(const s of jobs)s.controller.abort();await Promise.allSettled(jobs.map(s=>s.promise));},
  };
}
