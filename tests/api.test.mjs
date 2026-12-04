import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as http } from 'node:http';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { start } from '../app/server/index.mjs';
import { createStore } from '../app/server/store.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7xQAAAAASUVORK5CYII=','base64');
const pause=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),'wanderer-api-'));
  let server=await start({port:0,dir});
  t.after(async()=>{if(server)await server.close();await rm(dir,{recursive:true,force:true});});
  const api=()=>`http://127.0.0.1:${server.port}/api`;
  return {dir,api,serverPort:()=>server.port,
    stop:async()=>{await server.close(); server=null;},
    restart:async()=>{server=await start({port:0,dir});},
    state:async()=>await fetch(api()+'/state').then(r=>r.json()),
    post:(path,b,more)=>fetch(api()+path,{method:'POST',headers:{'x-wanderer':'1','content-type':'application/json',...more},body:JSON.stringify(b)}),
    delete:(path)=>fetch(api()+path,{method:'DELETE',headers:{'x-wanderer':'1'}}),
    import:(scene,bytes=png,retry='')=>fetch(api()+`/scenes/${scene}/import`+(retry?'?retry='+retry:''),{
      method:'POST',headers:{'x-wanderer':'1','content-type':'image/png','x-file-name':'fixture.png'},body:bytes})};
}
async function project(f) {
  const r=await f.post('/projects',{title:'The Witch’s Awakening',kind:'Folklore',format:'16:9'});
  assert.equal(r.status,201);
  const {id}=await r.json();
  const r2=await f.post(`/projects/${id}/scenes`,{title:'The watcher'});
  assert.equal(r2.status,201);return {id,scene:(await r2.json()).id};
}
async function waitFor(fn) {
  for(let i=0;i<60;i++){const x=await fn();if(x)return x;await pause(20);}
  throw new Error('Timed out waiting for state');
}

test('project, scene, notes, step and imported media persist across server restart',async t=>{
  const f=await fixture(t);
  const {id,scene}=await project(f);
  assert.equal((await f.post('/projects/'+id,{premise:'A quiet forest.',step:0})).status,200);
  const result=await f.import(scene);
  assert.equal(result.status,201);
  const {id:asset}=await result.json();
  await f.stop();await f.restart();
  const state=await f.state();
  assert.equal(state.projects[0].step,0);
  assert.equal(state.projects[0].premise,'A quiet forest.');
  assert.equal(state.scenes[0].asset_id,asset);
  assert.equal(state.jobs[0].state,'completed');
  assert.equal(state.unread,1);
  assert.equal((await f.post('/notices/read',{id:state.notices[0].id})).status,200);
  assert.equal((await f.state()).unread,0);
  await f.stop();await f.restart();
  assert.equal((await f.state()).unread,0);
  const path=f.api()+'/assets/'+asset;
  const range=await fetch(path,{headers:{range:'bytes=0-7'}});
  assert.equal(range.status,206);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()),png.subarray(0,8));
  assert.equal((await fetch(path,{headers:{range:'bytes=99999-'}})).status,416);
  const head=await fetch(path,{method:'HEAD'});
  assert.equal(head.headers.get('content-type'),'image/png');
  assert.equal(head.headers.get('content-length'),String(png.length));
});

test('failed replacement keeps prior media; same-scene retry refreshes only that job',async t=>{
  const f=await fixture(t);
  const {scene}=await project(f);
  const previous=await (await f.import(scene)).json();
  const failure=await f.import(scene,Buffer.alloc(40));
  assert.equal(failure.status,415);
  const {job}=await failure.json();
  let state=await f.state();
  assert.equal(state.scenes[0].asset_id,previous.id);
  assert.equal(state.jobs.find(j=>j.id===job).state,'failed');
  assert.equal((await f.import(scene,png,job)).status,201);
  state=await f.state();
  assert.equal(state.jobs.length,2);
  assert.equal(state.jobs.find(j=>j.id===job).state,'completed');
  assert.notEqual(state.scenes[0].asset_id,previous.id);
  assert.equal(state.assets.length,2);
});

test('real byte progress, event updates, duplicate protection and cancellation',async t=>{
  const f=await fixture(t);
  const {scene}=await project(f);
  const controller=new AbortController();
  t.after(()=>controller.abort());
  const stream=await fetch(f.api()+'/events',{signal:controller.signal});
  assert.match(stream.headers.get('content-type'),/text\/event-stream/);
  const reader=stream.body.getReader();
  await reader.read();
  const req=http(f.api()+`/scenes/${scene}/import`,{method:'POST',headers:{
    'x-wanderer':'1','content-type':'image/png','content-length':4096,'x-file-name':'partial.png',
  }});
  req.on('error',()=>{});
  req.on('response',r=>r.resume());
  t.after(()=>req.destroy());
  req.write(png);
  const job=await waitFor(async()=>{const j=(await f.state()).jobs[0];return j?.done>0?j:null;});
  assert.equal(job.state,'running');
  assert.equal(job.total,4096);
  assert.equal(job.done,png.length);
  assert.match(new TextDecoder().decode((await reader.read()).value),/event: change/);
  assert.equal((await f.import(scene)).status,409);
  // A second process on the same port must not change the live job.
  await assert.rejects(start({dir:f.dir,port:f.serverPort()}),{code:'EADDRINUSE'});
  assert.equal((await f.state()).jobs[0].state,'running');
  assert.equal((await f.post('/jobs/'+job.id+'/cancel',{})).status,202);
  assert.ok(await waitFor(async()=> (await f.state()).jobs[0].state==='cancelled'));
  assert.equal((await f.state()).assets.length,0);
  controller.abort();
});

