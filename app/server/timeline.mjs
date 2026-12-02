import { randomUUID } from 'node:crypto';
import { CreativeError } from './creative/providers.mjs';
const err=(status,message)=>new CreativeError(status,message);
const text=value=>{
  if(typeof value!=='string'||!value.trim()||value.length>100||/[\x00-\x1f]/.test(value))throw err(400,'Enter a scene title (1–100 characters).');
  return value.trim();
};
const valid=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;

export function createTimeline({store,publish}){
  const {get,all,run,tx}=store;
  store.exec(`
    CREATE TABLE IF NOT EXISTS timeline_cursor(
      project_id TEXT PRIMARY KEY REFERENCES projects(id), cursor INTEGER NOT NULL, version INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS timeline_history(
      project_id TEXT NOT NULL REFERENCES projects(id), seq INTEGER NOT NULL, document TEXT NOT NULL,
      label TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(project_id,seq)
    );
    CREATE TABLE IF NOT EXISTS timeline_managed(
      project_id TEXT NOT NULL REFERENCES projects(id), scene_id TEXT NOT NULL REFERENCES scenes(id), PRIMARY KEY(project_id,scene_id)
    );
  `);
  const scenes=id=>all('SELECT s.* FROM scenes s LEFT JOIN creative_links c ON c.scene_id=s.id LEFT JOIN creative_scene_keys k ON k.scene_id=s.id WHERE s.project_id=? AND (k.present IS NULL OR k.present=1) ORDER BY c.position IS NOT NULL,c.position,s.created,s.rowid',id);
  const defaults=s=>({id:s.id,title:null,duration:null,trimIn:0});
  const position=id=>get('SELECT * FROM timeline_cursor WHERE project_id=?',id);
  const revision=(id,seq)=>get('SELECT * FROM timeline_history WHERE project_id=? AND seq=?',id,seq);
  function read(id){
    const known=scenes(id),pos=position(id);
    if(!pos)return {version:0,cursor:0,entries:known.map(defaults),history:[]};
    const active=new Set(known.map(s=>s.id));
    const stored=JSON.parse(revision(id,pos.cursor).document).filter(e=>active.has(e.id));
    const managed=new Set(all('SELECT scene_id FROM timeline_managed WHERE project_id=?',id).map(x=>x.scene_id));
    const entries=[...stored,...known.filter(x=>!managed.has(x.id)&&!stored.some(s=>s.id===x.id)).map(defaults)];
    const history=all('SELECT seq,label,created FROM timeline_history WHERE project_id=? ORDER BY seq DESC LIMIT 100',id);
    return {version:pos.version,cursor:pos.cursor,entries,history};
  }
  function selected(id){
    const map=new Map(scenes(id).map(s=>[s.id,s]));
    return read(id).entries.flatMap(e=>{
      const s=map.get(e.id);
      return s?[{...s,title:e.title??s.title,duration:e.duration,trim_in:e.trimIn}]:[];
    });
  }
  function ensure(id,c){
    if(!position(id)){
      run('INSERT INTO timeline_cursor VALUES (?,?,?)',id,0,0);
      run('INSERT INTO timeline_history VALUES (?,?,?,?,?)',id,0,JSON.stringify(c.entries),'Initial timeline',Date.now());
      for(const e of c.entries)run('INSERT OR IGNORE INTO timeline_managed VALUES (?,?)',id,e.id);
    }else{
      // Scenes added from another workflow step remain visible across edits.
      run('UPDATE timeline_history SET document=? WHERE project_id=? AND seq=?',JSON.stringify(c.entries),id,c.cursor);
    }
  }
  function copy(from,to){
    run('INSERT OR IGNORE INTO artwork_layers SELECT ?,item_id FROM artwork_layers WHERE scene_id=?',to,from);
    run('INSERT OR IGNORE INTO scene_motion SELECT ?,spec,1,approved,fingerprint FROM scene_motion WHERE scene_id=?',to,from);
    run('INSERT OR IGNORE INTO scene_sound SELECT ?,spec,1 FROM scene_sound WHERE scene_id=?',to,from);
    for(const a of all('SELECT * FROM sound_tracks WHERE scene_id=?',from))
      run('INSERT INTO sound_tracks VALUES (?,?,?,?,?,?,?,?,?)',randomUUID(),to,a.slot,a.asset_id,a.duration,a.phones,a.captions,a.text,a.cache_key);
  }
  function perform(id,body){
    if(!get('SELECT id FROM projects WHERE id=?',id))throw err(404,'Project not found.');
    const c=read(id);
    if(body.version!==c.version)throw err(409,'This timeline changed. Refresh it before editing.');
    const current=selected(id),index=c.entries.findIndex(e=>e.id===body.sceneId);
    if(['edit','duplicate','archive','move'].includes(body.op)&&index<0)throw err(404,'Scene not on this timeline.');
    let selection=null;
    tx(()=>{
      ensure(id,c);
      const nextVersion=c.version+1;
      if(body.op==='undo'||body.op==='redo'){
        const seq=c.cursor+(body.op==='undo'?-1:1);
        if(!revision(id,seq))throw err(409,'No further edit to '+body.op+'.');
        run('UPDATE timeline_cursor SET cursor=?,version=? WHERE project_id=?',seq,nextVersion,id);
      }else{
        let entries=[...c.entries],label='';
        if(body.op==='reorder'){
          if(!Array.isArray(body.order)||body.order.length!==entries.length||new Set(body.order).size!==entries.length)
            throw err(400,'Invalid scene order.');
          const old=new Map(entries.map(e=>[e.id,e]));
          if(body.order.some(e=>!old.has(e)))throw err(400,'Scene order contains an unknown scene.');
          entries=body.order.map(e=>old.get(e));label='Reordered scenes';
        }else if(body.op==='move'){
          if(![-1,1].includes(body.direction))throw err(400,'Invalid scene direction.');
          const k=index+body.direction;
          if(k<0||k>=entries.length)throw err(409,'This scene is at the end of the timeline.');
          [entries[k],entries[index]]=[entries[index],entries[k]];label='Moved scene';selection=body.sceneId;
        }else if(body.op==='edit'){
          const s=current[index],title=text(body.title);
          if(!(body.duration===null||valid(body.duration,.25,60))||!valid(body.trimIn,0,600))
            throw err(400,'Use a duration up to 60s and a valid source offset.');
          if(body.trimIn>0){
            const media=get('SELECT mime FROM assets WHERE id=?',s.asset_id);
            if(!media?.mime.startsWith('video/'))throw err(400,'Source offset is only for imported video clips.');
            if(body.duration===null)throw err(400,'Set an explicit duration when trimming an imported video.');
          }
          entries[index]={id:s.id,title,duration:body.duration,trimIn:body.trimIn};
          label='Edited scene timing';selection=s.id;
        }else if(body.op==='add'||body.op==='duplicate'){
          if(entries.length>=40)throw err(409,'This timeline already has 40 scenes.');
          const src=body.op==='duplicate'?current[index]:null,now=Date.now();
          selection=randomUUID();
          const title=text(src?src.title.slice(0,92)+' (copy)':body.title);
          run('INSERT INTO scenes VALUES (?,?,?,?,?)',selection,id,title,src?.asset_id??null,now);
          run('INSERT INTO timeline_managed VALUES (?,?)',id,selection);
          if(src){
            copy(src.id,selection);
            entries.splice(index+1,0,{...entries[index],id:selection,title:null});
            label='Duplicated scene';
          }else{
            entries.push({id:selection,title:null,duration:null,trimIn:0});
            label='Added scene';
          }
        }else if(body.op==='archive'){
          run('INSERT OR IGNORE INTO timeline_managed VALUES (?,?)',id,body.sceneId);
          entries.splice(index,1);label='Removed scene from timeline';
        }else if(body.op==='restore'){
          if(!Number.isSafeInteger(body.seq)||body.seq<0)throw err(400,'Choose a saved timeline version.');
          const previous=revision(id,body.seq);
          if(!previous)throw err(404,'Saved timeline version not found.');
          entries=JSON.parse(previous.document);label='Restored '+previous.label.toLowerCase();
        }else throw err(400,'Unknown scene editor action.');
        // Undo moves the cursor and does not delete any source bytes. A new edit from
        // an earlier revision discards redo entries, not media, notes or scene rows.
        run('DELETE FROM timeline_history WHERE project_id=? AND seq>?',id,c.cursor);
        run('INSERT INTO timeline_history VALUES (?,?,?,?,?)',id,c.cursor+1,JSON.stringify(entries),label,Date.now());
        run('UPDATE timeline_cursor SET cursor=?,version=? WHERE project_id=?',c.cursor+1,nextVersion,id);
      }
      run('UPDATE projects SET updated=? WHERE id=?',Date.now(),id);
    });
    publish();return {...read(id),selection};
  }
  return {read,selected,perform,
    list:()=>Object.fromEntries(all('SELECT id FROM projects').map(p=>[p.id,read(p.id)])),
    allScenes:()=>all('SELECT id FROM projects ORDER BY rowid').flatMap(p=>selected(p.id))};
}
