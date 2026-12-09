import {loadLocalEnvironment,readPort,readRemoteAccess,requestAccess} from './remote-access.mjs';
import {validatePng} from './imagegen/png.mjs';
import {hasTransparency} from './sequence/prepare.mjs';
import {parseTextLayer} from '../shared/text-layer.ts';
import {createSequenceProduction} from './sequence/production.mjs';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createStore } from './store.mjs';
import { createSeries } from './series.mjs';
import { createTimeline } from './timeline.mjs';
import { createExporter } from './export/engine.mjs';
import { createSound } from './audio/engine.mjs';
import { slots } from '../shared/sound.ts';
import { createMotion } from './motion.mjs';
import { createArtwork } from './artwork/library.mjs';
import { createCreative } from './creative/engine.mjs';
import { createPublish } from './publish.mjs';
import { createGates } from './gates.mjs';
import { createHeavyLock } from './heavy-lock.mjs';
import { createImageGen } from './imagegen/engine.mjs';
import { createRequirements } from './imagegen/requirements.mjs';
import { createProviders } from './creative/providers.mjs';
import { createArtworkReview } from './creative/artwork-review.mjs';
import { formats, kinds } from '../shared/model.ts';

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const idRoute = (base, tail = '') => new RegExp(`^/api/${base}/(${uuid})${tail}$`);
const MAX = 128 * 1024 * 1024;
const allowed = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'];
const mainDir = fileURLToPath(new URL('../../', import.meta.url));
const staticTypes = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};
class Fault extends Error { constructor(status, message) { super(message); this.status = status; } }
function required(value, limit, name) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\x00-\x1f]/.test(value))
    throw new Fault(400, `Enter a valid ${name} (1–${limit} characters).`);
  return value.trim();
}
function member(x, values, name) {
  if (!values.includes(x)) throw new Fault(400, `Choose a supported ${name}.`);
  return x;
}
function expect(row, name) {
  if (!row) throw new Fault(404, `${name} not found.`);
  return row;
}
async function jsonBody(req,max=16_384) {
  if (req.headers['content-type'] !== 'application/json') throw new Fault(415, 'Expected JSON.');
  if (Number(req.headers['content-length']) > max) {req.resume();throw new Fault(413, 'Request is too large.');}
  let bytes = 0;
  const chunks = [];
  // Hard limit before allocating the request body.
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > max) throw new Fault(413, 'Request is too large.');
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Fault(400, 'Invalid JSON.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Fault(400, 'Expected a JSON object.');
  return body;
}
function reply(res, status, value) {
  res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
  res.end(JSON.stringify(value));
}
function validSignature(header, mime) {
  return ({
    'image/jpeg': () => header.length>=3 && header[0]===255 && header[1]===216 && header[2]===255,
    'image/png': () => header.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
    'image/webp': () => header.subarray(0,4).toString()==='RIFF' && header.subarray(8,12).toString()==='WEBP',
    'video/mp4': () => header.subarray(4,8).toString()==='ftyp',
    'audio/wav': () => header.subarray(0,4).toString()==='RIFF' && header.subarray(8,12).toString()==='WAVE',
    'audio/mpeg': () => header.subarray(0,3).toString()==='ID3' || (header[0]===255&&(header[1]&224)===224),
    'video/webm': () => header.subarray(0,4).equals(Buffer.from([26,69,223,163])) && header.includes(Buffer.from('webm')),
  })[mime]?.() ?? false;
}

