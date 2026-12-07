// Read-only local diagnostic. No provider, ComfyUI or settings access.
import {DatabaseSync} from 'node:sqlite';
import {resolve,join} from 'node:path';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const parse=value=>{try{return JSON.parse(value);}catch{return null;}};
const pick=(value,keys)=>Object.fromEntries(keys.map(key=>[key,value?.[key]??null]));
const list=value=>Array.isArray(value)?value:[];
const recipeFields=['positive','negative','model','checkpoint','requestedCheckpoint','actualCheckpoint','renderingStyle','visualTheme','method','seed','steps','cfg','sampler','scheduler','denoise','width','height','fullFrame','sequenceKey','frameBaseKey','dependency','compiler'];
const imageRef=value=>value?{...pick(value,['asset','libraryId','version','weight','styleOnly','adapter','clip','provisional','mask']),styleReference:value.styleReference?pick(value.styleReference,['asset','libraryId','weight']):null}:null;
const safeRecipe=value=>value?{...pick(value,recipeFields),reference:imageRef(value.reference),source:imageRef(value.source),pose:value.pose?pick(value.pose,['asset','model','strength','detect']):null,
  referenceSelection:value.referenceSelection?{...pick(value.referenceSelection,['selectedId','limitation']),references:list(value.referenceSelection.references).map(r=>pick(r,['id','name','kind','selected','reason']))}:null,
  visualContext:value.visualContext?{...pick(value.visualContext,['framing','state']),identities:list(value.visualContext.identities).map(r=>pick(r,['name','kind','referenceIds']))}:null}:null;
function taskRecipe(request,index){
  if(!Number.isSafeInteger(index)||index<0||!Array.isArray(request?.items))return null;
  for(const item of request.items){
    if(!Number.isSafeInteger(item?.count)||item.count<1||item.count>1000)return null;
    if(index<item.count)return {...safeRecipe(item),candidateIndex:index};
    index-=item.count;
  }
  return null;
}
/** Project-scoped persisted evidence; not reconstructed dispatch or pixel assessment. */
export function collectVisualEvidence(db,selector,{limit=1000}={}){
  if(typeof selector!=='string'||!selector.trim())throw Error('Specify one exact project ID or title.');
  if(!Number.isSafeInteger(limit)||limit<1||limit>1000)throw Error('Choose a result limit from 1 to 1000.');
  const projects=db.prepare('SELECT id,title,format FROM projects WHERE id=? OR title=? ORDER BY id LIMIT 2').all(selector,selector);
  if(projects.length!==1)throw Error(projects.length?'Project title is ambiguous; use the exact project ID.':'Project not found.');
  const project=projects[0];
  const row=db.prepare('SELECT draft,version,approved FROM creative_plans WHERE project_id=?').get(project.id);
  const draft=parse(row?.draft);
  const shots=list(draft?.scenes).flatMap(scene=>list(scene.production?.shots).map(shot=>({
    sceneId:scene.production.id,sceneTitle:scene.title,environment:scene.environment,shotId:shot.id,shotTitle:shot.title,seconds:shot.seconds,
    ...pick(shot,['description','composition','shot','camera','fields','characterIds','objectIds']),
    sequences:list(shot.sequences).map(s=>({...pick(s,['id','name','kind','fullFrame','subjectId','method','description','action','positive','negative','perspective','continuity','start','end','poses','frameHint']),actions:list(s.actions).map(a=>pick(a,['id','subjectId','name','description','timing','visualStates']))}))
  })));
  const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));
  let rows=[],total=0;
  if(tables.has('imagegen_results')){
    total=db.prepare('SELECT COUNT(*) n FROM imagegen_results WHERE project_id=?').get(project.id).n;
    const joins=tables.has('imagegen_jobs')&&tables.has('imagegen_image_tasks');
    rows=db.prepare(joins?
      'SELECT r.id,r.scene_id,r.state,r.created,r.job_id,r.meta,t.task_index,j.request FROM imagegen_results r LEFT JOIN imagegen_image_tasks t ON t.job_id=r.job_id AND t.result_id=r.id LEFT JOIN imagegen_jobs j ON j.job_id=r.job_id WHERE r.project_id=? ORDER BY r.created DESC,r.id LIMIT ?':
      'SELECT id,scene_id,state,created,job_id,meta,NULL task_index,NULL request FROM imagegen_results WHERE project_id=? ORDER BY created DESC,id LIMIT ?').all(project.id,limit);
  }
  const results=rows.map(r=>{
    const meta=parse(r.meta),request=parse(r.request);
    return {id:r.id,sceneId:r.scene_id,state:r.state,created:r.created,jobId:r.job_id,taskIndex:r.task_index,
      recordedJobRecipe:taskRecipe(request,r.task_index),recordedResult:meta?{...safeRecipe(meta),promptId:meta.promptId??null,compositionReference:meta.compositionReference?pick(meta.compositionReference,['asset','kind']):null,inspection:meta.inspection?pick(meta.inspection,['blocking','warnings','unverified']):null}:null,
      dispatchedWorkflow:meta?.dispatchedWorkflow??null,
      workflowEvidence:meta?.dispatchedWorkflow?'recorded-result-metadata':'unavailable; do not reconstruct as observed'};
  });
  return {schemaVersion:1,project,plan:{version:row?.version??null,approved:row?.approved??null,shots},resultCount:total,reportedCount:results.length,truncated:total>results.length,results,
    limitations:['Current saved plan may differ from the generation-time plan.','Recorded job recipe and result metadata are distinct; raw dispatched graph is unknown unless explicitly persisted.','This report does not assess artistic quality, inspect pixels or contact ComfyUI.','Contains project artwork prompts and local asset IDs; keep private unless intentionally shared.']};
}
export function readVisualEvidence(file,selector,options){
  const db=new DatabaseSync(file,{readOnly:true});
  try{db.exec('PRAGMA query_only=ON; BEGIN;');return collectVisualEvidence(db,selector,options);}
  finally{db.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const [selector,file]=process.argv.slice(2);
    const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
    const database=resolve(file??join(process.env.WANDERER_DATA_DIR??join(root,'workspace'),'wanderer.sqlite'));
    if(!existsSync(database))throw Error('Database not found. Supply the actual workspace database path as the second argument.');
    console.log(JSON.stringify(readVisualEvidence(database,selector),null,2));
  }catch(error){console.error(error.message);process.exitCode=1;}
}
