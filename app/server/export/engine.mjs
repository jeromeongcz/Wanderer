import { randomUUID, createHash } from 'node:crypto';
import { mkdir,mkdtemp,readdir,rename,rm,stat,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CreativeError } from '../creative/providers.mjs';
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

export async function createExporter({store,dir,media,publish,motion,sound,creative,timeline,renderer=renderNative}){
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
    CREATE TABLE IF NOT EXISTS export_notices(
      id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES export_jobs(id),title TEXT NOT NULL,detail TEXT NOT NULL,
      created INTEGER NOT NULL,seen INTEGER NOT NULL DEFAULT 0);
  `);
  const active=new Map();
  const note=(job,title,detail)=>run('INSERT INTO export_notices VALUES (?,?,?,?,?,0)',randomUUID(),job,title,detail,Date.now());
  const baseAsset=id=>id?get('SELECT id,mime FROM assets WHERE id=?',id):null;
  const exportRow=id=>get('SELECT * FROM export_jobs WHERE id=?',id);
  function snapshot(id,opts){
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
        AND l.role IN ('Foreground layer','Character') ORDER BY e.rowid`,scene.id)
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
    const fingerprint=createHash('sha256').update(JSON.stringify(['export-v1',manifest])).digest('hex');
    const cached=get("SELECT id,result FROM export_jobs WHERE project_id=? AND fingerprint=? AND state='completed' ORDER BY created DESC LIMIT 1",id,fingerprint);
    if(cached&&await stat(join(output,cached.id+'.mp4')).catch(()=>null)){
      run('UPDATE export_jobs SET result=? WHERE id=?',JSON.stringify({...parse(cached.result),timelineVersion}),cached.id);
      publish();return {id:cached.id,reused:true};
    }
    if(get("SELECT id FROM export_jobs WHERE state='running'"))throw err(409,'A native export is already running.');
    const job=randomUUID(),controller=new AbortController(),now=Date.now();
    run('INSERT INTO export_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',job,id,'running','Preparing export',JSON.stringify(opts),
      fingerprint,null,null,now,now,null,null);
    const task={controller,promise:null};
    active.set(job,task);publish();
    task.promise=(async()=>{
      let lease,finished=false,checkpoint=0,lastStage='';
      const final=join(output,job+'.mp4'),subtitle=join(output,job+'.srt');
      function progress(stage,done=null,total=null){
        const at=Date.now();
        if(stage===lastStage&&at-checkpoint<200&&done!==total)return;
        checkpoint=at;lastStage=stage;
        run('UPDATE export_jobs SET stage=?,done=?,total=?,updated=? WHERE id=?',stage,done,total,at,job);publish();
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
        const result={width:r.width,height:r.height,seconds:r.seconds,frames:r.frames,audio:r.audio,srt:!!r.srt,bytes:size,timelineVersion};
        tx(()=>{
          run("UPDATE export_jobs SET state='completed',stage='Export ready',done=?,total=?,result=?,updated=? WHERE id=?",
            r.frames,r.frames,JSON.stringify(result),Date.now(),job);
          note(job,'Export ready','Your native MP4 passed full media decoding.');
        });
        finished=true;
      }catch(e){
        const cancelled=controller.signal.aborted;
        const detail=cancelled?'Export cancelled. Prior exports were kept.':e instanceof CreativeError?e.message:'Native export failed. Prior exports were kept.';
        tx(()=>{
          run('UPDATE export_jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',cancelled?'cancelled':'failed',cancelled?'Cancelled':'Export failed',detail,Date.now(),job);
          note(job,cancelled?'Export cancelled':'Export failed',detail);
        });
      }finally{
        if(!finished){await rm(final,{force:true}).catch(()=>{});await rm(subtitle,{force:true}).catch(()=>{});}
        if(lease)await rm(lease,{recursive:true,force:true}).catch(()=>{});
        active.delete(job);publish();
      }
    })();
    return {id:job,reused:false};
  }
  function stats(){
    const items=all('SELECT * FROM export_jobs ORDER BY created DESC LIMIT 150').map(j=>({...j,options:parse(j.options),result:parse(j.result)}));
    return {
      items,
      jobs:items.map(j=>({...j,scene_id:null,name:j.options.sceneId?'Native scene export':'Native project export',localArtwork:true})),
      notices:all('SELECT * FROM export_notices ORDER BY created DESC LIMIT 100'),
      unread:get('SELECT COUNT(*) AS count FROM export_notices WHERE seen=0').count,
    };
  }
  async function recover(){
    tx(()=>{
      for(const {id} of all("SELECT id FROM export_jobs WHERE state='running'")){
        const detail='The server stopped during the native render. Prior exports were kept. Start a new export explicitly.';
        run("UPDATE export_jobs SET state='interrupted',stage='Interrupted',detail=?,updated=? WHERE id=?",detail,Date.now(),id);
        note(id,'Export interrupted',detail);
      }
    });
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
  return {stats,start,recover,file,
    mark(id){if(id)run('UPDATE export_notices SET seen=1 WHERE id=?',id);else run('UPDATE export_notices SET seen=1');},
    cancel(id){const t=active.get(id);if(!t)return false;t.controller.abort();return true;},
    async close(){const list=[...active.values()];for(const t of list)t.controller.abort();await Promise.allSettled(list.map(t=>t.promise));}};
}
