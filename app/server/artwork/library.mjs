import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { link, open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { CreativeError } from '../creative/providers.mjs';
import { refineImage, refinementInput } from './refine.mjs';
import { presets } from './raster.mjs';

const err=(status,message)=>new CreativeError(status,message);
const pngWorker=new URL('./raster.mjs',import.meta.url);
const roles=['Background','Character','Object','Foreground layer','Reference sheet','Expression sheet','Action sheet','Motion clip','Other'];
const sizes={'16:9':[960,540],'9:16':[540,960],'1:1':[720,720]};
const plain=(v,max,field)=>{
  if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x1f]/.test(v))throw err(400,'Enter '+field+'.');
  return v.trim();
};
function encode(config,signal){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(pngWorker,{workerData:config,execArgv:[]});
    const abort=()=>{void worker.terminate();reject(err(409,'Cancelled.'));};
    signal.addEventListener('abort',abort,{once:true});
    if(signal.aborted)abort();
    worker.once('message',bytes=>{signal.removeEventListener('abort',abort);resolve(Buffer.from(bytes));});
    worker.once('error',cause=>{signal.removeEventListener('abort',abort);reject(cause);});
    worker.once('exit',code=>{signal.removeEventListener('abort',abort);if(code!==0)reject(err(500,'Local raster worker stopped.'));});
  });
}

