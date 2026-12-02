import { CreativeError } from './creative/providers.mjs';
import { actions,cameras,entrances,motionDefault } from '../shared/motion.ts';
const err=(status,message)=>new CreativeError(status,message);
const field=(num,lo,hi)=>typeof num==='number'&&Number.isFinite(num)&&num>=lo&&num<=hi;
export function validateMotion(raw,allowed){
  if(!raw||!field(raw.seconds,1,60)||!Number.isInteger(raw.seconds)||!cameras.includes(raw.camera)||!Array.isArray(raw.tracks)||raw.tracks.length>6)
    throw err(400,'Set a valid duration (1–60 seconds), camera and up to six tracks.');
  const tracks=raw.tracks.map(t=>{
    if(!t||typeof t.id!=='string'||!/^[a-z0-9-]{1,42}$/i.test(t.id)||!allowed.has(t.source)||
      !field(t.x,.05,.95)||!field(t.y,.05,.95)||!field(t.size,.06,.9)||!field(t.intensity,0,2)||!field(t.speed,.25,3)||
      !actions.includes(t.action)||!entrances.includes(t.intro)||!entrances.includes(t.outro))
      throw err(400,'A motion track uses an invalid or unlinked subject or value.');
    return {id:t.id,source:t.source,x:t.x,y:t.y,size:t.size,action:t.action,intensity:t.intensity,speed:t.speed,intro:t.intro,outro:t.outro};
  });
  if(new Set(tracks.map(x=>x.id)).size!==tracks.length)throw err(400,'Motion tracks need unique identifiers.');
  return {seconds:raw.seconds,camera:raw.camera,tracks};
}
export function createMotion({store,publish}){
  const {get,all,run}=store;
  store.exec(`CREATE TABLE IF NOT EXISTS scene_motion(
    scene_id TEXT PRIMARY KEY REFERENCES scenes(id),spec TEXT NOT NULL,version INTEGER NOT NULL,
    approved INTEGER,fingerprint TEXT);`);
  const sBy=id=>get('SELECT * FROM scenes WHERE id=?',id);
  const links=id=>all(`SELECT l.id,l.role,a.mime FROM artwork_layers b JOIN library_entries l ON l.id=b.item_id
    JOIN assets a ON a.id=l.asset_id WHERE b.scene_id=? AND l.approved IS NOT NULL ORDER BY l.id`,id);
  function snapshot(s){return JSON.stringify([s.asset_id,links(s.id).map(x=>x.id)]);}
  function read(id){
    const s=sBy(id);if(!s)throw err(404,'Scene not found.');
    const row=get('SELECT * FROM scene_motion WHERE scene_id=?',id);
    return row?{version:row.version,spec:JSON.parse(row.spec),approved:row.approved,
      stale:!!row.approved&&row.fingerprint!==snapshot(s)}:{version:0,spec:motionDefault,approved:null,stale:false};
  }
  function save(id,b,approve=false){
    const s=sBy(id);if(!s)throw err(404,'Scene not found.');
    const old=read(id);
    if(b.version!==old.version)throw err(409,'Motion changed; reopen the saved edit first.');
    const allowed=new Set(['koi',...links(id).filter(x=>(x.role==='Character'||x.role==='Object')&&x.mime.startsWith('image/')).map(x=>x.id)]);
    const spec=validateMotion(b.spec,allowed),at=approve?Date.now():null;
    run(`INSERT INTO scene_motion VALUES(?,?,?,?,?) ON CONFLICT(scene_id) DO UPDATE SET
      spec=excluded.spec,version=excluded.version,approved=excluded.approved,fingerprint=excluded.fingerprint`,
      id,JSON.stringify(spec),old.version+1,at,approve?snapshot(s):null);
    publish();return read(id);
  }
  return {read,save,list:()=>Object.fromEntries(all('SELECT scene_id FROM scene_motion').map(s=>[s.scene_id,read(s.scene_id)]))};
}
