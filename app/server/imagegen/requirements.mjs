import { createHash, randomUUID } from 'node:crypto';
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
  if(!all('PRAGMA table_info(asset_requirements)').some(c=>c.name==='identity_source'))store.exec('ALTER TABLE asset_requirements ADD COLUMN identity_source TEXT');
  store.exec(`CREATE TABLE IF NOT EXISTS imagegen_reference_versions(
    requirement_id TEXT NOT NULL, asset_id TEXT NOT NULL, library_id TEXT NOT NULL, version INTEGER NOT NULL, metadata TEXT NOT NULL,
    created INTEGER NOT NULL, PRIMARY KEY(requirement_id,version))`);
  const draftFor=id=>{const row=get('SELECT draft FROM creative_plans WHERE project_id=?',id);return row?.draft?JSON.parse(row.draft):null;};
  const normalize=value=>String(value??'').trim().replace(/\s+/g,' ');
  const physical={
    character:['Ethnicity and race','Physical appearance','Anatomy and proportions','Facial characteristics','Hair','Clothing','Accessories','Appearance restrictions'],
    background:['Location description','Architecture','Landscape','Color palette','Environmental details'],
    object:['Materials','Colors','Relative scale'],
  };
  function revision(row,draft=draftFor(row.project_id)){
    const roster=row.kind==='character'?draft?.characters:row.kind==='background'?draft?.environments:draft?.props;
    const subject=roster?.find(x=>keyOf(row.kind,x.name)===row.key),spec=subject?.identity??subject;
    const fields=physical[row.kind]??[],legacyFields=row.kind==='character'?fields.filter(k=>k!=='Ethnicity and race'):fields;
    const identity=[row.kind,spec?.id??row.id,normalize(subject?.description),normalize(row.edited||!subject?row.description:''),
      normalize(row.prompt),normalize(row.negative),legacyFields.map(k=>normalize(spec?.fields?.[k]))];
    const ethnicity=normalize(spec?.fields?.['Ethnicity and race']);
    if(ethnicity)identity.push(ethnicity);
    return createHash('sha256').update(JSON.stringify(identity)).digest('hex').slice(0,32);
  }
  const versionsFor=id=>all('SELECT * FROM imagegen_reference_versions WHERE requirement_id=? ORDER BY version DESC',id)
    .map(v=>({...v,metadata:JSON.parse(v.metadata)}));
  function state(row,draft=draftFor(row.project_id)){
    const owner=row.identity_source?get('SELECT * FROM asset_requirements WHERE id=? AND project_id=?',row.identity_source,row.project_id):row;
    if(!owner)return {stale:true,key:null};
    const current=revision(owner,draft);
    const version=versionsFor(owner.id).find(v=>v.asset_id===owner.chosen_asset_id&&v.library_id===owner.library_id);
    const approved=!!owner.library_id&&!!get('SELECT l.approved FROM library_entries l JOIN assets a ON a.id=l.asset_id WHERE l.id=? AND a.id=?',owner.library_id,owner.chosen_asset_id)?.approved;
    const selectedStyle=JSON.parse(get('SELECT config FROM creative_plans WHERE project_id=?',row.project_id)?.config??'{}').renderingStyle;
    const styleChanged=!!selectedStyle&&!!version?.metadata.renderingStyle&&selectedStyle!==version.metadata.renderingStyle;
    const stale=!!owner.chosen_asset_id&&(!approved||styleChanged||!!version?.metadata.identityRevision&&version.metadata.identityRevision!==current);
    return {owner,version,current,approved,stale,key:stale?'stale:'+current:approved&&!version?.metadata.legacyIdentity?'reference:'+owner.library_id:null};
  }
  function readiness(row,draft){
    const status=state(row,draft),owner=status.owner??row;
    const candidates=all("SELECT meta FROM imagegen_results WHERE requirement_id=? AND state!='discarded'",owner.id).map(x=>JSON.parse(x.meta));
    const current=candidates.filter(x=>x.identityRevision?x.identityRevision===status.current:!status.stale);
    const usable=current.some(x=>!x.inspection?.blocking?.length);
    return status.approved&&!status.stale?'approved':usable?'review':status.stale?'outdated':
      (owner.last_error||current.length)?'failed':'missing';
  }
  const parse=(row,draft)=>row&&{...row,scenes:JSON.parse(row.scenes),required:!!row.required,edited:!!row.edited,
    referenceStatus:readiness(row,draft),identityRevision:revision(row,draft),referenceStale:state(row,draft).stale,versions:versionsFor(row.id)};
  const list=()=>{const drafts=new Map();return all('SELECT * FROM asset_requirements ORDER BY project_id,kind,created').map(row=>{
    if(!drafts.has(row.project_id))drafts.set(row.project_id,draftFor(row.project_id));
    return parse(row,drafts.get(row.project_id));
  });};
  const one=id=>{const r=parse(get('SELECT * FROM asset_requirements WHERE id=?',id));if(!r)throw err(404,'Asset not found.');return r;};
  const project=id=>{const p=get('SELECT * FROM projects WHERE id=?',id);if(!p)throw err(404,'Project not found.');return p;};
  const sceneIds=projectId=>new Set(all('SELECT id FROM scenes WHERE project_id=?',projectId).map(s=>s.id));
  const cleanScenes=(projectId,value)=>{
    if(!Array.isArray(value)||value.length>40)throw err(400,'Choose the scenes that use this asset.');
    const valid=sceneIds(projectId);
    return [...new Set(value.filter(id=>typeof id==='string'&&valid.has(id)))];
  };
  const keyOf=(kind,name)=>`${kind}:${name.trim().toLowerCase()}`;

  // Bind only each previously selected reference on first upgrade. Do not assert what unselected historical images depict.
  store.exec('CREATE TABLE IF NOT EXISTS imagegen_identity_migration (id INTEGER PRIMARY KEY CHECK(id=1))');
  if(!get('SELECT id FROM imagegen_identity_migration WHERE id=1'))tx(()=>{
    for(const row of all('SELECT * FROM asset_requirements WHERE chosen_asset_id IS NOT NULL AND library_id IS NOT NULL')){
      const seen=versionsFor(row.id),current=seen.find(v=>v.asset_id===row.chosen_asset_id&&v.library_id===row.library_id);
      const metadata=JSON.stringify({...current?.metadata,identityRevision:revision(row),legacyIdentity:true});
      if(current)run('UPDATE imagegen_reference_versions SET metadata=? WHERE requirement_id=? AND version=?',metadata,row.id,current.version);
      else run('INSERT INTO imagegen_reference_versions VALUES (?,?,?,?,?,?)',row.id,row.chosen_asset_id,row.library_id,(seen[0]?.version??0)+1,metadata,row.updated);
    }
    run('INSERT INTO imagegen_identity_migration VALUES (1)');
  });

  /** Rebuild the list from the plan. Manual edits, models, prompts, optional flags and chosen images are kept. */
  function sync(projectId,{addOnly=false,notify=true}={}){
    project(projectId);
    const plan=get('SELECT draft FROM creative_plans WHERE project_id=?',projectId);
    const draft=plan?.draft?JSON.parse(plan.draft):null;
    if(!draft)throw err(409,'Create the creative plan first. The asset list is built from its scenes, characters and environments.','no_plan');
    const links=new Map(all('SELECT position,scene_id FROM creative_links WHERE project_id=?',projectId).map(l=>[l.position,l.scene_id]));
    const wanted=new Map();
    const want=(kind,name,description,sceneId,required=true)=>{
      const key=keyOf(kind,name);
      const row=wanted.get(key)??{key,kind,name:name.trim(),description:(description??'').trim(),scenes:[],required:false};
      row.required ||= required;
      if(sceneId&&!row.scenes.includes(sceneId))row.scenes.push(sceneId);
      wanted.set(key,row);
    };
    draft.scenes.forEach((shot,i)=>{
      const sceneId=links.get(i)??null;
      if(shot.environment)want('background',shot.environment,draft.environments.find(e=>e.name===shot.environment)?.description,sceneId);
      for(const name of shot.characters??[])want('character',name,draft.characters.find(c=>c.name===name)?.description,sceneId);
      for(const q of shot.production?.shots??[]){
        // Full-frame object appearances are declared on the shot and visual states,
        // not necessarily as standalone object sequences.
        for(const prop of draft.props??[])if((q.objectIds??[]).includes(prop.id)||(q.sequences??[]).some(seq=>seq.stateDirections?.some(d=>d.primaryConditioningId===prop.id||d.visibleSubjectIds?.includes(prop.id)))){
          // Visibility alone must not add a new mandatory conditioning dependency.
          // Explicit primary conditioning is enforced by the production resolver.
          want('object',prop.name,prop.description??Object.values(prop.fields??{}).join('; '),sceneId,false);
        }
        for(const seq of q.sequences??[]){
        const char=draft.characters.find(c=>c.identity?.id===seq.subjectId);
        const env=draft.environments.find(c=>c.identity?.id===seq.subjectId);
        const prop=draft.props?.find(c=>c.id===seq.subjectId);
        if(char)want('character',char.name,char.description,sceneId);
        if(env)want('background',env.name,env.description,sceneId);
        if(prop)want('object',prop.name,prop.description??Object.values(prop.fields??{}).join('; '),sceneId);
        }
      }
    });
    const result={added:0,updated:0,removed:0};
    tx(()=>{
      const now=Date.now();
      for(const w of wanted.values()){
        const old=get('SELECT * FROM asset_requirements WHERE project_id=? AND key=?',projectId,w.key);
        if(!old){
          run('INSERT INTO asset_requirements (id,project_id,key,kind,name,description,scenes,source,created,updated,required) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            randomUUID(),projectId,w.key,w.kind,w.name,w.description,JSON.stringify(w.scenes),'plan',now,now,w.required?1:0);
          result.added++;
        }else if(!addOnly&&(old.scenes!==JSON.stringify(w.scenes)||(!old.edited&&old.description!==w.description))){
          run('UPDATE asset_requirements SET scenes=?,description=?,updated=? WHERE id=?',JSON.stringify(w.scenes),old.edited?old.description:w.description,now,old.id);
          result.updated++;
        }
      }
      // Plan-sourced rows that left the plan disappear unless they already hold images.
      if(!addOnly)for(const row of all("SELECT * FROM asset_requirements WHERE project_id=? AND source='plan'",projectId)){
        if(wanted.has(row.key))continue;
        const used=row.chosen_asset_id||get("SELECT id FROM imagegen_results WHERE requirement_id=? AND state!='discarded'",row.id);
        if(!used){run('DELETE FROM asset_requirements WHERE id=?',row.id);result.removed++;}
      }
    });
    if(notify)publish();return result;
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
      if(body.model!==null&&(typeof body.model!=='string'||body.model.length>240||(!modelIds.includes(body.model)&&(!/^[\w .()\/\\-]+\.safetensors$/i.test(body.model)||body.model.split(/[\\/]/).includes('..')))))throw err(400,'Choose Stable Diffusion XL, Animagine XL or the default.');
      set('model',body.model);
    }
    if(body.identitySource!==undefined){
      if(body.identitySource!==null){const target=one(body.identitySource);if(target.project_id!==row.project_id||target.kind!==row.kind||target.id===id||target.identity_source)throw err(400,'Share identity with an original reference of the same kind in this project.');
        if(get('SELECT id FROM asset_requirements WHERE identity_source=?',id))throw err(400,'This reference already provides another identity.');}
      set('identity_source',body.identitySource);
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
    if(get('SELECT id FROM asset_requirements WHERE identity_source=?',id))throw err(409,'Other characters share this visual identity. Unlink them before removing the reference.');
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
    if(row.identity_source)throw err(409,'Approve the reference on the shared identity owner.');
    const identityRevision=row.identityRevision;
    if(meta.identityRevision&&meta.identityRevision!==identityRevision&&body.confirmCurrentIdentity!==true)throw err(409,'This image was generated for an older appearance. Generate a new reference or explicitly confirm this image still matches.');
    if(meta.inspection?.blocking?.length)throw err(422,'This image failed technical inspection. Generate or import a valid replacement.');
    const entry=await artwork.promote(result.id,{title:text(body.title??row.name,100,'Title'),role:roleOf[row.kind],
      license:meta.rights,tags:['generated',meta.model,row.kind],parent:null});
    if(one(id).identityRevision!==identityRevision||one(id).identity_source)throw err(409,'The identity changed while approving. Review the current reference again.');
    artwork.approve(entry.id);
    tx(()=>{
      if(row.library_id&&row.library_id!==entry.id)for(const sceneId of row.scenes)run('DELETE FROM artwork_layers WHERE scene_id=? AND item_id=?',sceneId,row.library_id);
      const version=(get('SELECT MAX(version) AS n FROM imagegen_reference_versions WHERE requirement_id=?',id)?.n??0)+1;
      run('INSERT INTO imagegen_reference_versions VALUES (?,?,?,?,?,?)',id,result.id,entry.id,version,JSON.stringify({...meta,scenes:row.scenes,identity:row.key,identityRevision,legacyIdentity:false}),Date.now());
      run('UPDATE asset_requirements SET chosen_asset_id=?,library_id=?,last_error=NULL,updated=? WHERE id=?',result.id,entry.id,Date.now(),id);
      if(row.kind==='character'||row.kind==='object')for(const sceneId of row.scenes)run('INSERT OR IGNORE INTO artwork_layers VALUES (?,?)',sceneId,entry.id);
    });
    publish();return {id,libraryId:entry.id,linkedScenes:row.kind==='character'?row.scenes.length:0};
  }
  function referenceFor(projectId,kind,name){
    const row=get('SELECT * FROM asset_requirements WHERE project_id=? AND key=?',projectId,keyOf(kind,name));
    if(!row)return null;
    const {owner,approved,stale}=state(row);
    return approved&&!stale&&owner?.chosen_asset_id?parse(owner):null;
  }
  function dependencyKeys(projectId,draft){
    const result=new Map();
    for(const row of all('SELECT * FROM asset_requirements WHERE project_id=?',projectId)){
      const value=state(row,draft);
      if(value.key)result.set(row.key,value.key);
    }
    return result;
  }
  function staleLibrary(projectId,id){
    const rows=all(`SELECT * FROM asset_requirements r WHERE r.project_id=? AND
      (r.library_id=? OR EXISTS(SELECT 1 FROM imagegen_reference_versions v WHERE v.requirement_id=r.id AND v.library_id=?))`,projectId,id,id);
    return rows.some(row=>{
      if(row.library_id===id&&!row.identity_source)return state(row).stale;
      const old=versionsFor(row.id).find(v=>v.library_id===id)?.metadata.identityRevision;
      return !!old&&old!==revision(row);
    });
  }
  return {referenceFor,dependencyKeys,staleLibrary,list,one,sync,add,update,remove,approve,adopt,setError,roleOf};
}
