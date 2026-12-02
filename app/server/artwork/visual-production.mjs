import {createHash} from 'node:crypto';
import {inspectProduction} from '../../shared/creative-review.ts';
import {blendModes,layerKinds,draftLayer} from '../../shared/visual-production.ts';
import {CreativeError} from '../creative/providers.mjs';
const fail=(status,text)=>{throw new CreativeError(status,text);};
const no=(label)=>fail(400,'Invalid '+label+'.');
const json=JSON.parse;
const string=(v,max,label,empty=false)=>{if(typeof v!=='string'||v.length>max||(!empty&&!v.trim())||v.includes('\0'))no(label);return v.trim();};
const option=(v,allowed,label)=>{if(!allowed.includes(v))no(label);return v;};
const n=(v,min,max,label)=>{if(!Number.isFinite(v)||v<min||v>max)no(label);return v;};
const b=(v,label)=>{if(typeof v!=='boolean')no(label);return v;};
const obj=(v,label)=>{if(!v||typeof v!=='object'||Array.isArray(v))no(label);return v;};
const id=(v,label)=>{if(typeof v!=='string'||! /^[A-Za-z0-9_:-]{1,90}$/.test(v))no(label);return v;};
const digest=(v)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const family={background:'Background',character:'Character',object:'Object',foreground:'Foreground layer',pose:'Action sheet',expression:'Expression sheet',clothing:'Character'};
const generatable={background:'background',character:'character',object:'object',foreground:'object',pose:'character',expression:'character',clothing:'character',other:'object'};
const variation=new Set(['pose','expression','clothing']);
const toMeta=(m)=>m?{projectId:m.project_id,identityId:m.identity_id,locked:!!m.locked,archived:!!m.archived,version:m.version}:undefined;
const libraryMime=x=>typeof x?.mime==='string'&&x.mime.startsWith('image/');

