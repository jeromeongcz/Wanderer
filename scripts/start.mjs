import {execFile} from 'node:child_process';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {start} from '../app/server/index.mjs';
import {loadLocalEnvironment,readPort} from '../app/server/remote-access.mjs';

const exec=promisify(execFile);
const root=fileURLToPath(new URL('../',import.meta.url));
loadLocalEnvironment(join(root,'.env'));
const port=readPort(process.env.WANDERER_PORT);
const sharedWorkspace=resolve(root,'../Wanderer/workspace');
const dir=resolve(root,process.env.WANDERER_DATA_DIR||(existsSync(sharedWorkspace)?sharedWorkspace:'workspace'));
const database=join(dir,'wanderer.sqlite');

async function lsof(args){
  try{return (await exec('lsof',args)).stdout.trim();}
  catch(error){if(error.code===1)return '';throw error;}
}
async function listener(){
  const output=await lsof(['-nP',`-tiTCP:${port}`,'-sTCP:LISTEN']);
  const pids=[...new Set(output.split(/\s+/).filter(Boolean).map(Number))];
  if(pids.length>1)throw new Error(`Several processes use port ${port}; stop them manually.`);
  return pids[0]??null;
}
async function stopOwnedServer(){
  const pid=await listener();
  if(!pid)return;
  const command=(await exec('ps',['-p',String(pid),'-o','command='])).stdout.trim();
  const olderCheckout=resolve(root,'../Wanderer-super-simple/app/server/index.mjs');
  if(dir===sharedWorkspace&&command.includes(olderCheckout)){
    const service=`gui/${process.getuid()}/com.wanderer.super-simple`;
    const details=(await exec('launchctl',['print',service])).stdout;
    if(!details.includes(`pid = ${pid}`)||!details.includes(`WANDERER_DATA_DIR=${dir}`)||!details.includes(olderCheckout))
      throw new Error(`Port ${port} uses a Wanderer service that could not be verified. Stop it manually before starting this checkout.`);
    console.log('Stopping the older Wanderer-super-simple service…');
    await exec('launchctl',['bootout',service]);
    for(let attempt=0;attempt<60;attempt++){
      if(!await listener())return;
      await delay(250);
    }
    throw new Error(`The older Wanderer service did not release port ${port}.`);
  }
  const files=(await lsof(['-nP','-Fn','-p',String(pid)])).split('\n');
  if(!files.includes('n'+database)&&!files.includes('n'+database+'-wal')&&!files.includes('n'+database+'-shm'))
    throw new Error(`Port ${port} belongs to another app or Wanderer workspace. Stop it manually before starting this one.`);
  const expected=resolve(root,'app/server/index.mjs');
  if(command.includes('/app/server/index.mjs')&&!command.includes(expected))
    throw new Error(`Port ${port} is running a different Wanderer checkout. Start that checkout instead; this one will not stop it.`);
  const livePage=await fetch(`http://127.0.0.1:${port}`,{signal:AbortSignal.timeout(3000)});
  const localPage=await readFile(join(root,'dist','index.html'),'utf8');
  if(!livePage.ok||(await livePage.text()).trim()!==localPage.trim())
    throw new Error(`Port ${port} is serving a different Wanderer checkout. Start that checkout instead; this one will not stop it.`);
  console.log(`Stopping this Wanderer server (${pid})…`);
  process.kill(pid,'SIGTERM');
  for(let attempt=0;attempt<60;attempt++){
    if(!await listener())return;
    await delay(250);
  }
  throw new Error(`Wanderer did not release port ${port}. Stop process ${pid} manually and try again.`);
}

await stopOwnedServer();
const server=await start({port,dir});
const url=`http://127.0.0.1:${server.port}`;
console.log(`Wanderer is ready at ${url}`);
if(process.env.WANDERER_NO_BROWSER!=='1'){
  try{await exec('open',[url]);}
  catch(error){console.warn(`Could not open the browser automatically: ${error.message}`);}
}
let closing=false;
function close(){
  if(closing)return;
  closing=true;
  void server.close().catch(error=>{console.error(error);process.exitCode=1;});
}
process.once('SIGINT',close);
process.once('SIGTERM',close);
