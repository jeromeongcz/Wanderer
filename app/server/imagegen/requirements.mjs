import { randomUUID } from 'node:crypto';
import { ImageGenError } from './comfyui.mjs';
import { modelIds } from './workflow.mjs';

const kinds=['background','character','object'];
const roleOf={background:'Background',character:'Character',object:'Object'};
const err=(status,message,code)=>new ImageGenError(status,message,code);
const text=(value,max,name,{empty=false}={})=>{
  if(typeof value!=='string'||value.length>max||value.includes('\x00')||(!empty&&!value.trim()))throw err(400,`${name} must be text of at most ${max} characters.`);
  return value.trim();
};

/**
 * The visual assets a project needs: one background per environment, one character per cast member, plus anything added by hand.
 * Derived locally from the creative plan (no AI request) and freely editable. Characters and environments are shared by every
 * scene that uses them, so one image serves many scenes instead of being generated again.
 */
export function createRequirements({store,publish,artwork}){
  const {get,all,run,tx}=store;
  store.exec(`CREATE TABLE IF NOT EXISTS asset_requirements (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), key TEXT NOT NULL, kind TEXT NOT NULL,
    name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', model TEXT, required INTEGER NOT NULL DEFAULT 1,
    scenes TEXT NOT NULL DEFAULT '[]', prompt TEXT, negative TEXT, chosen_asset_id TEXT, library_id TEXT, last_error TEXT,
    source TEXT NOT NULL, edited INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL,
    UNIQUE(project_id,key))`);
  const parse=row=>row&&{...row,scenes:JSON.parse(row.scenes),required:!!row.required,edited:!!row.edited};
  const list=()=>all('SELECT * FROM asset_requirements ORDER BY project_id,kind,created').map(parse);
  const one=id=>{const r=parse(get('SELECT * FROM asset_requirements WHERE id=?',id));if(!r)throw err(404,'Asset not found.');return r;};
  const project=id=>{const p=get('SELECT * FROM projects WHERE id=?',id);if(!p)throw err(404,'Project not found.');return p;};
  const sceneIds=projectId=>new Set(all('SELECT id FROM scenes WHERE project_id=?',projectId).map(s=>s.id));
  const cleanScenes=(projectId,value)=>{
    if(!Array.isArray(value)||value.length>40)throw err(400,'Choose the scenes that use this asset.');
    const valid=sceneIds(projectId);
    return [...new Set(value.filter(id=>typeof id==='string'&&valid.has(id)))];
  };
  const keyOf=(kind,name)=>`${kind}:${name.trim().toLowerCase()}`;

  /** Rebuild the list from the plan. Manual edits, models, prompts, optional flags and chosen images are kept. */
  function sync(projectId){
    project(projectId);
    const plan=get('SELECT draft FROM creative_plans WHERE project_id=?',projectId);
    const draft=plan?.draft?JSON.parse(plan.draft):null;
    if(!draft)throw err(409,'Create the creative plan first. The asset list is built from its scenes, characters and environments.','no_plan');
    const links=new Map(all('SELECT position,scene_id FROM creative_links WHERE project_id=?',projectId).map(l=>[l.position,l.scene_id]));
    const wanted=new Map();
    const want=(kind,name,description,sceneId)=>{
      const key=keyOf(kind,name);
      const row=wanted.get(key)??{key,kind,name:name.trim(),description:(description??'').trim(),scenes:[]};
      if(sceneId&&!row.scenes.includes(sceneId))row.scenes.push(sceneId);
      wanted.set(key,row);
    };
    draft.scenes.forEach((shot,i)=>{
      const sceneId=links.get(i)??null;
      if(shot.environment)want('background',shot.environment,draft.environments.find(e=>e.name===shot.environment)?.description,sceneId);
      for(const name of shot.characters??[])want('character',name,draft.characters.find(c=>c.name===name)?.description,sceneId);
    });
    const result={added:0,updated:0,removed:0};
    tx(()=>{
      const now=Date.now();
      for(const w of wanted.values()){
        const old=get('SELECT * FROM asset_requirements WHERE project_id=? AND key=?',projectId,w.key);
        if(!old){
          run('INSERT INTO asset_requirements (id,project_id,key,kind,name,description,scenes,source,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?)',
            randomUUID(),projectId,w.key,w.kind,w.name,w.description,JSON.stringify(w.scenes),'plan',now,now);
          result.added++;
        }else if(old.scenes!==JSON.stringify(w.scenes)||(!old.edited&&old.description!==w.description)){
          run('UPDATE asset_requirements SET scenes=?,description=?,updated=? WHERE id=?',JSON.stringify(w.scenes),old.edited?old.description:w.description,now,old.id);
          result.updated++;
        }
      }
      // Plan-sourced rows that left the plan disappear unless they already hold images.
      for(const row of all("SELECT * FROM asset_requirements WHERE project_id=? AND source='plan'",projectId)){
        if(wanted.has(row.key))continue;
        const used=row.chosen_asset_id||get("SELECT id FROM imagegen_results WHERE requirement_id=? AND state!='discarded'",row.id);
        if(!used){run('DELETE FROM asset_requirements WHERE id=?',row.id);result.removed++;}
      }
    });
    publish();return result;
  }
  function add(projectId,body){
    project(projectId);
    if(!kinds.includes(body.kind))throw err(400,'Choose background, character or object.');
    const name=text(body.name,80,'Name'),key=keyOf(body.kind,name);
    if(get('SELECT id FROM asset_requirements WHERE project_id=? AND key=?',projectId,key))throw err(409,'This asset is already in the list.');
    const id=randomUUID(),now=Date.now();
    run('INSERT INTO asset_requirements (id,project_id,key,kind,name,description,required,scenes,source,edited,created,updated) VALUES (?,?,?,?,?,?,?,?,?,1,?,?)',
      id,projectId,key,body.kind,name,text(body.description??'',600,'Description',{empty:true}),body.required===false?0:1,
      JSON.stringify(cleanScenes(projectId,body.scenes??[])),'manual',now,now);
    publish();return one(id);
  }
  function update(id,body){
    const row=one(id);const sets=[],vals=[];
    const set=(col,v)=>{sets.push(`${col}=?`);vals.push(v);};
    if(body.name!==undefined){const n=text(body.name,80,'Name');set('name',n);set('key',keyOf(row.kind,n));}
    if(body.description!==undefined){set('description',text(body.description,600,'Description',{empty:true}));set('edited',1);}
    if(body.model!==undefined){
      if(body.model!==null&&!modelIds.includes(body.model))throw err(400,'Choose Stable Diffusion XL, Animagine XL or the default.');
      set('model',body.model);
    }
    if(body.required!==undefined)set('required',body.required?1:0);
    if(body.prompt!==undefined)set('prompt',body.prompt===null||body.prompt===''?null:text(body.prompt,4000,'Prompt'));
    if(body.negative!==undefined)set('negative',body.negative===null||body.negative===''?null:text(body.negative,4000,'Negative prompt'));
    if(body.scenes!==undefined)set('scenes',JSON.stringify(cleanScenes(row.project_id,body.scenes)));
    if(!sets.length)return row;
    set('updated',Date.now());
    try{run(`UPDATE asset_requirements SET ${sets.join(',')} WHERE id=?`,...vals,id);}
    catch(e){if(/UNIQUE/.test(String(e.message)))throw err(409,'Another asset already has that name.');throw e;}
    publish();return one(id);
  }
  function remove(id){
    const row=one(id);
    if(row.chosen_asset_id)throw err(409,'This asset has an approved image. Choose another image first, or keep the asset.');
    tx(()=>{
      run("UPDATE imagegen_results SET requirement_id=NULL WHERE requirement_id=?",id);
      run('DELETE FROM asset_requirements WHERE id=?',id);
    });
    publish();return {id};
  }
  /** Adds an existing generated image (for example one made in the Scene picture tab) to this asset's candidates. */
  function adopt(id,body){
    const row=one(id);
    const result=get("SELECT * FROM imagegen_results WHERE id=? AND state!='discarded'",body.resultId);
    if(!result||result.project_id!==row.project_id)throw err(404,'Choose one of this project’s generated images.');
    const owner=result.requirement_id?get('SELECT chosen_asset_id FROM asset_requirements WHERE id=?',result.requirement_id):null;
    if(owner?.chosen_asset_id===result.id)throw err(409,'That image is the approved image of another asset.');
    run('UPDATE imagegen_results SET requirement_id=? WHERE id=?',id,result.id);
    publish();return one(id);
  }
  function setError(id,message){run('UPDATE asset_requirements SET last_error=?,updated=? WHERE id=?',message,Date.now(),id);}
  /**
   * The user's approval of one generated image for an asset: it is saved to the library as an approved item (Background, Character or Other),
   * becomes the asset's chosen image, and a character is linked as a layer to every scene that uses it so the Motion Editor can animate it.
   * A background is never forced onto a scene: use "Use in scene" for that.
   */
  async function approve(id,body){
    const row=one(id);
    const result=get("SELECT * FROM imagegen_results WHERE id=? AND state!='discarded'",body.resultId);
    if(!result||result.project_id!==row.project_id)throw err(404,'Choose one of this asset’s generated images.');
    const meta=JSON.parse(result.meta);
    const entry=await artwork.promote(result.id,{title:text(body.title??row.name,100,'Title'),role:roleOf[row.kind],
      license:meta.rights,tags:['generated',meta.model,row.kind],parent:null});
    artwork.approve(entry.id);
    tx(()=>{
      if(row.library_id&&row.library_id!==entry.id)for(const sceneId of row.scenes)run('DELETE FROM artwork_layers WHERE scene_id=? AND item_id=?',sceneId,row.library_id);
      run('UPDATE asset_requirements SET chosen_asset_id=?,library_id=?,last_error=NULL,updated=? WHERE id=?',result.id,entry.id,Date.now(),id);
      if(row.kind==='character'||row.kind==='object')for(const sceneId of row.scenes)run('INSERT OR IGNORE INTO artwork_layers VALUES (?,?)',sceneId,entry.id);
    });
    publish();return {id,libraryId:entry.id,linkedScenes:row.kind==='character'?row.scenes.length:0};
  }
  return {list,one,sync,add,update,remove,approve,adopt,setError,roleOf};
}
