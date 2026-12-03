import { CreativeError } from './creative/providers.mjs';
const err=(status,message)=>new CreativeError(status,message);
const FIRST=['Approve the creative plan in Creative Studio first.','Every scene needs artwork and approved motion in Visuals & Animation first.','Approve the composition in Compose and Refine first.'];

/**
 * Workflow gates. A step can be opened only when every earlier step is approved:
 *  1 Visuals & Animation  <- the creative plan is approved
 *  2 Compose and Refine   <- every scene has media and approved, current motion
 *  3 Export & Publish     <- the composition is approved for the current timeline
 * Going back is always allowed. Rules live here so the browser cannot skip them.
 */
export function createGates({store,publish,creative,motion,timeline,sequences=null}){
  const {get,all,run}=store;
  store.exec(`CREATE TABLE IF NOT EXISTS compose_approvals (
    project_id TEXT PRIMARY KEY REFERENCES projects(id), version INTEGER NOT NULL, approved INTEGER NOT NULL)`);
  function status(id){
    const plan=creative.read(id).approved!=null;
    if(sequences?.has(id)){const {visuals,compose}=sequences.approvalStatus(id);return {plan,visuals,compose};}
    const scenes=timeline.selected(id);
    const visuals=plan&&scenes.length>0&&scenes.every(s=>{
      if(!s.asset_id)return false;
      const m=motion.read(s.id);
      return m.approved!=null&&!m.stale;
    });
    const row=get('SELECT version FROM compose_approvals WHERE project_id=?',id);
    const compose=visuals&&!!row&&row.version===timeline.read(id).version;
    return {plan,visuals,compose};
  }
  // Highest step the project may open right now.
  const maxFor=s=>!s.plan?0:!s.visuals?1:!s.compose?2:3;
  const maxStep=id=>maxFor(status(id));
  function requireStep(id,step){
    const allowed=maxStep(id);
    if(step>allowed)throw err(409,FIRST[allowed]);
  }
  function approveCompose(id,body){
    if(sequences?.has(id)){sequences.approveComposition(id,body?.fps);return status(id);}
    const s=status(id);
    if(!s.visuals)throw err(409,FIRST[1]);
    const version=timeline.read(id).version;
    if(body.version!==version)throw err(409,'The timeline changed. Review it again before approving.');
    run('INSERT INTO compose_approvals VALUES (?,?,?) ON CONFLICT(project_id) DO UPDATE SET version=excluded.version,approved=excluded.approved',id,version,Date.now());
    publish();return status(id);
  }
  function revokeCompose(id){if(sequences?.has(id)){sequences.revokeComposition(id);return status(id);}run('DELETE FROM compose_approvals WHERE project_id=?',id);publish();return status(id);}
  const list=()=>Object.fromEntries(all('SELECT id FROM projects').map(({id})=>{
    try{const s=status(id);return [id,{...s,max:maxFor(s)}];}
    catch{return [id,{plan:false,visuals:false,compose:false,max:0,issue:'This project’s production state could not be checked. Review its Creative Plan.'}];}
  }));
  return {status,maxStep,requireStep,approveCompose,revokeCompose,list};
}
