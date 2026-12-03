import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createInstaller } from '../app/server/imagegen/installer.mjs';
import { catalog } from '../app/server/imagegen/setup.mjs';

const bytes=Buffer.from('model-weights'.repeat(100));
const files={'bg-removal':{folder:'background_removal',file:'m.safetensors',bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),url:'https://example.test/m'}};
async function setup(t,body=bytes,extra={}){
  const root=await mkdtemp(join(tmpdir(),'wanderer-install-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const folder=join(root,'models'),trash=join(root,'trash');await mkdir(trash);
  const urls=[];
  const installer=createInstaller({files,trashDir:trash,fetchImpl:async url=>{urls.push(url);return new Response(body);},...extra});
  return {installer,folder,trash,urls,lists:{background_removal:[folder]}};
}

test('the real catalog only lists fixed https files with a size and checksum',()=>{
  for(const g of Object.values(catalog())){assert.match(g.url,/^https:\/\/huggingface\.co\//);assert.match(g.sha256,/^[0-9a-f]{64}$/);assert.ok(g.bytes>1e8);assert.doesNotMatch(g.file,/[\/\\]/);}
  assert.equal(catalog()['ipadapter-node'],undefined,'custom nodes are code and stay manual');
});

test('install downloads from the fixed source, verifies it, and delete moves it to the Trash',async t=>{
  const s=await setup(t);
  assert.equal((await s.installer.describe('bg-removal',s.lists)).canInstall,true);
  await s.installer.install('bg-removal',s.lists);await s.installer.wait('bg-removal');
  assert.deepEqual(s.urls,['https://example.test/m']);
  assert.deepEqual(await readFile(join(s.folder,'m.safetensors')),bytes);
  assert.deepEqual(await readdir(s.folder),['m.safetensors'],'no partial file is left');
  const d=await s.installer.describe('bg-removal',s.lists);
  assert.equal(d.canDelete,true);assert.equal(d.onDisk,bytes.length);assert.equal(d.download.state,'done');
  await assert.rejects(s.installer.install('bg-removal',s.lists),e=>e.status===409);
  await s.installer.remove('bg-removal',s.lists);
  assert.deepEqual(await readdir(s.folder),[]);assert.equal((await readdir(s.trash)).length,1,'recoverable from the Trash');
  await assert.rejects(s.installer.remove('bg-removal',s.lists),e=>e.status===404);
});

test('a file that does not match is thrown away; unknown items and unknown folders are refused',async t=>{
  const wrong=Buffer.from(bytes);wrong[0]^=1;
  const s=await setup(t,wrong);
  await s.installer.install('bg-removal',s.lists);await s.installer.wait('bg-removal');
  assert.match((await s.installer.describe('bg-removal',s.lists)).download.error,/checksum/);
  assert.deepEqual(await readdir(s.folder),[]);
  await assert.rejects(s.installer.install('../../etc',s.lists),e=>e.status===404);
  await assert.rejects(s.installer.install('bg-removal',{}),e=>e.status===409);
});

test('an existing file is never overwritten by an install',async t=>{
  const s=await setup(t);await mkdir(s.folder,{recursive:true});await writeFile(join(s.folder,'m.safetensors'),'mine');
  await assert.rejects(s.installer.install('bg-removal',s.lists),e=>e.status===409);
  assert.equal(await readFile(join(s.folder,'m.safetensors'),'utf8'),'mine');
});

test('installation reserves before its first await and cancellation removes the staged file',async t=>{
  let started;
  const opened=new Promise(resolve=>{started=resolve;});
  const s=await setup(t,bytes,{fetchImpl:async(url,{signal})=>{
    return new Response(new ReadableStream({
      start(controller){
        controller.enqueue(bytes.subarray(0,16));started();
        signal.addEventListener('abort',()=>controller.error(signal.reason),{once:true});
      },
    }));
  }});
  const first=s.installer.install('bg-removal',s.lists);
  await assert.rejects(s.installer.install('bg-removal',s.lists),/Another download/);
  await first;await opened;
  await assert.rejects(s.installer.remove('bg-removal',s.lists),/installation/);
  s.installer.cancel('bg-removal');await s.installer.wait('bg-removal');
  assert.deepEqual(await readdir(s.folder),[]);
  assert.equal((await s.installer.describe('bg-removal',s.lists)).download.state,'cancelled');
});

test('installer does not replace a model created during download',async t=>{
  let release;
  const ready=new Promise(resolve=>{release=resolve;});
  const s=await setup(t,bytes,{fetchImpl:async()=>{await ready;return new Response(bytes);}});
  await s.installer.install('bg-removal',s.lists);
  const file=join(s.folder,'m.safetensors');await writeFile(file,'manual download');
  release();await s.installer.wait('bg-removal');
  assert.equal(await readFile(file,'utf8'),'manual download');
  assert.deepEqual(await readdir(s.folder),['m.safetensors']);
  assert.match((await s.installer.describe('bg-removal',s.lists)).download.error,/overwritten/);
});