export function createVisualProduction({store,publish,creative,artwork,requirements}){
  const {get,all,run,tx}=store;
  store.exec(`
    CREATE TABLE IF NOT EXISTS visual_library_meta(
      library_id TEXT PRIMARY KEY REFERENCES library_entries(id), project_id TEXT REFERENCES projects(id), identity_id TEXT,
      locked INTEGER NOT NULL, archived INTEGER NOT NULL, version INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS visual_requirement_bindings(
      project_id TEXT NOT NULL REFERENCES projects(id), requirement_key TEXT NOT NULL, library_id TEXT REFERENCES library_entries(id),
      generation_id TEXT, fingerprint TEXT NOT NULL, source_key TEXT NOT NULL, PRIMARY KEY(project_id,requirement_key));
    CREATE TABLE IF NOT EXISTS visual_composition_heads(
      scene_id TEXT NOT NULL REFERENCES scenes(id), shot_id TEXT NOT NULL, version INTEGER NOT NULL,
      approved_version INTEGER, approved_signature TEXT, PRIMARY KEY(scene_id,shot_id));
    CREATE TABLE IF NOT EXISTS visual_composition_versions(
      scene_id TEXT NOT NULL REFERENCES scenes(id), shot_id TEXT NOT NULL, version INTEGER NOT NULL, doc TEXT NOT NULL,
      created INTEGER NOT NULL, PRIMARY KEY(scene_id,shot_id,version));
  `);
  const project=(pid)=>get('SELECT * FROM projects WHERE id=?',pid)??fail(404,'Project not found.');
  const scene=(sid)=>get('SELECT s.* FROM scenes s LEFT JOIN creative_scene_keys k ON k.scene_id=s.id WHERE s.id=? AND coalesce(k.present,1)=1',sid)??fail(404,'Scene not found.');
  const head=(sid,shot)=>get('SELECT * FROM visual_composition_heads WHERE scene_id=? AND shot_id=?',sid,shot);
  const linked=(s,draft)=>{const l=get('SELECT position FROM creative_links WHERE scene_id=?',s.id);return l&&draft?.scenes[l.position];};
  const lib=(key)=>get('SELECT l.*,a.mime,a.bytes,m.archived,m.locked,m.project_id,m.identity_id,m.version FROM library_entries l JOIN assets a ON a.id=l.asset_id LEFT JOIN visual_library_meta m ON m.library_id=l.id WHERE l.id=?',key);
  const available=(x,p)=>x&&x.approved!=null&&!x.archived&&(!x.project_id||x.project_id===p)&&libraryMime(x);
  const identities=(plan)=>[
    ...(plan?.characters??[]).flatMap(x=>x.identity?[{id:x.identity.id,name:x.name,kind:'character',spec:x.identity,description:x.description}]:[]),
    ...(plan?.environments??[]).flatMap(x=>x.identity?[{id:x.identity.id,name:x.name,kind:'background',spec:x.identity,description:x.description}]:[]),
    ...(plan?.props??[]).map(x=>({id:x.id,name:x.name,kind:'object',spec:x,description:x.description})),
  ];
  function input(pid){
    const p=project(pid),c=creative.read(pid);
    const library=artwork.list().filter(x=>{const m=get('SELECT project_id,archived FROM visual_library_meta WHERE library_id=?',x.id);return !m?.archived&&(!m?.project_id||m.project_id===pid);});
    const rows=requirements.list().filter(x=>x.project_id===pid);
    const plan=c.approved?c.draft:null, roster=identities(plan);
    return {p,c,library,rows,plan,roster};
  }
  function analysis(pid,{withStatus=true}={}){
    const {p,c,library,rows,plan,roster}=input(pid);
    const map=new Map(all('SELECT position,scene_id FROM creative_links WHERE project_id=?',pid).map(x=>[plan?.scenes[x.position]?.production?.id,x.scene_id]));
    const entries=new Map(library.map(x=>[x.id,x]));
    const libraryMeta=Object.fromEntries(all('SELECT * FROM visual_library_meta').map(x=>[x.library_id,toMeta(x)]));
    const shots=Object.fromEntries(all('SELECT position,scene_id FROM creative_links WHERE project_id=?',pid).map(x=>[
      x.scene_id,(plan?.scenes[x.position]?.production?.shots??[]).map(q=>({id:q.id,title:q.title,seconds:q.seconds})),
    ]));
    const result=plan?inspectProduction({draft:plan,previous:c.previousApproved,config:c.config,kind:p.kind,concept:p.premise,library,requirements:rows,existingSceneAssets:c.existingSceneAssets}):null;
    const report=(result?.assets??[]).map(a=>{
      const identity=roster.find(x=>x.id===a.id||a.id.startsWith(x.id+':'));
      const uses=a.uses.flatMap(x=>map.has(x.sceneId)?[{sceneId:map.get(x.sceneId),shotId:x.shotId}]:[]);
      const key=digest([a.id,a.uses.map(x=>x.shotId).sort()]);
      const fingerprint=digest(a.fingerprint);
      const binding=get('SELECT * FROM visual_requirement_bindings WHERE project_id=? AND requirement_key=?',pid,key)??get(
        'SELECT * FROM visual_requirement_bindings WHERE project_id=? AND source_key=? AND fingerprint=? LIMIT 1',pid,a.id,fingerprint);
      const generation=rows.find(r=>r.id===binding?.generation_id);
      const same=binding?.fingerprint===fingerprint;
      const preferred=same?(binding.library_id??generation?.library_id??null):null;
      const compatible=[...new Set([...a.compatible,...library.filter(x=>x.approved!=null&&family[a.category]===x.role&&!!identity&&libraryMeta[x.id]?.identityId===identity.id).map(x=>x.id)])]
        .filter(key=>entries.has(key));
      const assigned=preferred&&entries.get(preferred)?.approved!=null?preferred:null;
      const inherited=(()=>{if(!identity||variation.has(a.category)||a.id!==identity.id)return false;
        if(a.category==='background')return uses.length>0&&uses.every(u=>!!get('SELECT asset_id FROM scenes WHERE id=?',u.sceneId)?.asset_id);
        return uses.length>0&&uses.every(u=>!!get(`SELECT l.id FROM artwork_layers al JOIN library_entries l ON l.id=al.item_id
          WHERE al.scene_id=? AND l.approved IS NOT NULL AND lower(l.title)=lower(?) AND l.role=?`,u.sceneId,a.title,family[a.category]));
      })();
      const outdated=!!binding&&!same&&(binding.library_id||generation?.library_id);
      const status=outdated?'Outdated':assigned?(uses.length>1?'Reusable':'Existing'):a.status==='Outdated'?'Outdated':inherited?'Existing':a.status==='Unsupported'?'Unsupported':compatible.length?'Reusable':variation.has(a.category)?'Variation':'Required';
      const reason=outdated||status==='Outdated'?'The approved specification changed. Reassign a known-compatible image or generate this requirement again.':
        assigned?'Approved artwork explicitly assigned.':inherited?'Existing scene artwork or approved legacy layer.':compatible.length?'An approved candidate is available. Confirm the match before use.':
          status==='Unsupported'?'No verified local workflow for this asset category. Import compatible artwork manually.':'Needs an image or an explicit library assignment.';
      return {key,identityId:identity?.id??null,category:a.category,title:a.title,uses,status,compatible,assignedId:assigned,generationId:generation?.id??null,
        estimatedSeconds:generatable[a.category]?180:null,reason,fingerprint,sourceKey:a.id,failure:generation?.last_error??null,inherited,description:identity?.description??a.title};
    });
    // Reference images are informational and never dispatched to the generator as assets to make.
    if(plan)for(const x of roster)for(const referenceId of x.spec.referenceIds){
      const item=entries.get(referenceId);
      report.push({key:digest(['reference',x.id,referenceId]),identityId:x.id,category:'reference',title:item?.title??x.name+' reference',uses:[],status:item?'Existing':'Outdated',
        compatible:item?[referenceId]:[],assignedId:item?referenceId:null,generationId:null,estimatedSeconds:null,reason:'Identity reference; not a production layer until assigned.',fingerprint:'',sourceKey:'',failure:null,inherited:false,description:''});
    }
    const total=report.filter(r=>r.category!=='reference'&&r.status!=='Unsupported');
    const shotStatus={};
    if(withStatus)for(const h of all('SELECT h.* FROM visual_composition_heads h JOIN scenes s ON s.id=h.scene_id WHERE s.project_id=?',pid)){
      try{const current=read(h.scene_id,h.shot_id,{report,plan,p});shotStatus[h.scene_id+':'+h.shot_id]={approved:current.approvedVersion===current.version&&!current.stale,stale:current.stale,version:current.version};}
      catch(e){if(e.status!==404)throw e;}
    }
    return {approved:!!plan,rows:report,status:{completed:total.filter(r=>r.assignedId||r.inherited).length,total:total.length},library:libraryMeta,
      identities:roster.map(({id,name,kind})=>({id,name,kind})),shotStatus,shots};
  }
  function sync(pid,raw){
    const report=analysis(pid,{withStatus:false});
    if(!report.approved)fail(409,'Approve the Creative Studio plan before analyzing production assets.');
    const body=obj(raw,'asset action');
    const rows=report.rows.filter(r=>generatable[r.category]&&r.uses.length);
    if(body.keys!==undefined&&(!Array.isArray(body.keys)||body.keys.length>40||body.keys.some(k=>!rows.some(x=>x.key===k))))no('selected requirements');
    const picked=body.keys?rows.filter(r=>body.keys.includes(r.key)):rows;
    if(picked.length>40)fail(400,'Select no more than 40 generatable requirements.');
    const ids=[];
    for(const r of picked){
      if(r.assignedId||r.inherited)continue;
      // Old accepted files remain available. A new spec receives a separate batch input.
      const name=(r.title.slice(0,61)+' · '+r.key.slice(0,5)+r.fingerprint.slice(0,5)).slice(0,80);
      const kind=generatable[r.category],key=kind+':'+name.toLowerCase();
      const prior=requirements.list().find(x=>x.project_id===pid&&x.key===key);
      const generation=prior??requirements.add(pid,{kind,name,description:r.description.slice(0,600),scenes:[...new Set(r.uses.map(u=>u.sceneId))]});
      run(`INSERT INTO visual_requirement_bindings VALUES (?,?,NULL,?,?,?) ON CONFLICT(project_id,requirement_key) DO UPDATE SET library_id=NULL,generation_id=excluded.generation_id,fingerprint=excluded.fingerprint`,pid,r.key,generation.id,r.fingerprint,r.sourceKey);
      ids.push(generation.id);
    }
    publish();return {ids,analysis:analysis(pid)};
  }
  function assign(pid,body){
    const report=analysis(pid,{withStatus:false});
    const r=report.rows.find(x=>x.key===body.key);
    const l=lib(body.libraryId);
    if(!r||r.category==='reference')fail(404,'Choose a production requirement.');
    if(!available(l,pid))fail(409,'Choose an approved, active image available to this project.');
    if(family[r.category]&&l.role!==family[r.category])fail(400,'This library role does not match the requirement.');
    if(l.identity_id&&r.identityId&&l.identity_id!==r.identityId)fail(409,'This image is assigned to another visual identity.');
    run(`INSERT INTO visual_requirement_bindings VALUES (?,?,?,NULL,?,?) ON CONFLICT(project_id,requirement_key) DO UPDATE SET library_id=excluded.library_id,fingerprint=excluded.fingerprint`,pid,r.key,l.id,r.fingerprint,r.sourceKey);
    publish();return analysis(pid);
  }
  function metadata(key,body){
    const x=lib(key);if(!x)fail(404,'Library asset not found.');
    const current=toMeta(x.version==null?null:{project_id:x.project_id,identity_id:x.identity_id,locked:x.locked,archived:x.archived,version:x.version});
    if((current?.version??0)!==body.version)fail(409,'Library metadata changed. Reload and try again.');
    const locked=!!x.locked;
    const operation=option(body.op,['save','lock','unlock','archive','restore'],'library action');
    if(locked&&!['unlock','lock'].includes(operation))fail(409,'Unlock the asset before editing or archiving it.');
    const projectId=operation==='save'?(body.projectId??null):(x.project_id??null);
    const identityId=operation==='save'?(body.identityId??null):(x.identity_id??null);
    if(projectId)project(projectId);
    if(identityId&&!all('SELECT project_id FROM creative_plans WHERE approved IS NOT NULL').some(({project_id:p})=>
      (!projectId||p===projectId)&&identities(creative.read(p).draft).some(i=>i.id===identityId)))no('visual identity');
    const nextLocked=operation==='lock'?true:operation==='unlock'?false:locked;
    const archived=operation==='archive'?true:operation==='restore'?false:!!x.archived;
    if(operation==='archive'&&placesUsing(key))fail(409,'This asset is in use. Remove its active references before archiving.');
    tx(()=>{
      if(operation==='save'){
        const title=string(body.title??x.title,100,'asset title'),license=string(body.license??x.license,200,'rights note');
        run('UPDATE library_entries SET title=?,license=? WHERE id=?',title,license,key);
      }
      run(`INSERT INTO visual_library_meta VALUES (?,?,?,?,?,?) ON CONFLICT(library_id) DO UPDATE SET project_id=excluded.project_id,identity_id=excluded.identity_id,
          locked=excluded.locked,archived=excluded.archived,version=excluded.version`,key,projectId,identityId,+nextLocked,+archived,(current?.version??0)+1);
    });
    publish();return {id:key};
  }
  function placesUsing(key){
    if(get('SELECT 1 FROM artwork_layers WHERE item_id=?',key)||get('SELECT 1 FROM visual_requirement_bindings WHERE library_id=?',key)||
      get('SELECT 1 FROM asset_requirements WHERE library_id=?',key))return true;
    if(all('SELECT v.doc FROM visual_composition_heads h JOIN visual_composition_versions v ON v.scene_id=h.scene_id AND v.shot_id=h.shot_id AND v.version=h.version')
      .some(v=>json(v.doc).layers.some(l=>l.libraryId===key)))return true;
    return all('SELECT project_id FROM creative_plans WHERE approved IS NOT NULL').some(v=>{
      const plan=creative.read(v.project_id).draft;
      return plan?.artDirection?.referenceIds.includes(key)||identities(plan).some(x=>x.spec.referenceIds.includes(key))||
        plan?.scenes.some(s=>s.production?.shots.some(q=>q.reuseIds.includes(key)));
    });
  }
  const versionRecord=(sid,shot,v)=>get('SELECT * FROM visual_composition_versions WHERE scene_id=? AND shot_id=? AND version=?',sid,shot,v);
  function context(sid,shot,state){
    const s=scene(sid),p=state?.p??project(s.project_id),c=state?null:creative.read(p.id),plan=state?state.plan:c.approved?c.draft:null;
    const selected=linked(s,plan);
    if(shot!=='scene'&&!selected?.production?.shots.some(q=>q.id===shot))fail(404,'Shot not found in the approved plan.');
    return {s,p,plan,selected,approved:!!plan};
  }
  function clean(s,doc,previous,plan){
    const v=obj(doc,'composition');
    if(!Array.isArray(v.layers)||v.layers.length>32)no('layer list (up to 32)');
    const seen=new Set(),roster=identities(plan);
    return {layers:v.layers.map(input=>{
      const l=obj(input,'layer'),key=id(l.id,'layer');
      if(seen.has(key))no('duplicate layer ID');seen.add(key);
      const assetId=id(l.assetId,'asset');
      const a=get('SELECT a.mime,s.project_id FROM assets a JOIN scenes s ON s.id=a.scene_id WHERE a.id=?',assetId);
      const libraryId=l.libraryId==null?null:id(l.libraryId,'library asset');
      const item=libraryId?lib(libraryId):null;
      if(!libraryMime(a)||(libraryId?(!available(item,s.project_id)||item.asset_id!==assetId):a.project_id!==s.project_id))fail(400,'Each layer must use a project image or an approved image from the library.');
      const identityId=l.identityId==null?null:id(l.identityId,'identity');
      if(identityId&&!roster.some(x=>x.id===identityId))fail(400,'A layer links to an identity outside the approved project plan.');
      if(item?.identity_id&&identityId!==item.identity_id)fail(409,'This library asset belongs to another identity.');
      const crop=l.crop?{x:n(l.crop.x,0,.99,'crop left'),y:n(l.crop.y,0,.99,'crop top'),width:n(l.crop.width,.01,1,'crop width'),height:n(l.crop.height,.01,1,'crop height')}:null;
      if(crop&&(crop.x+crop.width>1.000001||crop.y+crop.height>1.000001))no('crop bounds');
      const next={id:key,assetId,libraryId,identityId,title:string(l.title,100,'layer title'),kind:option(l.kind,layerKinds,'layer kind'),
        x:n(l.x,-2,3,'X'),y:n(l.y,-2,3,'Y'),width:n(l.width,.01,4,'width'),height:n(l.height,.01,4,'height'),scale:n(l.scale,.05,5,'scale'),
        rotation:n(l.rotation,-360,360,'rotation'),anchorX:n(l.anchorX,0,1,'anchor X'),anchorY:n(l.anchorY,0,1,'anchor Y'),
        opacity:n(l.opacity,0,1,'opacity'),visible:b(l.visible,'visibility'),locked:b(l.locked,'lock'),depth:n(l.depth,-1,1,'depth'),
        blend:option(l.blend,blendModes,'blend'),crop,mask:option(l.mask,['none','ellipse'],'mask'),shadow:n(l.shadow,0,1,'shadow'),
        lighting:n(l.lighting,.1,3,'lighting'),group:string(l.group,40,'group',true),capability:option(l.capability,['flat','layer'],'animation capability'),rig:string(l.rig,400,'rig note',true)};
      const old=previous?.layers.find(x=>x.id===key);
      if(old?.locked&&digest({...old,locked:false})!==digest({...next,locked:false}))fail(409,'Unlock and save the layer before changing it.');
      return next;
    })};
  }
  function inspect(s,shot,doc,report,selected){
    const issues=[];
    const warn=(severity,text)=>issues.push({severity,text});
    if(!doc.layers.some(l=>l.visible&&l.opacity>0))warn('Blocking','Add at least one visible image.');
    for(const l of doc.layers){
      if(l.libraryId&&!available(lib(l.libraryId),s.project_id))warn('Blocking',l.title+' uses an unavailable library asset.');
      if(!get('SELECT 1 FROM assets WHERE id=?',l.assetId))warn('Blocking',l.title+' has a missing image.');
      if(l.visible&&(l.x<0||l.x>1||l.y<0||l.y>1))warn('Warning',l.title+' is anchored outside the canvas.');
      if(l.kind==='Character'&&!l.identityId)warn('Warning',l.title+' is not assigned to a Creative Studio identity.');
    }
    for(const r of report.filter(r=>r.uses.some(u=>u.sceneId===s.id&&(shot==='scene'||u.shotId===shot)))){
      if(r.status==='Outdated')warn('Blocking',r.title+' is outdated. Confirm or replace its source artwork.');
      else if(r.status==='Unsupported')warn('Info',r.title+' requires imported prepared artwork or a future local tool.');
      else if(r.category!=='library'&&!r.assignedId&&!r.inherited&&!doc.layers.some(l=>r.identityId&&r.identityId===l.identityId))
        warn('Blocking',r.title+' has no approved source. Match an existing asset or assign a compatible layer.');
    }
    if(!selected)warn('Info','No approved shot specification is linked to this manually added scene.');
    warn('Info','These are technical checks. Review composition, visual continuity and transparency by eye.');
    return issues;
  }
  function fingerprint(s,shot,doc,report,selected){
    const fields=selected?.production?.shots.filter(q=>shot==='scene'||q.id===shot).map(q=>[q.id,q.style,q.characterIds,q.objectIds,q.assets]);
    return digest([doc,fields,report.filter(r=>r.uses.some(u=>u.sceneId===s.id&&(shot==='scene'||u.shotId===shot))).map(r=>[r.key,r.fingerprint,r.assignedId,r.inherited]),
      doc.layers.map(l=>l.libraryId?lib(l.libraryId)?.archived??0:0)]);
  }
  function read(sid,shot='scene',state){
    const {s,p,selected}=context(sid,shot,state), h=head(sid,shot);
    const record=h&&versionRecord(sid,shot,h.version);
    const doc=record?json(record.doc):{layers:[]};
    const report=state?.report??analysis(p.id,{withStatus:false}).rows;
    const issues=inspect(s,shot,doc,report,selected);
    return {doc,version:h?.version??0,approvedVersion:h?.approved_version??null,
      stale:!!h?.approved_signature&&(h.approved_signature!==fingerprint(s,shot,doc,report,selected)||issues.some(x=>x.severity==='Blocking')),
      issues,history:all('SELECT version,created FROM visual_composition_versions WHERE scene_id=? AND shot_id=? ORDER BY version DESC LIMIT 30',sid,shot)
        .map(x=>({...x,approved:x.version===h?.approved_version}))};
  }
  function readVersion(sid,shot,version){
    context(sid,shot);
    const row=Number.isSafeInteger(version)&&version>0?versionRecord(sid,shot,version):null;
    if(!row)fail(404,'Composition version not found.');
    return {version,doc:json(row.doc),created:row.created};
  }
  function save(sid,shot,body){
    const {s,p,plan,approved,selected}=context(sid,shot);
    if(!approved)fail(409,'Approve the creative plan before saving a visual composition.');
    const prior=read(sid,shot), h=head(sid,shot);
    if(prior.version!==body.version)fail(409,'The composition changed in another editor. Reload it before saving.');
    const o=option(body.op,['save','restore','approve','seed'],'composition action');
    if(o==='approve'){
      if(!prior.version)fail(409,'Save a composition before approving it.');
      const report=analysis(p.id,{withStatus:false}).rows;
      if(prior.issues.some(i=>i.severity==='Blocking'))fail(409,prior.issues.find(i=>i.severity==='Blocking').text);
      if(body.confirm!==true)fail(400,'Confirm that you reviewed the artwork.');
      run('UPDATE visual_composition_heads SET approved_version=?,approved_signature=? WHERE scene_id=? AND shot_id=?',h.version,fingerprint(s,shot,prior.doc,report,selected),sid,shot);
      publish();return read(sid,shot);
    }
    let raw=body.doc;
    if(o==='restore'){
      const record=Number.isSafeInteger(body.restoreVersion)?versionRecord(sid,shot,body.restoreVersion):null;
      if(!record)fail(404,'Composition version not found.');
      raw=json(record.doc);
    }
    if(o==='seed'){
      if(prior.version)fail(409,'This composition already exists.');
      const layers=[];
      const a=s.asset_id&&get('SELECT * FROM assets WHERE id=?',s.asset_id);
      if(libraryMime(a))layers.push(draftLayer(a.id,'Scene picture','Background'));
      for(const item of all('SELECT item_id FROM artwork_layers WHERE scene_id=? ORDER BY rowid',sid).map(x=>lib(x.item_id))){
        if(!available(item,p.id)||!['Character','Object','Foreground layer'].includes(item.role))continue;
        const identity=identities(plan).find(i=>i.id===item.identity_id||i.name===item.title);
        layers.push(draftLayer(item.asset_id,item.title,item.role==='Foreground layer'?'Foreground':item.role,item.id,identity?.id??null));
      }
      raw={layers};
    }
    const doc=clean(s,raw,prior.doc,plan);
    if(prior.doc.layers.some(l=>l.locked&&!doc.layers.some(x=>x.id===l.id)))fail(409,'Unlock and save the layer before deleting it.');
    if(prior.version&&digest(doc)===digest(prior.doc))return prior;
    const version=prior.version+1;
    tx(()=>{
      run('INSERT INTO visual_composition_versions VALUES (?,?,?,?,?)',sid,shot,version,JSON.stringify(doc),Date.now());
      run(`INSERT INTO visual_composition_heads VALUES (?,?,?,NULL,NULL) ON CONFLICT(scene_id,shot_id) DO UPDATE SET version=excluded.version`,sid,shot,version);
    });
    publish();return read(sid,shot);
  }
  function readyForAnimation(sid){
    // Legacy production stays untouched until a user starts a Visuals V2 composition.
    const saved=all('SELECT shot_id FROM visual_composition_heads WHERE scene_id=?',sid);
    if(!saved.length)return true;
    const {s,plan,selected}=context(sid,'scene');
    if(!plan)return false;
    const shots=selected?.production?.shots.map(q=>q.id)??[];
    const keys=shots.some(q=>saved.some(x=>x.shot_id===q))?shots:['scene'];
    const report=analysis(s.project_id,{withStatus:false}).rows;
    return keys.every(shot=>{const r=read(sid,shot,{report,plan,p:project(s.project_id)});return r.version>0&&r.approvedVersion===r.version&&!r.stale&&!r.issues.some(i=>i.severity==='Blocking');});
  }
  return {analysis,sync,assign,metadata,read,readVersion,save,readyForAnimation};
}
