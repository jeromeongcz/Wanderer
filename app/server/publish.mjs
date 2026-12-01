import { CreativeError } from './creative/providers.mjs';
import { platforms, limits, blankKit } from '../shared/publish.ts';
const err=(status,message)=>new CreativeError(status,message);
const str=(v,max,field)=>{
  if(typeof v!=='string'||v.length>max||v.includes('\x00'))throw err(400,`${field} must be text of at most ${max} characters.`);
  return v.trim();
};
/** Publishing kit per project: manual metadata only. No platform is contacted. */
export function createPublish({store,publish}){
  const {get,all,run}=store;
  store.exec(`CREATE TABLE IF NOT EXISTS publish_kits (
    project_id TEXT PRIMARY KEY REFERENCES projects(id), kit TEXT NOT NULL, version INTEGER NOT NULL, updated INTEGER NOT NULL)`);
  const parse=row=>{try{return {...blankKit,...JSON.parse(row.kit),version:row.version};}catch{return {...blankKit,version:row.version};}};
  const list=()=>Object.fromEntries(all('SELECT * FROM publish_kits').map(r=>[r.project_id,parse(r)]));
  function save(id,body){
    if(!get('SELECT id FROM projects WHERE id=?',id))throw err(404,'Project not found.');
    const current=get('SELECT * FROM publish_kits WHERE project_id=?',id);
    if((body.version??0)!==(current?.version??0))throw err(409,'This kit changed in another action. Reload before saving.');
    const k=body.kit;
    if(!k||typeof k!=='object')throw err(400,'Invalid publishing kit.');
    if(!Array.isArray(k.hashtags)||k.hashtags.length>limits.hashtags)throw err(400,`Use at most ${limits.hashtags} hashtags.`);
    const hashtags=k.hashtags.map(h=>{
      const t=str(h,41,'Hashtag');if(!/^#[\p{L}\p{N}_]{1,40}$/u.test(t))throw err(400,'Hashtags use letters, numbers and underscores.');return t;});
    let thumbnailAssetId=null;
    if(k.thumbnailAssetId!=null){
      thumbnailAssetId=str(k.thumbnailAssetId,64,'Thumbnail');
      const ok=get(`SELECT assets.id FROM assets JOIN scenes ON scenes.id=assets.scene_id WHERE assets.id=? AND scenes.project_id=? AND assets.mime LIKE 'image/%'`,thumbnailAssetId,id);
      if(!ok)throw err(400,'Choose an image from this project as the thumbnail.');
    }
    const meta={};
    for(const p of platforms){
      const m=k.platforms?.[p];
      const max=p==='tiktok'||p==='instagram'?limits.tiktok:p==='facebook'?limits.facebook:limits.youtubeText;
      meta[p]={title:str(m?.title??'',limits.title,'Platform title'),text:str(m?.text??'',max,'Platform text')};
    }
    const kit={title:str(k.title??'',limits.title,'Title'),description:str(k.description??'',limits.description,'Description'),hashtags,thumbnailAssetId,platforms:meta};
    const version=(current?.version??0)+1;
    run(`INSERT INTO publish_kits VALUES (?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET kit=excluded.kit,version=excluded.version,updated=excluded.updated`,
      id,JSON.stringify(kit),version,Date.now());
    publish();
    return {...kit,version};
  }
  return {list,save};
}
