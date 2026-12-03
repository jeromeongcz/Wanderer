import { randomUUID, createHash } from 'node:crypto';
import { mkdir,mkdtemp,readdir,rename,rm,stat,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CreativeError } from '../creative/providers.mjs';
import {defaultExport} from '../../shared/export.ts';
import { motionDefault } from '../../shared/motion.ts';
import { renderNative } from './native.mjs';

const err=(status,message)=>new CreativeError(status,message);
const valid=(value,choices)=>choices.includes(value);
export function optionsInput(raw){
  if(!raw||!valid(raw.resolution,['720p','1080p'])||!valid(raw.fps,[24,30])||
    !valid(raw.quality,['draft','looks','delivery'])||!valid(raw.captions,['off','embedded','srt'])||
    !valid(raw.transition,['Cut','Dip to black'])||
    !(raw.sceneId===null||(typeof raw.sceneId==='string'&&/^[0-9a-f-]{36}$/.test(raw.sceneId))))
    throw err(400,'Choose a valid export size, frame rate, quality, caption mode and scene.');
  return {resolution:raw.resolution,fps:raw.fps,quality:raw.quality,captions:raw.captions,
    transition:raw.transition,sceneId:raw.sceneId};
}
const parse=(x)=>x?JSON.parse(x):null;