test('startup restores interrupted job and removes only managed partial files',async t=>{
  const f=await fixture(t);
  const {scene}=await project(f);
  await f.stop();
  const db=createStore(join(f.dir,'wanderer.sqlite'));
  const job=randomUUID();
  db.run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)',job,scene,'same.png','running','Receiving file',22,4096,1,2,null);
  db.close();
  const media=join(f.dir,'media');
  await writeFile(join(media,job+'.part'),'partial');
  await writeFile(join(media,'unrelated'),'keep');
  await f.restart();
  const state=await f.state();
  assert.equal(state.jobs[0].state,'interrupted');
  assert.equal(state.notices[0].title,'Import interrupted');
  assert.deepEqual(await readdir(media),['unrelated']);
});

test('rejects invalid metadata and foreign write origins',async t=>{
  const f=await fixture(t);
  const payload={title:'Example',kind:'Custom',format:'16:9'};
  assert.equal((await f.post('/projects',{...payload,format:'../../etc'})).status,400);
  assert.equal((await f.post('/projects',payload,{origin:'https://example.com'})).status,403);
  assert.equal((await f.post('/projects',payload,{'x-wanderer':'0'})).status,403);
  assert.equal((await f.post('/projects',{...payload,title:'x'.repeat(17_000)})).status,413);
  assert.equal((await f.state()).projects.length,0);
});


test('project deletion retains detached assets and standalone asset deletion removes their files',async t=>{
  const f=await fixture(t);
  const {id,scene}=await project(f);
  const imported=await f.import(scene);assert.equal(imported.status,201);const {id:asset}=await imported.json();
  const promoted=await f.post('/assets/'+asset+'/library',{title:'Reusable image',role:'Background',license:'Original artwork',tags:[]});
  assert.equal(promoted.status,200);const {id:libraryEntry}=await promoted.json();
  const removed=await f.delete('/projects/'+id);assert.equal(removed.status,200,await removed.text());
  let state=await f.state();assert.equal(state.projects.length,0);assert.equal(state.scenes.length,0);
  assert.equal(state.assets.length,1);assert.equal(state.assets[0].id,asset);assert.equal(state.assets[0].scene_id,null);
  assert.equal(state.library[0].id,libraryEntry);
  assert.equal((await fetch(f.api()+'/assets/'+asset)).status,200);
  await f.stop();await f.restart();state=await f.state();
  assert.equal(state.assets[0].id,asset);assert.equal(state.library[0].id,libraryEntry);
  const assetDelete=await f.delete('/assets/'+asset);assert.equal(assetDelete.status,200,await assetDelete.text());
  state=await f.state();assert.equal(state.assets.length,0);assert.equal(state.library.length,0);
  assert.equal((await fetch(f.api()+'/assets/'+asset)).status,404);
});

test('project deletion refuses active jobs and Series-linked projects',async t=>{
  const f=await fixture(t);const {id,scene}=await project(f);
  let store=createStore(join(f.dir,'wanderer.sqlite'));
  store.run("INSERT INTO jobs(id,scene_id,name,state,stage,created,updated) VALUES ('job-running',?,'Import','running','Importing',1,1)",scene);
  store.close();
  let response=await f.delete('/projects/'+id);assert.equal(response.status,409);
  assert.equal((await f.state()).projects.length,1);
  store=createStore(join(f.dir,'wanderer.sqlite'));
  store.run("UPDATE jobs SET state='completed' WHERE id='job-running'");
  store.run("INSERT INTO series(id,title,bible,version,updated) VALUES ('series-test','Test','{}',1,1)");
  store.run("INSERT INTO episodes(id,series_id,project_id,season,number,title,outline,proposed,version,created) VALUES ('episode-test','series-test',?,1,1,'Test','','{}',1,1)",id);
  store.close();
  response=await f.delete('/projects/'+id);assert.equal(response.status,409);
  const linkedState=await f.state();assert.equal(linkedState.projects.length,1);
});

test('asset migration preserves legacy scene references and valid foreign keys',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-legacy-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'legacy.sqlite'),legacy=new DatabaseSync(file);
  legacy.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE projects(id TEXT PRIMARY KEY,title TEXT NOT NULL,format TEXT NOT NULL,kind TEXT NOT NULL,premise TEXT NOT NULL DEFAULT '',step INTEGER NOT NULL DEFAULT 0,updated INTEGER NOT NULL);
    CREATE TABLE scenes(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),title TEXT NOT NULL,asset_id TEXT,created INTEGER NOT NULL);
    CREATE TABLE assets(id TEXT PRIMARY KEY,scene_id TEXT NOT NULL REFERENCES scenes(id),name TEXT NOT NULL,mime TEXT NOT NULL,bytes INTEGER NOT NULL,created INTEGER NOT NULL);
    INSERT INTO projects VALUES ('legacy-project','Legacy','16:9','Story','',0,1);
    INSERT INTO scenes VALUES ('legacy-scene','legacy-project','Scene',NULL,1);
    INSERT INTO assets VALUES ('legacy-asset','legacy-scene','image.png','image/png',8,1);
    PRAGMA user_version=2;`);
  legacy.close();
  const migrated=createStore(file);
  const asset=migrated.get('SELECT scene_id,project_id FROM assets WHERE id=?','legacy-asset');
  assert.equal(asset.scene_id,'legacy-scene');assert.equal(asset.project_id,null);
  assert.deepEqual(migrated.all('PRAGMA foreign_key_check'),[]);
  migrated.close();
});
