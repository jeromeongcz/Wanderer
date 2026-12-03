import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, link, rename, rm, stat, statfs, realpath, lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join,resolve,sep,basename } from 'node:path';
import { catalog } from './setup.mjs';

export class InstallError extends Error{constructor(status,message,code='install'){super(message);this.status=status;this.code=code;this.name='InstallError';}}
const err=(s,m,c)=>new InstallError(s,m,c);
const present=async path=>{try{const s=await stat(path);return s.isFile()?s:null;}catch{return null;}};

/**
 * Installs and removes the few model files Wanderer knows about, only when the user presses the button.
 * Fixed sources only (never a URL from the page), saved into the folder ComfyUI reports, accepted only if the size and
 * SHA-256 match the publisher's file. "Delete" moves the file to the Trash so it can be recovered.
 */
export function createInstaller({files=catalog(),fetchImpl=fetch,trashDir=join(homedir(),'.Trash'),publish=()=>{}}={}){
  const downloads=new Map();
  const busy=()=>[...downloads.values()].some(d=>d.active);
  const entry=id=>files[id]??(()=>{throw err(404,'Wanderer cannot install that item.');})();
  async function locate(id,lists){
    const g=entry(id);
    for(const folder of lists[g.folder]??[]){const path=join(folder,g.file);if(await present(path))return path;}
    return null;
  }
  /** What the Settings page can offer for one item, or null when it has to be set up by hand. */
  async function describe(id,lists={}){
    if(!files[id])return null;
    const g=files[id],path=await locate(id,lists),d=downloads.get(id);
    return {file:g.file,bytes:g.bytes,onDisk:path?(await present(path))?.size??null:null,folder:lists[g.folder]?.[0]??null,path,
      canInstall:!path&&!!lists[g.folder]?.[0]&&!busy(),canDelete:!!path&&!busy(),
      download:d?{state:d.state,received:d.received,total:g.bytes,error:d.error??null}:null};
  }
  async function install(id,lists){
    const g=entry(id),folder=lists[g.folder]?.[0];
    if(!folder)throw err(409,'ComfyUI did not say where this file belongs. Start ComfyUI and press Re-check.');
    if(busy())throw err(409,'Another download is running. Wait for it or cancel it.');
    const state={state:'downloading',received:0,controller:new AbortController(),task:null,active:true};
    const signal=state.controller.signal;
    downloads.set(id,state); // Reserve synchronously, including the preflight checks.
    const final=join(folder,g.file),part=`${final}.${randomUUID()}.part`;
    let prepared=false;
    let accept,reject;
    const ready=new Promise((resolve,rejectReady)=>{accept=resolve;reject=rejectReady;});
    state.task=(async()=>{
      let handle,preflightError;
      try{
        if(await locate(id,lists))throw err(409,'This file is already installed.');
        await mkdir(folder,{recursive:true});
        const space=await statfs(folder);
        if(space.bavail*space.bsize<g.bytes*1.05+1e9)throw err(507,`Not enough free disk space. This download needs about ${(g.bytes/1e9).toFixed(1)} GB plus 1 GB spare.`);
        signal.throwIfAborted();
        prepared=true;accept({id,total:g.bytes});
        const response=await fetchImpl(g.url,{redirect:'follow',signal});
        if(!response.ok||!response.body)throw err(502,`The download server answered ${response.status}.`);
        if(response.url&&!response.url.startsWith('https://'))throw err(502,'The download was redirected to an insecure address.');
        signal.throwIfAborted();
        handle=await open(part,'wx',0o644);
        for await(const chunk of response.body){
          signal.throwIfAborted();
          if(state.received+chunk.length>g.bytes)throw err(502,'The download is larger than the expected file.');
          for(let offset=0;offset<chunk.length;){
            const {bytesWritten}=await handle.write(chunk,offset,chunk.length-offset);
            if(!bytesWritten)throw err(502,'Could not write the downloaded file.');
            offset+=bytesWritten;
          }
          state.received+=chunk.length;
        }
        state.state='verifying';publish();
        if(state.received!==g.bytes)throw err(502,'The download stopped early. Try again.');
        await handle.sync();await handle.close();handle=null;
        const hash=createHash('sha256');
        for await(const chunk of createReadStream(part,{signal}))hash.update(chunk);
        if(hash.digest('hex')!==g.sha256)throw err(502,'The downloaded file did not match the publisher’s checksum, so it was thrown away.');
        signal.throwIfAborted();
        // Same directory / filesystem; link publishes atomically without replacing any existing path.
        try{await link(part,final);}catch(e){if(e.code==='EEXIST')throw err(409,'A file with this name appeared while downloading. Nothing was overwritten.');throw e;}
        state.state='done';
      }catch(e){
        state.state=signal.aborted?'cancelled':'failed';
        state.error=state.state==='cancelled'?'Cancelled. Nothing was installed.':e instanceof InstallError?e.message:'The download failed. Check your internet connection and try again.';
        if(!prepared)preflightError=e instanceof InstallError?e:err(signal.aborted?409:500,state.error);
      }finally{
        await handle?.close().catch(()=>{});
        await rm(part,{force:true}).catch(()=>{});
        state.active=false;
        if(preflightError)reject(preflightError);
        publish();
      }
    })();
    publish();return ready;
  }
  function cancel(id){
    const d=downloads.get(id);
    if(!d?.active||!['downloading','verifying'].includes(d.state))throw err(409,'This download is no longer running.');
    d.controller.abort();return {id};
  }
  async function remove(id,lists){
    if(busy())throw err(409,'Wait for the model installation to finish.');
    const path=await locate(id,lists);
    if(!path)throw err(404,'That file is not installed where Wanderer can manage it.');
    const target=join(trashDir,`${entry(id).file}.${Date.now()}`);
    try{await rename(path,target);}
    catch{throw err(500,`Wanderer could not move the file to the Trash. Delete it yourself if you want it gone: ${path}`);}
    downloads.delete(id);publish();return {id,trashed:target};
  }
  async function removeCheckpoint(filename,lists){
    if(busy())throw err(409,'Wait for the model installation to finish.');
    if(typeof filename!=='string'||filename.length>240||!filename.toLowerCase().endsWith('.safetensors'))throw err(400,'Choose an installed safetensors checkpoint.');
    for(const folder of lists.checkpoints??[]){
      const root=await realpath(folder),candidate=resolve(root,filename);
      if(!candidate.startsWith(root+sep))continue;
      let path;try{if(!(await lstat(candidate)).isFile())continue;path=await realpath(candidate);}catch{continue;}
      if(path!==candidate||!path.startsWith(root+sep))continue;
      const target=join(trashDir,basename(path)+'.'+randomUUID());
      try{await rename(path,target);}catch{throw err(500,'Could not move the checkpoint to Trash. Remove it manually in ComfyUI if needed.');}
      publish();return {filename,trashed:target};
    }
    throw err(404,'Checkpoint not found in the reported ComfyUI folders.');
  }
  return {describe,install,cancel,remove,removeCheckpoint,
    async close(){for(const d of downloads.values())d.controller.abort();await Promise.allSettled([...downloads.values()].map(d=>d.task));},
    wait:id=>downloads.get(id)?.task,
  };
}