export async function createExporter({store,dir,media,publish,motion,sound,creative,timeline,sequences=null,renderer=renderNative,lock=null}){
  const {get,all,run,tx}=store;
  const output=join(dir,'exports'),working=join(dir,'native-render');
  await mkdir(output,{recursive:true,mode:0o700});
  await mkdir(working,{recursive:true,mode:0o700});
  store.exec(`
    CREATE TABLE IF NOT EXISTS export_jobs(
      id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),state TEXT NOT NULL,stage TEXT NOT NULL,
      options TEXT NOT NULL,fingerprint TEXT NOT NULL,done INTEGER,total INTEGER,
      created INTEGER NOT NULL,updated INTEGER NOT NULL,detail TEXT,result TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS one_export_job ON export_jobs(state) WHERE state='running';
    CREATE TABLE IF NOT EXISTS export_plans(
      job_id TEXT PRIMARY KEY REFERENCES export_jobs(id), manifest TEXT NOT NULL,
      timeline_version INTEGER NOT NULL, priority INTEGER NOT NULL DEFAULT 0,
      parent_id TEXT REFERENCES export_jobs(id)
    );
    CREATE TABLE IF NOT EXISTS export_notices(
      id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES export_jobs(id),title TEXT NOT NULL,detail TEXT NOT NULL,
      created INTEGER NOT NULL,seen INTEGER NOT NULL DEFAULT 0);
  `);
  const active=new Map();
  let closing=false;
  const note=(job,title,detail)=>run('INSERT INTO export_notices VALUES (?,?,?,?,?,0)',randomUUID(),job,title,detail,Date.now());
  const baseAsset=id=>id?get('SELECT id,mime FROM assets WHERE id=?',id):null;
  const exportRow=id=>get('SELECT * FROM export_jobs WHERE id=?',id);
  function snapshot(id,opts){
    if(sequences?.has(id))return sequences.exportSnapshot(id,opts);
    const project=get('SELECT id,format FROM projects WHERE id=?',id);
    if(!project)throw err(404,'Project not found.');
    const allScenes=timeline.selected(id);
    const selected=opts.sceneId?allScenes.filter(s=>s.id===opts.sceneId):allScenes;
    if(!selected.length||selected.length>40)throw err(422,'Select a project with 1–40 scenes.');
    const plan=creative.read(id);
    const shots=plan.approved?plan.draft?.scenes:[];
    const scenes=selected.map(scene=>{
      const asset=baseAsset(scene.asset_id), m=motion.read(scene.id), video=asset?.mime.startsWith('video/');
      if(m.stale&&!video)throw err(409,`Review the scene’s motion again before exporting: ${scene.title}`);
      const applied=m.approved&&!video?m.spec:{...motionDefault,camera:'Locked',tracks:[]};
      if(!asset&&!applied.tracks.length)throw err(422,`Add a picture, a clip or approved motion for ${scene.title} before export.`);
      const link=get('SELECT position FROM creative_links WHERE scene_id=?',scene.id);
      const planned=link?shots?.[link.position]?.seconds:null;
      const fixedLength=scene.duration!==null||!!planned||(!video&&!!m.approved);
      const seconds=scene.duration??planned??(!video&&m.approved?m.spec.seconds:4);
      const layers=video?[]:all(`SELECT l.id,l.role,a.id AS asset_id,a.mime FROM artwork_layers e JOIN library_entries l ON e.item_id=l.id
        JOIN assets a ON a.id=l.asset_id WHERE e.scene_id=? AND l.approved IS NOT NULL AND a.mime LIKE 'image/%'
        AND l.role IN ('Foreground layer','Character','Object') ORDER BY e.rowid`,scene.id)
        .map(l=>({id:l.id,role:l.role,asset:{id:l.asset_id,mime:l.mime}}));
      const soundData=sound.read(scene.id);
      const tracks=soundData.tracks.map(t=>({...t,asset:baseAsset(t.asset_id)}));
      return {id:scene.id,asset,layers,seconds,fixedLength,mediaStart:video?scene.trim_in:0,motion:applied,sound:{spec:soundData.spec,tracks}};
    });
    return {format:project.format,options:opts,scenes};
  }
  async function start(id,optsValue){
    const opts=optionsInput(optsValue);
    const manifest=snapshot(id,opts);
    const timelineVersion=timeline.read(id).version;
    const fingerprint=createHash('sha256').update(JSON.stringify(['export-v2',manifest])).digest('hex');
    const cached=get("SELECT id,result FROM export_jobs WHERE project_id=? AND fingerprint=? AND state='completed' ORDER BY created DESC LIMIT 1",id,fingerprint);
    if(cached&&await stat(join(output,cached.id+'.mp4')).catch(()=>null)){
      run('UPDATE export_jobs SET result=? WHERE id=?',JSON.stringify({...parse(cached.result),timelineVersion}),cached.id);
      publish();return {id:cached.id,reused:true};
    }
    return enqueue(id,manifest,timelineVersion,fingerprint);
  }
  function enqueue(id,manifest,timelineVersion,fingerprint,parent=null,priority=0){
    const duplicate=get("SELECT id FROM export_jobs WHERE project_id=? AND fingerprint=? AND state IN ('running','queued','paused')",id,fingerprint);
    if(duplicate)throw err(409,'An identical export is already in the queue.');
    if(get("SELECT COUNT(*) AS count FROM export_jobs WHERE state IN ('queued','paused','running')").count>=20)
      throw err(409,'The native export queue is full (20 jobs).');
    const job=randomUUID(),now=Date.now();
    tx(()=>{
      run('INSERT INTO export_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',job,id,'queued','Queued for native export',
        JSON.stringify(manifest.options),fingerprint,null,null,now,now,null,null);
      run('INSERT INTO export_plans VALUES (?,?,?,?,?)',job,JSON.stringify(manifest),timelineVersion,priority,parent);
    });
    publish();kick();
    return {id:job,reused:false};
  }
  function kick(){
    if(closing||active.size||get("SELECT id FROM export_jobs WHERE state='running'"))return;
    const row=get(`SELECT j.id,j.project_id,p.manifest,p.timeline_version FROM export_jobs j JOIN export_plans p ON p.job_id=j.id
      WHERE j.state='queued' ORDER BY p.priority DESC,j.created,j.rowid LIMIT 1`);
    if(!row)return;
    const job=row.id,timelineVersion=row.timeline_version;
    let manifest,currentVersion;
    try{
      manifest=parse(row.manifest);
      optionsInput(manifest?.options);
      if(!Array.isArray(manifest.scenes)||!manifest.scenes.length)throw err(409,'Saved export has no scenes.');
      if(manifest.sequenceVersion)currentVersion=sequences?.exportVersion(row.project_id,manifest.options.sceneId,manifest.options);
    }catch{
      const detail='This saved export or its production plan could not be read. Start a new export from the project. Other jobs are not affected.';
      tx(()=>{
        run("UPDATE export_jobs SET state='failed',stage='Unreadable saved export',detail=?,updated=? WHERE id=?",detail,Date.now(),job);
        note(job,'Unreadable saved export',detail);
      });
      publish();queueMicrotask(kick);return;
    }
    if(manifest.sequenceVersion&&manifest.sequenceVersion!==currentVersion){
      const detail='Sequence approvals changed before this render started. Review the affected shots and start a new export.';
      tx(()=>{
        run("UPDATE export_jobs SET state='failed',stage='Outdated sequence export',detail=?,updated=? WHERE id=?",detail,Date.now(),job);
        note(job,'Outdated sequence export',detail);
      });
      publish();queueMicrotask(kick);return;
    }
    // A ComfyUI image generation holds the shared heavy-job lock; the export stays queued until it finishes.
    if(lock&&!lock.acquire('export',row.id))return;
    const controller=new AbortController();
    run("UPDATE export_jobs SET state='running',stage='Preparing export',updated=? WHERE id=?",Date.now(),job);
    const task={controller,promise:null};
    active.set(job,task);publish();
    task.promise=(async()=>{
      let lease,finished=false,checkpoint=0,lastStage='';
      const final=join(output,job+'.mp4'),subtitle=join(output,job+'.srt');
      function progress(stage,done=null,total=null){
        const at=Date.now();
        if(stage===lastStage&&at-checkpoint<200&&done!==total)return;
        checkpoint=at;lastStage=stage;
        run('UPDATE export_jobs SET stage=?,done=?,total=?,updated=? WHERE id=?',stage,done,total,at,job);lock?.beat(job);publish();
      }
      try{
        lease=await mkdtemp(join(working,job+'-'));
        const r=await renderer(manifest,{dir:lease,media,signal:controller.signal,progress});
        controller.signal.throwIfAborted();
        progress('Writing verified export');
        await rename(r.destination,final);
        if(r.srt)await writeFile(subtitle,r.srt,{mode:0o600,flag:'wx'});
        controller.signal.throwIfAborted();
        const {size}=await stat(final);
        const result={width:r.width,height:r.height,seconds:r.seconds,frames:r.frames,audio:r.audio,srt:!!r.srt,bytes:size,timelineVersion,sequenceVersion:manifest.sequenceVersion??null,quality:r.quality??null};
        tx(()=>{
          run("UPDATE export_jobs SET state='completed',stage='Export ready',done=?,total=?,result=?,updated=? WHERE id=?",
            r.frames,r.frames,JSON.stringify(result),Date.now(),job);
          note(job,'Export ready','Your native MP4 passed full media decoding.');
        });
        finished=true;
      }catch(e){
        const stopped=controller.signal.aborted;
        const state=stopped?(closing?'interrupted':'cancelled'):'failed';
        const title=state==='interrupted'?'Export interrupted':state==='cancelled'?'Export cancelled':'Export failed';
        const detail=state==='interrupted'?'Wanderer closed during export. Retry this saved job to render again.':
          state==='cancelled'?'Export cancelled. Prior exports were kept.':e instanceof CreativeError?e.message:'Native export failed. Prior exports were kept.';
        tx(()=>{
          run('UPDATE export_jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',state,title,detail,Date.now(),job);
          note(job,title,detail);
        });
      }finally{
        if(!finished){await rm(final,{force:true}).catch(()=>{});await rm(subtitle,{force:true}).catch(()=>{});}
        if(lease)await rm(lease,{recursive:true,force:true}).catch(()=>{});
        lock?.release(job);active.delete(job);publish();kick();
      }
    })();
  }
  async function handle(id,action){
    const row=exportRow(id);
    const plan=get('SELECT * FROM export_plans WHERE job_id=?',id);
    if(!row||!plan)throw err(404,'Saved native job not found.');
    if(action==='retry'){
      if(!['failed','interrupted','cancelled'].includes(row.state))throw err(409,'Only unsuccessful exports can be retried.');
      let saved;
      try{saved=parse(plan.manifest);optionsInput(saved?.options);if(!Array.isArray(saved.scenes)||!saved.scenes.length)throw Error();}
      catch{throw err(409,'The saved export cannot be retried. Start a new export from the project.');}
      if(saved.scenes.some(s=>s.sequence)){
        const now=snapshot(row.project_id,parse(row.options));
        if(JSON.stringify(now)!==JSON.stringify(saved))throw err(409,'The approved sequence versions changed. Start a new export.');
      }
      const completed=get("SELECT id FROM export_jobs WHERE project_id=? AND fingerprint=? AND state='completed'",row.project_id,row.fingerprint);
      if(completed&&await stat(join(output,completed.id+'.mp4')).catch(()=>null))return {id:completed.id,reused:true};
      return enqueue(row.project_id,parse(plan.manifest),plan.timeline_version,row.fingerprint,id,plan.priority);
    }
    if(action==='pause'&&row.state==='queued')
      run("UPDATE export_jobs SET state='paused',stage='Paused before render',updated=? WHERE id=?",Date.now(),id);
    else if(action==='resume'&&row.state==='paused')
      run("UPDATE export_jobs SET state='queued',stage='Queued for native export',updated=? WHERE id=?",Date.now(),id);
    else if(action==='priority'&&['queued','paused'].includes(row.state))
      run('UPDATE export_plans SET priority=(priority+1)%4 WHERE job_id=?',id);
    else throw err(409,'This control is not supported for the current job state.');
    publish();kick();return {id};
  }
  function stats(){
    const items=all(`SELECT j.*,p.priority,p.parent_id,(p.job_id IS NOT NULL) AS saved_plan
      FROM export_jobs j LEFT JOIN export_plans p ON p.job_id=j.id ORDER BY j.created DESC,j.rowid DESC LIMIT 150`)
      .map(j=>{
        let options=defaultExport,result=null,metadataReadable=true;
        try{options=optionsInput(parse(j.options));result=parse(j.result);}
        catch{metadataReadable=false;}
        if(!metadataReadable)return {...j,options,result:null,sequenceStale:true,
          detail:'Saved export settings are unreadable. Start a new export from the project.'};
        let sequenceStale=false;
        if(result)try{
          const sequenceProject=sequences?.has(j.project_id);
          sequenceStale=!!((sequenceProject||result.sequenceVersion)&&
            (!sequenceProject||!result.sequenceVersion||result.sequenceVersion!==sequences.exportVersion(j.project_id,options.sceneId,options)));
        }catch{sequenceStale=true;}
        return {...j,options,result,sequenceStale};
      });
    return {
      items,
      jobs:items.map(j=>({...j,scene_id:null,name:j.options.sceneId?'Native scene export':'Native project export',localArtwork:true,nativeExport:true})),
      notices:all('SELECT * FROM export_notices ORDER BY created DESC LIMIT 100'),
      unread:get('SELECT COUNT(*) AS count FROM export_notices WHERE seen=0').count,
    };
  }
  async function recover(){
    lock?.releaseKind('export');
    tx(()=>{
      for(const {id} of all("SELECT id FROM export_jobs WHERE state='running'")){
        const detail='The server stopped during the native render. Prior exports were kept. Start a new export explicitly.';
        run("UPDATE export_jobs SET state='interrupted',stage='Interrupted',detail=?,updated=? WHERE id=?",detail,Date.now(),id);
        note(id,'Export interrupted',detail);
      }
    });
    // A restart never quietly relaunches a saved export. Intake resumes explicitly.
    run("UPDATE export_jobs SET state='paused',stage='Paused after restart',updated=? WHERE state='queued'",Date.now());
    for(const name of await readdir(working))if(/^[0-9a-f-]{36}-[A-Za-z0-9]{6}$/.test(name))await rm(join(working,name),{recursive:true,force:true});
    for(const name of await readdir(output)){
      const parsed=/^([0-9a-f-]{36})\.(mp4|srt)$/.exec(name);
      if(parsed&&exportRow(parsed[1])?.state!=='completed')await rm(join(output,name),{force:true});
    }
  }
  function file(id,ext){
    const row=exportRow(id);
    if(row?.state!=='completed'||(ext==='srt'&&!parse(row.result)?.srt))throw err(404,'Export file not found.');
    return join(output,id+'.'+ext);
  }
  return {stats,start,recover,file,handle,kick,
    mark(id){if(id)run('UPDATE export_notices SET seen=1 WHERE id=?',id);else run('UPDATE export_notices SET seen=1');},
    cancel(id){
      const t=active.get(id);
      if(t){t.controller.abort();return true;}
      const row=exportRow(id);
      if(!row||!['queued','paused'].includes(row.state))return false;
      tx(()=>{
        run("UPDATE export_jobs SET state='cancelled',stage='Cancelled before render',updated=? WHERE id=?",Date.now(),id);
        note(id,'Export cancelled','The queued render never started.');
      });
      publish();kick();return true;
    },
    async close(){closing=true;const list=[...active.values()];for(const t of list)t.controller.abort();await Promise.allSettled(list.map(t=>t.promise));}};
}
