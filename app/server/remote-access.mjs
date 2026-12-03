import {loadEnvFile} from 'node:process';

const dns='[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const hostname=new RegExp('^'+dns+'(?:\\.'+dns+')+(?::[1-9][0-9]{0,4})?$','i');
const entries=value=>value?.trim()?value.split(',').map(x=>x.trim()):[];
const fail=name=>{throw new Error('Invalid '+name+'. Use comma-separated exact DNS hosts and matching HTTPS origins.');};

export function loadLocalEnvironment(path){
  try{loadEnvFile(path);}
  catch(e){if(e?.code!=='ENOENT')throw e;}
}
export function readPort(value){
  if(value===undefined)return 4317;
  if(!/^[1-9][0-9]{0,4}$/.test(value)||Number(value)>65535)throw new Error('WANDERER_PORT must be an integer from 1 to 65535.');
  return Number(value);
}
export function readRemoteAccess(env=process.env){
  const hosts=new Set(),origins=new Set();
  const labels=entries(env.WANDERER_ALLOWED_HOSTS);
  for(const raw of labels){
    const host=raw.toLowerCase();
    if(host.length>259||!hostname.test(host))fail('WANDERER_ALLOWED_HOSTS');
    let parsed;
    try{parsed=new URL('https://'+host);}catch{fail('WANDERER_ALLOWED_HOSTS');}
    if(parsed.host!==host||parsed.hostname.length>253||/^[0-9.]+$/.test(parsed.hostname))fail('WANDERER_ALLOWED_HOSTS');
    hosts.add(host);
  }
  for(const raw of entries(env.WANDERER_ALLOWED_ORIGINS)){
    let origin;
    try{origin=new URL(raw);}catch{fail('WANDERER_ALLOWED_ORIGINS');}
    if(origin.protocol!=='https:'||origin.origin!==raw.toLowerCase()||!hosts.has(origin.host))fail('WANDERER_ALLOWED_ORIGINS');
    origins.add(origin.origin);
  }
  if(hosts.size!==origins.size)fail('WANDERER_ALLOWED_HOSTS / WANDERER_ALLOWED_ORIGINS');
  return {hosts,origins};
}

export function requestAccess({headers,method},port,development,remote){
  const host=headers.host?.toLowerCase();
  const local=host===`127.0.0.1:${port}`||host===`localhost:${port}`;
  if(!local&&!remote.hosts.has(host))return 'host';
  if(method!=='POST')return null;
  if(headers['x-wanderer']!=='1')return 'origin';
  const origin=headers.origin;
  if(!local)return origin===`https://${host}`&&remote.origins.has(origin)?null:'origin';
  // Vite development uses a separate loopback origin. Do not let a remote origin write to loopback.
  const localOrigins=[`http://127.0.0.1:${port}`,`http://localhost:${port}`];
  if(development)localOrigins.push('http://127.0.0.1:5173','http://localhost:5173');
  return !origin||localOrigins.includes(origin)?null:'origin';
}