export function createArtwork({store,media,publish}){
  const {get,all,run,tx}=store;
  store.exec(`
    CREATE TABLE IF NOT EXISTS library_entries(
      id TEXT PRIMARY KEY, asset_id TEXT NOT NULL REFERENCES assets(id),
      digest TEXT NOT NULL, role TEXT NOT NULL, title TEXT NOT NULL,
      license TEXT NOT NULL, tags TEXT NOT NULL, approved INTEGER, parent_id TEXT REFERENCES library_entries(id),
      created INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS library_duplicate ON library_entries(digest,role);
    CREATE TABLE IF NOT EXISTS artwork_layers(
      scene_id TEXT NOT NULL REFERENCES scenes(id), item_id TEXT NOT NULL REFERENCES library_entries(id),
      PRIMARY KEY(scene_id,item_id)
    );
    CREATE TABLE IF NOT EXISTS artwork_job_meta(job_id TEXT PRIMARY KEY REFERENCES jobs(id));
    CREATE TABLE IF NOT EXISTS artwork_renders(
      scene_id TEXT NOT NULL REFERENCES scenes(id), cache_key TEXT NOT NULL,
      asset_id TEXT NOT NULL REFERENCES assets(id), PRIMARY KEY(scene_id,cache_key)
    );
  `);
  const active=new Map();
  const row=(table,id)=>get(`SELECT * FROM ${table} WHERE id=?`,id); // table names are constant call sites
  const asset=(id)=>{
    const a=row('assets',id);
    if(!a)throw err(404,'Media asset not found.');return a;
  };
  const scene=(id)=>{
    const s=row('scenes',id);
    if(!s)throw err(404,'Scene not found.');return s;
  };
  const entry=(id)=>{
    const item=row('library_entries',id);
    if(!item)throw err(404,'Library entry not found.');return item;
  };
  const layers=()=>all('SELECT scene_id,item_id FROM artwork_layers ORDER BY rowid');
  const jobIds=()=>new Set(all('SELECT job_id FROM artwork_job_meta').map(x=>x.job_id));
  const list=()=> all(`SELECT l.*,a.mime,a.bytes FROM library_entries l JOIN assets a ON a.id=l.asset_id
    ORDER BY l.created DESC`).map(item=>({...item,tags:JSON.parse(item.tags)}));
  async function promote(id,b){
    const origin=asset(id);
    const title=plain(b.title,100,'asset title'),role=plain(b.role,50,'asset role'),license=plain(b.license,200,'rights or license');
    if(!roles.includes(role))throw err(400,'Choose an asset role.');
    if(!Array.isArray(b.tags)||b.tags.length>12)throw err(400,'Use at most 12 tags.');
    const tags=[...new Set(b.tags.map(t=>plain(t,30,'tag').toLowerCase()))];
    if(b.parent&&entry(b.parent).role!==role)throw err(409,'A new version must match the library role.');
    const hash=createHash('sha256');
    for await(const part of createReadStream(join(media,origin.id)))hash.update(part);
    const digest=hash.digest('hex');
    const old=get('SELECT id FROM library_entries WHERE digest=? AND role=?',digest,role);
    if(old)return {id:old.id,reused:true};
    const key=randomUUID();
    run('INSERT INTO library_entries VALUES (?,?,?,?,?,?,?,?,?,?)',key,id,digest,role,title,license,JSON.stringify(tags),null,b.parent??null,Date.now());
    publish();return {id:key,reused:false};
  }
  function approve(id){
    const current=entry(id);
    if(!current.approved)run('UPDATE library_entries SET approved=? WHERE id=?',Date.now(),id);
    publish();return {id};
  }
  function notice(id,title,detail) {
    run('INSERT INTO notices VALUES (?,?,?,?,?,0)',randomUUID(),id,title,detail,Date.now());
  }
  function work(s,name,stage,execute){
    if(get("SELECT id FROM jobs WHERE scene_id=? AND state='running'",s.id))throw err(409,'This scene already has an active media job.');
    const id=randomUUID(),controller=new AbortController();
    tx(()=>{
      run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)',id,s.id,name,'running',stage,null,null,Date.now(),Date.now(),null);
      run('INSERT INTO artwork_job_meta VALUES (?)',id);
    });
    const task={controller,promise:null};active.set(id,task);publish();
    task.promise=(async()=>{
      let file,staged,completed=false;
      try{
        const result=await execute(controller.signal);
        controller.signal.throwIfAborted();
        const key=randomUUID();file=join(media,key);
        run("UPDATE jobs SET stage='Saving scene asset',updated=? WHERE id=?",Date.now(),id);publish();
        if(result.from)await link(join(media,result.from),file);
        else{
          staged=file+'.part';
          const fd=await open(staged,'wx',0o600);
          try{await fd.writeFile(result.bytes);await fd.sync();}finally{await fd.close();}
          await rename(staged,file);
        }
        controller.signal.throwIfAborted();
        tx(()=>{
          const n=Date.now();
          run('INSERT INTO assets VALUES (?,?,?,?,?,?)',key,s.id,result.name,result.mime,result.size,n);
          if(result.libraryParent){
            const parent=entry(result.libraryParent);
            const hash=createHash('sha256').update(result.bytes).digest('hex');
            if(!get('SELECT id FROM library_entries WHERE digest=? AND role=?',hash,parent.role)){
              run('INSERT INTO library_entries VALUES (?,?,?,?,?,?,?,?,?,?)',randomUUID(),key,hash,parent.role,result.title,parent.license,parent.tags,null,parent.id,n);
            }
          }else run('UPDATE scenes SET asset_id=? WHERE id=?',key,s.id);
          run('UPDATE projects SET updated=? WHERE id=?',n,s.project_id);
          if(result.cacheKey)run('INSERT OR REPLACE INTO artwork_renders VALUES (?,?,?)',s.id,result.cacheKey,key);
          run("UPDATE jobs SET state='completed',stage='Saved',updated=? WHERE id=?",n,id);
          notice(id,'Scene asset ready',result.name+' is saved in '+s.title+'.');
        });
        completed=true;
      }catch(e){
        const state=controller.signal.aborted?'cancelled':'failed';
        const detail=state==='cancelled'?'Cancelled. The prior scene asset was kept.':e instanceof CreativeError?e.message:'Local artifact could not be saved. The prior scene asset was kept.';
        tx(()=>{
          run('UPDATE jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',state,state==='cancelled'?'Cancelled':'Asset not saved',detail,Date.now(),id);
          notice(id,'Artwork '+state,detail);
        });
      }finally{
        if(staged)await rm(staged,{force:true}).catch(()=>{});
        if(file&&!completed)await rm(file,{force:true}).catch(()=>{});
        active.delete(id);publish();
      }
    })();
    return {id};
  }
  function refine(sceneId,body){
    const s=scene(sceneId),item=entry(body.libraryId),origin=asset(item.asset_id);
    const meta=get('SELECT project_id,archived FROM visual_library_meta WHERE library_id=?',item.id);
    if(!origin.mime.startsWith('image/')||meta?.archived||meta?.project_id&&meta.project_id!==s.project_id)
      throw err(400,'Pick an active image library asset available in this project.');
    const opts=refinementInput(body);
    const title=plain(body.title??item.title.slice(0,88)+' edit',100,'new version title');
    return work(s,'Refine '+item.title,'Processing local image',async signal=>{
      const bytes=await refineImage(join(media,origin.id),opts,signal);
      return {mime:'image/png',name:title+'.png',title,bytes,size:bytes.length,libraryParent:item.id};
    });
  }
  function attach(sceneId,id){
    const s=scene(sceneId),v=entry(id);
    const meta=get('SELECT project_id,archived FROM visual_library_meta WHERE library_id=?',v.id);
    if(meta?.archived||meta?.project_id&&meta.project_id!==s.project_id)throw err(409,'This library asset is not active in this project.');
    if(!v.approved)throw err(409,'Approve the library asset before reusing it.');
    const a=asset(v.asset_id);
    if(['Character','Object','Foreground layer','Reference sheet','Expression sheet','Action sheet'].includes(v.role)){
      run('INSERT OR IGNORE INTO artwork_layers VALUES (?,?)',s.id,v.id);
      publish();return {reused:true,linked:true};
    }
    if(s.asset_id===a.id)return {reused:true};
    return work(s,'Reuse '+v.title,'Linking a library asset',async()=>({from:a.id,name:a.name,mime:a.mime,size:a.bytes}));
  }
  function generate(sceneId,b){
    const s=scene(sceneId),p=row('projects',s.project_id);
    if(!presets.includes(b.preset)||!Number.isSafeInteger(b.seed)||b.seed<0||b.seed>999_999)throw err(400,'Choose a preset and seed from 0 to 999999.');
    if(get("SELECT id FROM jobs WHERE scene_id=? AND state='running'",s.id))throw err(409,'This scene already has an active media job.');
    const [width,height]=sizes[p.format],cacheKey=`cpu-raster-v1:${b.preset}:${width}:${height}:${b.seed}`;
    const hit=get('SELECT asset_id FROM artwork_renders WHERE scene_id=? AND cache_key=?',s.id,cacheKey);
    if(hit){
      tx(()=>{
        run('UPDATE scenes SET asset_id=? WHERE id=?',hit.asset_id,s.id);
        run('UPDATE projects SET updated=? WHERE id=?',Date.now(),s.project_id);
      });
      publish();return {reused:true};
    }
    const used=get('SELECT count(*) AS count FROM artwork_renders r JOIN scenes s ON r.scene_id=s.id WHERE s.project_id=?',s.project_id).count;
    const inFlight=get("SELECT count(*) AS count FROM jobs j JOIN scenes s ON j.scene_id=s.id WHERE j.stage IN ('Drawing raster plate','Saving scene asset') AND j.state='running' AND s.project_id=?",s.project_id).count;
    if(used+inFlight>=24)throw err(429,'This project has reached the local artwork budget (24 unique procedural drafts). Existing drafts can still be reused.');
    return work(s,b.preset,'Drawing raster plate',async signal=>{
      const bytes=await encode({preset:b.preset,width,height,seed:b.seed},signal);
      return {bytes,mime:'image/png',name:`${b.preset} ${b.seed}.png`,size:bytes.length,cacheKey};
    });
  }
  function prompt(sceneId){
    const s=scene(sceneId),p=row('projects',s.project_id);
    const ref=get('SELECT position FROM creative_links WHERE scene_id=?',s.id);
    const plan=get('SELECT * FROM creative_plans WHERE project_id=? AND approved IS NOT NULL',s.project_id);
    const draft=plan&&JSON.parse(plan.draft);
    const shot=ref&&draft?.scenes[ref.position];
    const cast=shot?.characters.map(x=>draft.characters.find(c=>c.name===x)).filter(Boolean)??[];
    const setting=draft?.environments.find(e=>e.name===shot?.environment);
    return {text:[
      `Create a polished cinematic raster keyframe for “${p.title}”, scene “${s.title}”, aspect ratio ${p.format}.`,
      'Return an edge-to-edge PNG or JPG. Do not include typography, frames, watermarks, or an interface.',
      shot?`Story action: ${shot.beat}\nCamera: ${shot.shot}\nArt direction: ${shot.art}`:
        p.premise?`Project brief: ${p.premise.slice(0,1400)}`:'Use a clear subject, a distinct foreground, midground and background, and intentional framing.',
      setting?`Environment: ${setting.description}`:'',
      ...cast.map(c=>`Character ${c.name}: ${c.description}`),
      'Keep major subjects comfortably in frame and use consistent lighting. Import the returned picture in Wanderer.',
    ].filter(Boolean).join('\n\n')};
  }
  return {list,layers,jobIds,detach(sceneId,itemId){scene(sceneId);run('DELETE FROM artwork_layers WHERE scene_id=? AND item_id=?',sceneId,itemId);publish();return {};},promote,approve,attach,generate,prompt,refine,
    cancel(id){const task=active.get(id);if(!task)return false;task.controller.abort();return true;},
    async close(){const tasks=[...active.values()];for(const task of tasks)task.controller.abort();await Promise.allSettled(tasks.map(t=>t.promise));},
  };
}