export async function start({port=4317, dir=join(mainDir,'workspace'), development=false, creativeAdapters, renderer, imagegenClient={}, remoteEnvironment=process.env} = {}) {
  const remoteAccess=readRemoteAccess(remoteEnvironment);
  const media = join(dir,'media');
  await mkdir(media, {recursive:true, mode:0o700});
  const store = createStore(join(dir,'wanderer.sqlite'));
  const { get, all, run, tx } = store;
  const streams = new Set();
  const uploads = new Map();
  const publish = () => {
    for (const res of streams) {
      if (res.writableLength > 65_536) res.end();
      else res.write('event: change\ndata: {}\n\n');
    }
  };
  const notice = (job, title, detail) => run('INSERT INTO notices VALUES (?,?,?,?,?,0)',
    randomUUID(),job,title,detail,Date.now());
  const series=createSeries({store,publish});
  // OpenRouter key: stored only on this server (0600, git-ignored workspace), never returned to the browser.
  const keyFile=join(dir,'openrouter.key');
  let savedKey=(await readFile(keyFile,'utf8').catch(()=>'')).trim();
  let changingOpenRouterKey=false;
  const openRouterKey=()=>savedKey||process.env.OPENROUTER_API_KEY||'';
  const creative=createCreative({store,publish,adapters:creativeAdapters??createProviders({getKey:openRouterKey}),seriesContext:series.contextForProject,backupRepair:async()=>{
    const backups=join(dir,'plan-repair-backups');
    await mkdir(backups,{recursive:true,mode:0o700});
    await store.backup(join(backups,randomUUID()+'.sqlite'));
  }});
  const artwork=createArtwork({store,media,publish});
  const motion=createMotion({store,publish});
  const sound=createSound({store,media,publish});
  const timeline=createTimeline({store,publish});
  const publishKits=createPublish({store,publish});
  let sequences;
  const sequenceProvider={has:id=>sequences.has(id),approvalStatus:id=>sequences.approvalStatus(id),exportSnapshot:(id,opts)=>sequences.exportSnapshot(id,opts),exportVersion:(id,scene,opts)=>sequences.exportVersion(id,scene,null,opts?.fps),approveComposition:(id,fps)=>sequences.approveComposition(id,fps),revokeComposition:id=>sequences.revokeComposition(id)};
  const gates=createGates({store,publish,creative,motion,timeline,sequences:sequenceProvider});
  const heavyLock=createHeavyLock({store});
  const exporter=await createExporter({store,dir,media,publish,motion,sound,creative,timeline,renderer,lock:heavyLock,sequences:sequenceProvider});
  const requirements=createRequirements({store,publish,artwork});
  const imagegen=createImageGen({store,media,publish,lock:heavyLock,requirements,exporter,clientOptions:imagegenClient});
  sequences=createSequenceProduction({store,creative,imagegen,publish,media,lock:heavyLock,exporter});
  const artworkReview=createArtworkReview({store,media,creative,sequences,requirements,imagegen,publish});
  store.exec(`CREATE TABLE IF NOT EXISTS scene_import_jobs(job_id TEXT PRIMARY KEY REFERENCES jobs(id));
    INSERT OR IGNORE INTO scene_import_jobs SELECT id FROM jobs WHERE stage IN ('Receiving file','Saving asset','Import failed','Import cancelled','Import interrupted')
      AND id NOT IN (SELECT job_id FROM sound_jobs);`);
  const getJob = id => get('SELECT * FROM jobs WHERE id=?',id);
  const bootstrap = () => {
    const {jobs,notices,unread,...creativeState}=creative.stats();
    const artIds=artwork.jobIds(), soundIds=sound.jobIds(), genIds=imagegen.jobIds(), genRetries=imagegen.retryableJobs(), genTargets=imagegen.pendingTargets(), exp=exporter.stats();
    return ({
    ...creativeState,
    motion:motion.list(),sound:sound.list(),exports:exp.items,timelines:timeline.list(),publish:publishKits.list(),gates:gates.list(),imagegen:{settings:imagegen.settings(),results:imagegen.stateResults(),requirements:requirements.list()},series:series.listAll(),
    library:artwork.list(),artLayers:artwork.layers(),
    projects: all('SELECT * FROM projects ORDER BY updated DESC'),
    scenes: timeline.allScenes(),
    assets: all('SELECT * FROM assets ORDER BY created DESC'),
    jobs: [...jobs,...exp.jobs,...all('SELECT j.*,r.kind AS sequence_operation,i.job_id AS scene_import FROM jobs j LEFT JOIN sequence_job_requests r ON r.job_id=j.id LEFT JOIN scene_import_jobs i ON i.job_id=j.id ORDER BY j.created DESC LIMIT 150').map(j=>({...j,imageRetry:genRetries.has(j.id),sequenceRetry:!!j.sequence_operation,importRetry:!!j.scene_import,localArtwork:artIds.has(j.id)||soundIds.has(j.id)||genIds.has(j.id),imagegen:genIds.has(j.id),targets:genTargets.get(j.id)}))].sort((a,b)=>b.created-a.created),
    notices: [...notices,...exp.notices,...all('SELECT * FROM notices ORDER BY created DESC LIMIT 100')].sort((a,b)=>b.created-a.created),
    unread: unread+exp.unread+get('SELECT count(*) AS count FROM notices WHERE seen=0').count,
  });};
  let addr;
  let closing = false;
  let ready = false;

  async function receive(req,res,sceneId,url,slot=null,frame=null) {
    const scene = expect(get('SELECT * FROM scenes WHERE id=?',sceneId),'Scene');
    if(slot!==null)member(slot,slots,'sound track');
    const mime = member(req.headers['content-type'],frame?['image/png']:slot?['audio/wav','audio/mpeg']:allowed,'media type');
    const size = Number(req.headers['content-length']);
    if (!Number.isSafeInteger(size) || size<16 || size>MAX) throw new Fault(413,'Choose a file from 16 bytes to 128 MB.');
    if(frame&&size>32*1024*1024)throw new Fault(413,'A prepared frame must be at most 32 MB.');
    let name;
    try { name = decodeURIComponent(req.headers['x-file-name'] ?? ''); } catch { throw new Fault(400,'Invalid file name.'); }
    name = required(name,200,'file name');
    // Wording placed on a saved version of this frame travels with the finished picture, so it stays editable.
    let textLayer=null,textSource=null;
    const layerHeader=frame&&req.headers['x-text-layer'];
    if(layerHeader){
      if(layerHeader.length>12000)throw new Fault(413,'Shorten the wording on this picture.');
      try{textLayer=parseTextLayer(JSON.parse(decodeURIComponent(layerHeader)));}
      catch(e){throw new Fault(400,e instanceof SyntaxError||e instanceof URIError?'Invalid text layer.':e.message);}
      const row=get("SELECT meta FROM imagegen_results WHERE id=? AND project_id=? AND state!='discarded'",textLayer.source,scene.project_id);
      textSource=row&&JSON.parse(row.meta);
      if(textSource?.sequenceKey!==frame||textSource.textLayer)throw new Fault(409,'Add text to a saved version of this frame.');
    }
    if (get("SELECT id FROM jobs WHERE scene_id=? AND state='running'",scene.id))
      throw new Fault(409,'This scene already has an active import.');
    const retry = url.searchParams.get('retry');
    let job = randomUUID();
    if (retry&&(slot||frame))throw new Fault(400,'Retry an audio upload from the selected track.');
    if (retry) {
      const previous = expect(getJob(retry),'Job');
      if (previous.scene_id!==scene.id || !['failed','cancelled','interrupted'].includes(previous.state) || !get('SELECT job_id FROM scene_import_jobs WHERE job_id=?',retry) || previous.name!==name)
        throw new Fault(409,'Retry requires the original file for this scene.');
      job=retry;
      run("UPDATE jobs SET state='running',stage='Receiving file',done=0,total=?,created=?,updated=?,detail=NULL WHERE id=?",size,Date.now(),Date.now(),job);
    } else {
      tx(()=>{
        run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)',job,scene.id,name,'running','Receiving file',0,size,Date.now(),Date.now(),null);
        if(slot)run('INSERT INTO sound_jobs VALUES (?)',job);
        else if(!frame)run('INSERT INTO scene_import_jobs VALUES (?)',job);
      });
    }
    const active = { cancelled:false, req };
    uploads.set(job,active);
    publish();
    const asset = randomUUID(), saved = join(media,asset);
    const tmp = saved+'.part';
    let fh, count=0, header=Buffer.alloc(0), checkpoint=0, committed=false;
    try {
      fh = await open(tmp,'wx',0o600);
      for await (const chunk of req) {
        if (active.cancelled) throw new Fault(409,'Import cancelled.');
        count += chunk.length;
        if (count > size) throw new Fault(400,'Received unexpected file size.');
        if (header.length<256) header=Buffer.concat([header,chunk.subarray(0,256-header.length)]);
        for (let at=0; at<chunk.length;) {
          const {bytesWritten}=await fh.write(chunk,at,chunk.length-at);
          if (!bytesWritten) throw new Error('Incomplete disk write');
          at+=bytesWritten;
        }
        const now=Date.now();
        if (now-checkpoint>175) {
          run('UPDATE jobs SET done=?, updated=? WHERE id=?',count,now,job); publish(); checkpoint=now;
        }
      }
      if (count!==size || !validSignature(header,mime)) throw new Fault(415,'File is incomplete or does not match the selected media type.');
      run("UPDATE jobs SET stage='Saving asset', done=?, updated=? WHERE id=?",size,Date.now(),job); publish();
      await fh.sync(); await fh.close(); fh=undefined;
      await rename(tmp,saved);
      if (active.cancelled) throw new Fault(409,'Import cancelled.');
      let image=null,fullFrame=false;
      if(frame){
        const bytes=await readFile(saved);
        try{image=validatePng(bytes);}catch(e){throw new Fault(415,'Invalid sequence PNG: '+e.message);}
        fullFrame=sequences.isFullFrame(scene.project_id,frame);
        if(fullFrame&&hasTransparency(bytes))
          throw new Fault(415,'Complete shot artwork must be opaque. Place this image on its background in an image editor, then import it again.');
        if(textLayer&&(!fullFrame||image.width!==textSource.width||image.height!==textSource.height))
          throw new Fault(415,'The text must be placed on the complete saved picture at its original size.');
      }
      tx(() => {
        const now = Date.now();
        run('INSERT INTO assets (id,scene_id,name,mime,bytes,created) VALUES (?,?,?,?,?,?)',asset,scene.id,name,mime,size,now);
        if(frame)run("INSERT INTO imagegen_results (id,job_id,scene_id,project_id,state,meta,created,requirement_id) VALUES (?,?,?,?,'candidate',?,?,NULL)",
          asset,job,scene.id,scene.project_id,JSON.stringify({model:'local-import',sequenceKey:frame,seconds:0,alpha:fullFrame?false:image.alpha,
            width:image.width,height:image.height,name,flags:[],rights:'Imported local production artwork. Review its license before publishing.',
            // The picture underneath keeps its references and rights, so replacing them still marks this version outdated.
            ...(textLayer?{textLayer,source:{asset:textLayer.source},reference:textSource.reference??null,
              ...(textSource.fullFrame?{fullFrame:true,frameBaseKey:textSource.frameBaseKey}:{}),rights:textSource.rights}:{})}),now);
        else if(slot)sound.writeTrack(scene.id,slot,asset);
        else run('UPDATE scenes SET asset_id=? WHERE id=?',asset,scene.id);
        run('UPDATE projects SET updated=? WHERE id=?',now,scene.project_id);
        run("UPDATE jobs SET state='completed',stage='Saved',done=?,updated=? WHERE id=?",size,now,job);
        notice(job,frame?'Sequence frame imported':slot?'Sound imported':'Preview imported',`${name} is saved in ${scene.title}.`);
      });
      committed=true;
      publish();
      reply(res,201,{id:asset,job});
    } catch (err) {
      if (committed) throw err;
      const state=active.cancelled?'cancelled':req.aborted?'interrupted':'failed';
      const detail=active.cancelled?'Import cancelled. The previously saved preview was kept.'
        :req.aborted?'Connection interrupted. Select the same file to retry.':
          err instanceof Fault?err.message:'The file could not be saved. Check available disk space and try again.';
      tx(() => {
        run('UPDATE jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',state,'Import '+state,detail,Date.now(),job);
        notice(job,'Import '+state,detail);
      });
      publish();
      if (!res.destroyed) reply(res,state==='failed'?(err.status ?? 500):409,{error:detail,job});
    } finally {
      uploads.delete(job);
      await fh?.close().catch(() => {});
      await rm(tmp,{force:true}).catch(() => {});
      if (!committed) await rm(saved,{force:true}).catch(() => {});
    }
  }

  async function assetResponse(req,res,id) {
    const a=expect(get('SELECT * FROM assets WHERE id=?',id),'Asset');
    return rangeResponse(req,res,join(media,a.id),a.mime);
  }
  async function rangeResponse(req,res,file,mime) {
    const {size}=await stat(file);
    const baseHeaders={'content-type':mime,'accept-ranges':'bytes','cache-control':'private, max-age=3600'};
    const range=req.headers.range;
    let startByte=0,endByte=size-1;
    if (range) {
      const parsed=/^bytes=(\d*)-(\d*)$/.exec(range);
      if (parsed?.[1]) {
        startByte=Number(parsed[1]); endByte=parsed[2]?Math.min(Number(parsed[2]),size-1):size-1;
      } else if (parsed?.[2]) startByte=Math.max(0,size-Number(parsed[2]));
      if (!parsed || (!parsed[1]&&!parsed[2]) || startByte>=size || endByte<startByte) {
        res.writeHead(416,{'content-range':`bytes */${size}`}); res.end(); return;
      }
    }
    const rangeHeaders=range?{'content-range':`bytes ${startByte}-${endByte}/${size}`}:{};
    res.writeHead(range?206:200,{...baseHeaders,...rangeHeaders,'content-length':endByte-startByte+1});
    if(req.method==='HEAD') return res.end();
    const fileStream=createReadStream(file,{start:startByte,end:endByte});
    fileStream.once('error',()=>res.destroy());
    res.once('close',()=>fileStream.destroy());
    fileStream.pipe(res);
  }

  async function dispatch(req,res) {
    if (!ready || closing) throw new Fault(503,'Studio is shutting down.');
    const access=requestAccess(req,addr.port,development,remoteAccess);
    if(access==='host')throw new Fault(403,'Use the local Wanderer address or a configured private HTTPS address.');
    if(access==='origin')throw new Fault(403,'Request is not from Wanderer.');
    const url=new URL(req.url,'http://127.0.0.1');
    const p=url.pathname;
    const method=req.method;
    let deleteProject=idRoute('projects').exec(p);
    if(method==='DELETE'&&deleteProject){
      const id=deleteProject[1],project=expect(get('SELECT id FROM projects WHERE id=?',id),'Project');
      if(get('SELECT id FROM episodes WHERE project_id=?',id))throw new Fault(409,'Remove this episode from its Series before deleting the project.');
      const tables=all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map(row=>row.name);
      const activeProjectJob=tables.some(table=>{
        const columns=all('PRAGMA table_info("'+table.replaceAll('"','""')+'")').map(column=>column.name);
        if(!columns.includes('project_id')||!columns.includes('state'))return false;
        return !!get(`SELECT 1 FROM "${table.replaceAll('\"','\"\"')}" WHERE project_id=? AND state IN ('running','queued','paused') LIMIT 1`,id);
      });
      if(activeProjectJob||get("SELECT id FROM jobs WHERE state IN ('running','queued') AND scene_id IN (SELECT id FROM scenes WHERE project_id=?) LIMIT 1",id))throw new Fault(409,'Wait for active project jobs to finish before deleting this project.');
      const references=new Map(tables.map(table=>[table,all('PRAGMA foreign_key_list("'+table.replaceAll('"','""')+'")')]));
      tx(()=>{
        store.exec('PRAGMA defer_foreign_keys=ON');
        run('DELETE FROM creative_rejected WHERE job IN (SELECT id FROM creative_jobs WHERE project_id=?)',id);
        run('UPDATE assets SET scene_id=NULL,project_id=NULL WHERE scene_id IN (SELECT id FROM scenes WHERE project_id=?)',id);
        const removed=new Map();
        const processed=new Map();
        const pending=[{table:'projects',values:[id]}];
        while(pending.length){
          const parent=pending.shift();
          const seen=processed.get(parent.table)??new Set();
          const freshParent=parent.values.filter(value=>!seen.has(value));
          for(const value of freshParent)seen.add(value);processed.set(parent.table,seen);
          parent.values=freshParent;
          for(const child of tables){
            if(child==='assets')continue;
            for(const fk of references.get(child)??[]){
              if(fk.table!==parent.table||!parent.values.length)continue;
              const placeholders=parent.values.map(()=>'?').join(',');
              const childKey=all('PRAGMA table_info("'+child+'")').find(column=>column.pk)?.name||'rowid';
              const rows=all('SELECT rowid,"'+childKey+'" AS value FROM "'+child+'" WHERE "'+fk.from+'" IN ('+placeholders+')',...parent.values);
              if(!rows.length)continue;
              const rowids=removed.get(child)??new Set();
              for(const row of rows)rowids.add(row.rowid);
              removed.set(child,rowids);
              const values=rows.map(row=>row.value).filter(value=>value!=null);
              if(values.length)pending.push({table:child,values});
            }
          }
        }
        for(const [table,rowids] of [...removed].reverse()){
          if(table==='assets'||!rowids.size)continue;
          const ids=[...rowids];run('DELETE FROM "'+table+'" WHERE rowid IN ('+ids.map(()=>'?').join(',')+')',...ids);
        }
        run('DELETE FROM projects WHERE id=?',project.id);
      });
      publish();return reply(res,200,{id});
    }
    let deleteAsset=idRoute('assets').exec(p);
    if(method==='DELETE'&&deleteAsset){
      const id=deleteAsset[1];expect(get('SELECT id FROM assets WHERE id=?',id),'Asset');
      const tables=all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map(row=>row.name);
      const references=new Map(tables.map(table=>[table,all('PRAGMA foreign_key_list("'+table.replaceAll('"','""')+'")')]));
      tx(()=>{
        run('UPDATE scenes SET asset_id=NULL WHERE asset_id=?',id);
        const removed=new Map(),processed=new Map(),pending=[{table:'assets',values:[id]}];
        while(pending.length){
          const parent=pending.shift(),seen=processed.get(parent.table)??new Set(),values=parent.values.filter(value=>!seen.has(value));
          for(const value of values)seen.add(value);processed.set(parent.table,seen);
          for(const child of tables){if(child==='assets')continue;for(const fk of references.get(child)??[]){if(fk.table!==parent.table||!values.length)continue;
            const childKey=all('PRAGMA table_info("'+child+'")').find(column=>column.pk)?.name||'rowid';
            const rows=all('SELECT rowid,"'+childKey+'" AS value FROM "'+child+'" WHERE "'+fk.from+'" IN ('+values.map(()=>'?').join(',')+')',...values);
            if(!rows.length)continue;const ids=removed.get(child)??new Set();for(const row of rows)ids.add(row.rowid);removed.set(child,ids);
            const next=rows.map(row=>row.value).filter(value=>value!=null);if(next.length)pending.push({table:child,values:next});
          }}
        }
        for(const [table,ids] of removed){const values=[...ids];if(values.length)run('DELETE FROM "'+table+'" WHERE rowid IN ('+values.map(()=>'?').join(',')+')',...values);}
        run('DELETE FROM assets WHERE id=?',id);
      });
      await rm(join(media,id),{force:true});publish();return reply(res,200,{id});
    }
    if (method==='GET'&&p==='/api/state') return reply(res,200,bootstrap());
    if (method==='GET'&&p==='/api/events') {
      res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache','connection':'keep-alive'});
      res.write('event: change\ndata: {}\n\n');
      streams.add(res);
      const keep=setInterval(()=>res.write(': heartbeat\n\n'),15_000);
      res.once('close',()=>{clearInterval(keep);streams.delete(res);});
      return;
    }
    if(method==='POST'&&p==='/api/series')return reply(res,201,series.add(await jsonBody(req)));
    const shows=idRoute('series','/(save|episodes)').exec(p);
    if(method==='POST'&&shows){
      const [,id,op]=shows;const b=await jsonBody(req,op==='save'?45_000:16_384);
      return reply(res,200,op==='save'?series.save(id,b):series.link(id,b));
    }
    const episode=idRoute('episodes','/(save|approve|check)').exec(p);
    if(method==='POST'&&episode){
      const [,id,op]=episode,b=await jsonBody(req,24_000);
      return reply(res,200,op==='check'?series.report(id,b):series.episodeSave(id,b,op==='approve'));
    }
    const queueAction=idRoute('jobs','/native').exec(p);
    if(method==='POST'&&queueAction){const b=await jsonBody(req);return reply(res,200,await exporter.handle(queueAction[1],b.action));}
    const edit=idRoute('projects','/timeline').exec(p);
    if(method==='POST'&&edit)return reply(res,200,timeline.perform(edit[1],await jsonBody(req)));
    const render=idRoute('projects','/export').exec(p);
    if(method==='POST'&&render)return reply(res,202,await exporter.start(render[1],await jsonBody(req)));
    const exported=idRoute('exports','/(mp4|srt)').exec(p);
    if(['GET','HEAD'].includes(method)&&exported)
      return rangeResponse(req,res,exporter.file(exported[1],exported[2]),exported[2]==='mp4'?'video/mp4':'text/plain; charset=utf-8');
    const audioUpload=idRoute('scenes','/sound/import/(voice|bed|effect)').exec(p);
    if(method==='POST'&&audioUpload)return receive(req,res,audioUpload[1],url,audioUpload[2]);
    const soundAction=idRoute('scenes','/sound/(save|synthesize|remove)').exec(p);
    if(method==='POST'&&soundAction){
      const [,id,op]=soundAction,b=await jsonBody(req);
      return reply(res,op==='synthesize'?202:200,op==='save'?sound.save(id,b):op==='remove'?sound.remove(id,b.slot):sound.synth(id,b));
    }
    const moving=idRoute('scenes','/motion/(save|approve)').exec(p);
    if(method==='POST'&&moving)return reply(res,200,motion.save(moving[1],await jsonBody(req),moving[2]==='approve'));
    const promote=idRoute('assets','/library').exec(p);
    if(method==='POST'&&promote)return reply(res,200,await artwork.promote(promote[1],await jsonBody(req)));
    const review=idRoute('library','/approve').exec(p);
    if(method==='POST'&&review)return reply(res,200,artwork.approve(review[1]));
    const art=idRoute('scenes','/artwork/(generate|attach|prompt|detach)').exec(p);
    if(method==='POST'&&art){
      const [,id,op]=art,b=await jsonBody(req);
      return reply(res,op==='prompt'?200:202,op==='prompt'?artwork.prompt(id):op==='attach'?artwork.attach(id,b.id):op==='detach'?artwork.detach(id,b.id):artwork.generate(id,b));
    }
    if(method==='POST'&&p==='/api/ai/catalog'){
      const b=await jsonBody(req);
      return reply(res,200,{models:await creative.catalog(b.provider,true,b.test===true)});
    }
    if(method==='GET'&&p==='/api/ai/openrouter-key')
      return reply(res,200,{configured:!!openRouterKey(),source:savedKey?'saved':process.env.OPENROUTER_API_KEY?'environment':null});
    if(method==='POST'&&p==='/api/ai/openrouter-key'){
      const {key}=await jsonBody(req);
      if(changingOpenRouterKey)throw new Fault(409,'An OpenRouter credential change is already in progress.');
      changingOpenRouterKey=true;
      try{
        if(key===null){
          await rm(keyFile,{force:true});savedKey='';publish();
          return reply(res,200,{configured:!!openRouterKey(),source:process.env.OPENROUTER_API_KEY?'environment':null});
        }
        if(typeof key!=='string'||!/^sk-or-[!-~]{10,294}$/.test(key.trim()))throw new Fault(400,'Enter a regular OpenRouter API key (it starts with sk-or-).');
        const candidate=key.trim();
        // A temporary catalog outage does not invalidate an authenticated key.
        // Do not expose an unverified candidate to concurrent requests.
        await creative.verifyOpenRouterKey(candidate);
        const staged=keyFile+'.'+randomUUID()+'.part';
        try{
          await writeFile(staged,candidate+'\n',{mode:0o600,flag:'wx'});
          await rename(staged,keyFile);
        }catch(e){await rm(staged,{force:true}).catch(()=>{});throw e;}
        savedKey=candidate;publish();
        return reply(res,200,{configured:true,source:'saved'});
      }finally{changingOpenRouterKey=false;}
    }
    if(method==='POST'&&p==='/api/ai/signin'){await creative.signIn((await jsonBody(req)).provider);return reply(res,202,{started:true});}
    if(method==='POST'&&p==='/api/ai/routes')return reply(res,200,await creative.saveRoutes(await jsonBody(req)));
    if(method==='POST'&&p==='/api/ai/clear-limit'){
      const b=await jsonBody(req);creative.clearLimit(b.provider);return reply(res,200,{});
    }
    const seqImport=idRoute('projects','/sequences/import/([0-9a-f]{32})').exec(p);
    if(method==='POST'&&seqImport)return receive(req,res,sequences.frameDestination(seqImport[1],seqImport[2]),url,null,seqImport[2]);
    const seqHistory=idRoute('projects','/sequences/history/([0-9a-f]{32})').exec(p);
    if(method==='GET'&&seqHistory)return reply(res,200,sequences.candidateHistory(seqHistory[1],seqHistory[2],url.searchParams.get('before'),url.searchParams.getAll('skip')));
    const seqCompose=idRoute('projects','/sequences/composition').exec(p);
    if(method==='GET'&&seqCompose)return reply(res,200,sequences.composition(seqCompose[1],{fps:url.searchParams.has('fps')?Number(url.searchParams.get('fps')):undefined}));
    if(method==='POST'&&seqCompose)return reply(res,200,sequences.saveComposition(seqCompose[1],await jsonBody(req,160_000)));
    const reviewRoute=idRoute('projects','/artwork-review').exec(p);
    if(method==='GET'&&reviewRoute)return reply(res,200,url.searchParams.has('saved')?artworkReview.reviews(reviewRoute[1]):artworkReview.list(reviewRoute[1]));
    if(method==='POST'&&reviewRoute)return reply(res,202,artworkReview.start(reviewRoute[1],await jsonBody(req,4_000)));
    const seqRoute=idRoute('projects','/sequences').exec(p);
    if(method==='GET'&&seqRoute)return reply(res,200,sequences.inspect(seqRoute[1],{fps:url.searchParams.has('fps')?Number(url.searchParams.get('fps')):undefined}));
    if(method==='POST'&&seqRoute)return reply(res,202,await sequences.generate(seqRoute[1],await jsonBody(req,1_100_000)));
    const seqAction=idRoute('projects','/sequences/(prepare|approve-frames|audio|audio-restore|voice|preview|approve-shots|adjust-motion|attach-layer|landmarks|disable-mouth|inspect-generation|production-assets|output-rate|visual-review)').exec(p);
    if(method==='POST'&&seqAction){
      const body=await jsonBody(req,seqAction[2]==='approve-shots'?104_000:16_384);
      if(seqAction[2]==='visual-review')return reply(res,200,sequences.saveVisualReview(seqAction[1],body));
      if(seqAction[2]==='inspect-generation')return reply(res,200,await sequences.inspectGeneration(seqAction[1],body));
      if(seqAction[2]==='production-assets')return reply(res,202,await sequences.productionAssets(seqAction[1],body));
      if(seqAction[2]==='approve-shots')return reply(res,200,sequences.approveShots(seqAction[1],body));
      if(seqAction[2]==='output-rate')return reply(res,200,sequences.setOutputRate(seqAction[1],body));
      if(seqAction[2]==='adjust-motion')return reply(res,200,sequences.adjustMotion(seqAction[1],body));
      if(seqAction[2]==='landmarks')return reply(res,202,sequences.analyzeLandmarks(seqAction[1],body));
      if(seqAction[2]==='disable-mouth')return reply(res,200,sequences.disableMouth(seqAction[1],body));
      if(seqAction[2]==='attach-layer')return reply(res,200,sequences.attachLayer(seqAction[1],body));
      if(seqAction[2]==='preview')return reply(res,200,sequences.preview(seqAction[1],body));
      if(seqAction[2]==='voice')return reply(res,200,sequences.setVoice(seqAction[1],body));
      if(seqAction[2]==='audio-restore')return reply(res,200,sequences.restoreAudio(seqAction[1],body));
      if(seqAction[2]==='audio')return reply(res,202,await sequences.prepareAudio(seqAction[1],body));
      return seqAction[2]==='prepare'?reply(res,202,sequences.prepare(seqAction[1],body)):reply(res,200,sequences.approveFrames(seqAction[1],body));
    }

    const scopedRepairRoute=idRoute('projects','/creative/scoped-production-repair').exec(p);
    if(method==='POST'&&scopedRepairRoute){
      const body=await jsonBody(req,16_000);
      return reply(res,body.operation==='start'?202:200,await creative.scopedProductionRepair(scopedRepairRoute[1],body));
    }
    const planning=idRoute('projects','/creative/(config|draft|generate|approve|approve-script|unlock-script|confirm-scene-plan|confirm-scene-plans|unlock|restore|production-repair|timing-repair|speech-rebalance|restore-receipts)').exec(p);
    if(method==='POST'&&planning){
      const [,id,op]=planning;const b=await jsonBody(req,op==='draft'?650_000:40_000);
      const map={config:'saveConfig',draft:'saveDraft',generate:'generate',approve:'approve','approve-script':'approveScript','unlock-script':'unlockScript','confirm-scene-plan':'confirmScenePlan','confirm-scene-plans':'confirmScenePlans',unlock:'unlock',restore:'restore','production-repair':'productionRepair','timing-repair':'timingRepair','speech-rebalance':'speechRebalance','restore-receipts':'restoreReceipts'};
      return reply(res,op==='generate'?202:200,await creative[map[op]](id,b));
    }
    if (method==='POST'&&p==='/api/projects') {
      const b=await jsonBody(req), id=randomUUID();
      const typed=typeof b.title==='string'&&b.title.trim()!=='';
      if (b.premise!==undefined&&(typeof b.premise!=='string'||b.premise.length>8000))
        throw new Fault(400,'The production notes may not exceed 8,000 characters.');
      const insert=()=>run('INSERT INTO projects (id,title,format,kind,premise,step,updated,title_custom) VALUES (?,?,?,?,?,?,?,?)',id,
        typed?required(b.title,100,'title'):'Untitled video',
        member(b.format,formats,'aspect ratio'),member(b.kind,kinds,'content type'),b.premise??'',0,Date.now(),typed?1:0);
      // A submitted brief is a new active project, so it always enters full-frame.
      // Historical project fixtures without a saved brief remain readable by the
      // compatibility paths while those paths are being retired.
      if(b.config!==undefined){
        const supplied=b.config;
        const config={...supplied,details:{...supplied.details,research:supplied.details?.research??'automatic',
          fields:{...supplied.details?.fields,'Production plan format':'Sequences'}}};
        const version=tx(()=>{insert();return creative.initialize(id,config).version;});
        publish();return reply(res,201,{id,version});
      }
      insert();publish();return reply(res,201,{id});
    }
    let match=idRoute('projects').exec(p);
    if (method==='POST'&&match) {
      const b=await jsonBody(req);
      const project=expect(get('SELECT * FROM projects WHERE id=?',match[1]),'Project');
      if (b.step!==undefined && (!Number.isInteger(b.step) || b.step<0 || b.step>3))
        throw new Fault(400,'Invalid workflow step.');
      if (b.step!==undefined) gates.requireStep(project.id,b.step);
      if ((['premise','kind','format'].some(k=>b[k]!==undefined&&b[k]!==project[k]))&&creative.read(project.id).approved)
        throw new Fault(409,'Unlock the approved creative plan before changing the concept, content type or aspect ratio.');
      if (b.premise!==undefined && (typeof b.premise!=='string'||b.premise.length>8000))
        throw new Fault(400,'The production notes may not exceed 8,000 characters.');
      let title=project.title,custom=project.title_custom;
      if (b.title!==undefined) {
        const next=required(b.title,100,'title');
        if (next!==project.title||custom===0) {title=next;custom=1;}
      }
      if (b.followPlan===true) {
        custom=0;
        const plan=get('SELECT draft FROM creative_plans WHERE project_id=?',project.id);
        let planTitle=''; try {planTitle=JSON.parse(plan?.draft??'null')?.title??'';} catch { /* no usable draft */ }
        if (typeof planTitle==='string'&&planTitle.trim()) title=planTitle.trim().slice(0,100);
      }
      run('UPDATE projects SET title=?,title_custom=?,format=?,kind=?,premise=?,step=?,updated=? WHERE id=?',
        title,custom,
        b.format===undefined?project.format:member(b.format,formats,'aspect ratio'),
        b.kind===undefined?project.kind:member(b.kind,kinds,'content type'),b.premise??project.premise,
        b.step??project.step,Date.now(),project.id);
      publish(); return reply(res,200,{id:project.id});
    }
    match=idRoute('projects','/compose/(approve|revoke)').exec(p);
    if (method==='POST'&&match) {
      const b=await jsonBody(req);
      expect(get('SELECT id FROM projects WHERE id=?',match[1]),'Project');
      return reply(res,200,match[2]==='approve'?gates.approveCompose(match[1],b):gates.revokeCompose(match[1]));
    }
    match=idRoute('projects','/publish').exec(p);
    if (method==='POST'&&match) return reply(res,200,publishKits.save(match[1],await jsonBody(req,64_000)));
    match=idRoute('projects','/scenes').exec(p);
    if (method==='POST'&&match) {
      const project=expect(get('SELECT id FROM projects WHERE id=?',match[1]),'Project');
      const b=await jsonBody(req), id=randomUUID(), now=Date.now();
      tx(()=>{
        run('INSERT INTO scenes VALUES (?,?,?,?,?)',id,project.id,required(b.title,100,'scene title'),null,now);
        run('UPDATE projects SET updated=? WHERE id=?',now,project.id);
      });
      publish(); return reply(res,201,{id});
    }
    match=idRoute('scenes','/import').exec(p);
    if (method==='POST'&&match) return receive(req,res,match[1],url);
    if(method==='GET'&&p==='/api/imagegen/status')return reply(res,200,await imagegen.status());
    {const model=/^\/api\/imagegen\/models\/([a-z-]{1,40})\/(install|cancel|delete)$/.exec(p);
      if(method==='POST'&&model)return reply(res,model[2]==='install'?202:200,await imagegen.manageModel(model[1],model[2],await jsonBody(req)));}
    if(method==='POST'&&p==='/api/imagegen/checkpoints/delete')return reply(res,200,await imagegen.deleteCheckpoint(await jsonBody(req)));
    if(method==='POST'&&p==='/api/imagegen/settings')return reply(res,200,imagegen.saveSettings(await jsonBody(req)));
    match=idRoute('scenes','/imagegen/prompt').exec(p);
    if(method==='POST'&&match)return reply(res,200,imagegen.prompt(match[1],await jsonBody(req)));
    match=idRoute('scenes','/imagegen/generate').exec(p);
    if(method==='POST'&&match)return reply(res,202,await imagegen.generate(match[1],await jsonBody(req,32_000)));
    match=idRoute('projects','/asset-list/sync').exec(p);
    if(method==='POST'&&match)return reply(res,200,requirements.sync(match[1]));
    match=idRoute('projects','/asset-list').exec(p);
    if(method==='POST'&&match)return reply(res,201,requirements.add(match[1],await jsonBody(req)));
    match=idRoute('projects','/imagegen/(plan|batch)').exec(p);
    if(method==='POST'&&match){
      const body=await jsonBody(req,32_000);
      return match[2]==='plan'?reply(res,200,await imagegen.planBatch(match[1],body)):reply(res,202,await imagegen.batch(match[1],body));
    }
    match=idRoute('asset-list','/(update|delete|approve|adopt)').exec(p);
    if(method==='POST'&&match){
      const body=await jsonBody(req,16_000);
      return reply(res,200,match[2]==='update'?requirements.update(match[1],body):match[2]==='delete'?requirements.remove(match[1]):match[2]==='adopt'?requirements.adopt(match[1],body):await requirements.approve(match[1],body));
    }
    if(method==='POST'&&idRoute('imagegen/results','/(edit-cutout|remove-background|refine-cutout)').test(p))
      throw new Fault(410,'Wanderer no longer makes cutouts. Saved artwork is unchanged.');
    match=idRoute('imagegen/results','/(use|unuse|discard|restore)').exec(p);
    if(method==='POST'&&match)return reply(res,200,match[2]==='use'?imagegen.use(match[1]):match[2]==='unuse'?imagegen.unuse(match[1]):match[2]==='restore'?imagegen.restore(match[1]):imagegen.discard(match[1]));
    match=idRoute('jobs','/image-retry').exec(p);
    if(method==='POST'&&match)return reply(res,202,await imagegen.retryJob(match[1]));
    match=idRoute('jobs','/sequence-retry').exec(p);
    if(method==='POST'&&match)return reply(res,202,await sequences.retryJob(match[1],await jsonBody(req,16_000)));
    match=idRoute('jobs','/creative-retry').exec(p);
    if(method==='POST'&&match)return reply(res,202,await creative.retry(match[1],await jsonBody(req)));
    match=idRoute('projects','/creative/response-history').exec(p);
    if(method==='GET'&&match)return reply(res,200,creative.responseHistory(match[1],{offset:Number(url.searchParams.get('offset')??0)}));
    match=idRoute('projects','/creative/response-detail').exec(p);
    if(method==='POST'&&match){const body=await jsonBody(req);return reply(res,200,creative.responseDetail(match[1],body.receipt));}
    match=idRoute('projects','/creative/response-retention').exec(p);
    if(method==='POST'&&match)return reply(res,200,creative.responseRetention(match[1],await jsonBody(req)));
    match=idRoute('jobs','/creative-recover-preview').exec(p);
    if(method==='POST'&&match)return reply(res,200,creative.previewRejected(match[1],await jsonBody(req,2_500_000)));
    match=idRoute('jobs','/creative-recover').exec(p);
    if(method==='POST'&&match)return reply(res,200,creative.recoverRejected(match[1],await jsonBody(req,2_500_000)));
    match=idRoute('jobs','/cancel').exec(p);
    if (method==='POST'&&match) {
      if(sequences.cancel(match[1])||creative.cancel(match[1])||artwork.cancel(match[1])||sound.cancel(match[1])||imagegen.cancel(match[1])||exporter.cancel(match[1])) return reply(res,202,{});
      const active=uploads.get(match[1]);
      if (!active || getJob(match[1])?.state!=='running') throw new Fault(409,'This import is no longer running.');
      active.cancelled=true;
      active.req.destroy();
      return reply(res,202,{});
    }
    if (method==='POST' && p==='/api/notices/read') {
      const b=await jsonBody(req);
      if (b.id) run('UPDATE notices SET seen=1 WHERE id=?',b.id);
      else run('UPDATE notices SET seen=1');
      creative.mark(b.id);exporter.mark(b.id);
      publish(); return reply(res,200,{});
    }
    match=idRoute('assets').exec(p);
    if (['GET','HEAD'].includes(method)&&match) return assetResponse(req,res,match[1]);
    if (p.startsWith('/api/') || method!=='GET') throw new Fault(404,'Not found.');
    const dist=join(mainDir,'dist');
    const file=p==='/'?join(dist,'index.html'):resolve(dist,'.'+p);
    if (!file.startsWith(dist+sep) || !staticTypes[extname(file)]) throw new Fault(404,'Not found.');
    const info=await stat(file).catch(()=>null);
    if (!info?.isFile()) throw new Fault(404,'Run npm run build, or open the Vite development address.');
    res.writeHead(200,{'content-type':staticTypes[extname(file)],'content-length':info.size,
      'content-security-policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"});
    const fileStream=createReadStream(file);
    fileStream.once('error',()=>res.destroy());
    res.once('close',()=>fileStream.destroy());
    fileStream.pipe(res);
  }
  const server=createServer((req,res)=>{
    res.setHeader('x-content-type-options','nosniff');
    res.setHeader('referrer-policy','no-referrer');
    dispatch(req,res).catch(err=>{
      if (res.destroyed) return;
      if (res.headersSent) { res.destroy(); return; }
      if (!err.status) console.error('[Wanderer]',err.code ?? err.name);
      reply(res,err.status ?? 500,{error: err.status?err.message:'Wanderer could not complete the request.'});
    });
  });
  server.requestTimeout=5*60_000;
  try {
    await new Promise((ok,fail)=>{
      server.once('error',fail);
      server.listen(port,'127.0.0.1',()=>{server.removeListener('error',fail);addr=server.address();ok();});
    });
    for(const kind of ['sequence-landmarks','sequence-audio','sequence-prepare','model-management'])heavyLock.releaseKind(kind);
    tx(() => {
      // Image-generation jobs are recovered by their own engine, which can reattach to ComfyUI.
      for (const job of all("SELECT j.id,j.name,r.kind AS sequence_operation,i.job_id AS scene_import FROM jobs j LEFT JOIN sequence_job_requests r ON r.job_id=j.id LEFT JOIN scene_import_jobs i ON i.job_id=j.id WHERE j.state='running' AND j.id NOT IN (SELECT job_id FROM imagegen_jobs)")) {
        const detail=job.sequence_operation?'Wanderer stopped during this sequence operation. Completed work was kept; retry the saved operation.':
          job.scene_import?'Wanderer stopped before the file was saved. Select the same file to retry this import.':
          'Wanderer stopped during this operation. Open the affected workspace to start it again.';
        run("UPDATE jobs SET state='interrupted', stage='Interrupted', detail=?, updated=? WHERE id=?",detail,Date.now(),job.id);
        notice(job.id,job.scene_import?'Import interrupted':'Local operation interrupted',detail);
      }
    });
    // Orphans can remain if the process died between file staging/rename and the SQLite commit.
    for (const file of await readdir(media)) {
      if (new RegExp(`^${uuid}\\.part$`).test(file) || (new RegExp(`^${uuid}$`).test(file) && !get('SELECT id FROM assets WHERE id=?',file)))
        await rm(join(media,file),{force:true});
    }
    creative.recover();
    await exporter.recover();
    await imagegen.recover();
    ready=true;
  } catch (err) {
    if (server.listening) await new Promise(ok=>server.close(ok));
    store.close();
    throw err;
  }
  return {
    port:addr.port,
    close: async () => {
      closing=true;
      for (const res of streams) res.end();
      for (const active of uploads.values()) active.req.destroy();
      await new Promise((ok,fail)=>server.close(err=>err?fail(err):ok()));
      await Promise.all([creative.close(),artwork.close(),sound.close(),imagegen.close(),sequences.close(),exporter.close()]);
      while (uploads.size) await new Promise(ok=>setTimeout(ok,10));
      store.close();
    },
  };
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  loadLocalEnvironment(join(mainDir,'.env'));
  const server=await start({port:readPort(process.env.WANDERER_PORT),development:process.argv.includes('--dev'),dir:process.env.WANDERER_DATA_DIR || undefined});
  console.log(`Wanderer listening on http://127.0.0.1:${server.port}`);
  for (const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>void server.close());
}
