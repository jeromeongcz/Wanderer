import { randomUUID } from 'node:crypto';
import { CreativeError } from './creative/providers.mjs';
import { blankBible } from '../shared/series.ts';
const err=(status,message)=>new CreativeError(status,message);
const digest=x=>x.trim().replace(/\s+/g,' ').toLocaleLowerCase('en-US');
const text=(v,max,field,optional=false)=>{
  if(typeof v!=='string'||v.length>max||(!optional&&!v.trim())||v.includes('\x00'))throw err(400,'Invalid '+field+'.');return v.trim();
};
const list=(v,n,field,f)=>{
  if(!Array.isArray(v)||v.length>n)throw err(400,'Invalid '+field+'.');return v.map(f);
};
function facts(input){
  const rows=list(input,24,'canon facts',o=>({key:text(o?.key,120,'fact name'),value:text(o?.value,550,'fact value')}));
  if(new Set(rows.map(f=>digest(f.key))).size!==rows.length)throw err(400,'Canon names must be unique.');
  return rows;
}
export function continuity(canon,proposed){
  const known=new Map(canon.map(f=>[digest(f.key),f]));
  return proposed.flatMap(f=>{
    const existing=known.get(digest(f.key));
    return existing&&digest(existing.value)!==digest(f.value)?[{key:existing.key,current:existing.value,proposed:f.value}]:[];
  });
}
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
export function createSeries({store,publish}){
  const {get,all,run,tx}=store;
  store.exec(`
    CREATE TABLE IF NOT EXISTS series (
      id TEXT PRIMARY KEY,title TEXT NOT NULL,bible TEXT NOT NULL,version INTEGER NOT NULL,updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS episodes(
      id TEXT PRIMARY KEY,series_id TEXT NOT NULL REFERENCES series(id),project_id TEXT NOT NULL UNIQUE REFERENCES projects(id),
      season INTEGER NOT NULL,number INTEGER NOT NULL,title TEXT NOT NULL,outline TEXT NOT NULL,proposed TEXT NOT NULL,
      approved INTEGER,version INTEGER NOT NULL,created INTEGER NOT NULL,UNIQUE(series_id,season,number));
  `);
  const decodeEpisode=r=>({...r,proposed:JSON.parse(r.proposed)});
  const episodes=id=>all('SELECT * FROM episodes WHERE series_id=? ORDER BY season,number',id).map(decodeEpisode);
  const seriesBy=(id)=>{
    const row=get('SELECT * FROM series WHERE id=?',id);
    if(!row)throw err(404,'Series not found.');
    return {...row,bible:JSON.parse(row.bible)};
  };
  function episodeBy(id){
    const row=get('SELECT * FROM episodes WHERE id=?',id);
    if(!row)throw err(404,'Episode not found.');
    return decodeEpisode(row);
  }
  const written=(v,c)=>{if(v!==c.version)throw err(409,'This record changed. Reload the saved version before editing.');};
  function verifyBible(input){
    if(!object(input))throw err(400,'Expected a Series Bible.');
    const characters=list(input.characters,12,'characters',v=>({
      name:text(v?.name,70,'character name'),appearance:text(v?.appearance,500,'appearance',true),
      voice:text(v?.voice,200,'voice',true),powers:text(v?.powers,400,'powers',true),
      limits:text(v?.limits,400,'limitations',true),relationships:text(v?.relationships,400,'relationships',true),
    }));
    if(new Set(characters.map(c=>digest(c.name))).size!==characters.length)throw err(400,'Character names must be unique.');
    const assetIds=[...new Set(list(input.assetIds,16,'asset references',id=>{
      if(typeof id!=='string'||!get('SELECT id FROM library_entries WHERE id=? AND approved IS NOT NULL',id))
        throw err(400,'Series assets must be approved library entries.');return id;
    }))];
    return {premise:text(input.premise,1000,'premise',true),visualStyle:text(input.visualStyle,700,'visual style',true),
      world:text(input.world,1800,'world rules',true),seasonArc:text(input.seasonArc,1000,'season arc',true),
      unresolved:text(input.unresolved,1000,'unresolved threads',true),characters,facts:facts(input.facts),assetIds};
  }
  function mergeFacts(known,part){
    const byKey=new Map(known.map(f=>[digest(f.key),f]));
    for(const item of part)if(!byKey.has(digest(item.key)))byKey.set(digest(item.key),item);
    return [...byKey.values()];
  }
  function approvedFacts(id,exclude){
    return episodes(id).filter(e=>e.approved&&e.id!==exclude).reduce((prev,e)=>mergeFacts(prev,e.proposed),[]);
  }
  function usage(id){
    const values=all(`SELECT j.result_meta FROM creative_jobs j JOIN episodes e ON j.project_id=e.project_id
      WHERE e.series_id=?`,id).map(j=>j.result_meta?JSON.parse(j.result_meta)?.usage:null);
    const count=k=>{const found=values.flatMap(v=>Number.isFinite(v?.[k])?[v[k]]:[]);return found.length?found.reduce((a,b)=>a+b,0):null;};
    return {jobs:values.length,reported:values.filter(Boolean).length,input:count('input'),output:count('output')};
  }
  function listAll(){
    return all('SELECT id FROM series ORDER BY updated DESC').map(x=>({...seriesBy(x.id),episodes:episodes(x.id),usage:usage(x.id)}));
  }
  function add(body){
    const id=randomUUID();run('INSERT INTO series VALUES (?,?,?,?,?)',id,text(body.title,100,'series title'),
      JSON.stringify(blankBible),0,Date.now());
    publish();return {id};
  }
  function save(id,body){
    const current=seriesBy(id);written(body.version,current);
    const bible=verifyBible(body.bible);
    const conflict=continuity(approvedFacts(id),bible.facts);
    if(conflict.length)throw err(409,'A Bible entry conflicts with approved episode canon: '+conflict[0].key+'.');
    run('UPDATE series SET title=?,bible=?,version=?,updated=? WHERE id=?',text(body.title,100,'series title'),
      JSON.stringify(bible),current.version+1,Date.now(),id);
    publish();return seriesBy(id);
  }
  function link(id,body){
    seriesBy(id);
    const project=get('SELECT id,kind,title FROM projects WHERE id=?',body.projectId);
    if(project?.kind!=='Original series')throw err(400,'Choose an existing Original series project.');
    if(get('SELECT id FROM episodes WHERE project_id=?',project.id))throw err(409,'That project already belongs to an episode.');
    const n=(v,max)=>{if(!Number.isSafeInteger(v)||v<1||v>max)throw err(400,'Use valid season and episode numbers.');return v;};
    const season=n(body.season,99),number=n(body.number,999);
    if(get('SELECT id FROM episodes WHERE series_id=? AND season=? AND number=?',id,season,number))
      throw err(409,'This season and episode position is already taken.');
    const key=randomUUID(),at=Date.now();
    run('INSERT INTO episodes VALUES (?,?,?,?,?,?,?,?,?,?,?)',key,id,project.id,season,number,project.title,'','[]',null,0,at);
    run('UPDATE series SET updated=? WHERE id=?',at,id);
    publish();return {id:key};
  }
  function report(id,body){
    const episode=episodeBy(id);written(body.version,episode);
    if(episode.approved)throw err(409,'An approved episode’s canon is locked.');
    const proposed=facts(body.proposed);
    const b=seriesBy(episode.series_id).bible;
    return {conflicts:continuity(mergeFacts(b.facts,approvedFacts(episode.series_id,id)),proposed)};
  }
  function episodeSave(id,body,approve=false){
    const old=episodeBy(id);written(body.version,old);
    if(approve&&body.confirmCanon!==true)throw err(400,'Confirm that this approved episode updates the series canon.');
    if(old.approved)throw err(409,'An approved episode’s canon is locked.');
    const title=text(body.title,100,'episode title'),outline=text(body.outline,1800,'episode outline',!approve),proposed=facts(body.proposed);
    const {conflicts}=report(id,{version:body.version,proposed});
    if(approve&&conflicts.length)throw err(409,'Resolve the canon conflict first: '+conflicts[0].key+'.');
    const now=Date.now();
    tx(()=>{
      run('UPDATE episodes SET title=?,outline=?,proposed=?,approved=?,version=? WHERE id=?',
        title,outline,JSON.stringify(proposed),approve?now:null,old.version+1,id);
      run('UPDATE series SET updated=? WHERE id=?',now,old.series_id);
    });
    publish();return {episode:episodeBy(id),conflicts};
  }
  function contextForProject(project){
    const source=get('SELECT * FROM episodes WHERE project_id=?',project.id);
    if(!source)return null;
    const current=decodeEpisode(source),show=seriesBy(current.series_id),b=show.bible;
    const earlier=episodes(show.id).filter(e=>e.approved&&(e.season<current.season||e.season===current.season&&e.number<current.number));
    const basis=digest([project.title,project.premise,current.title,current.outline].join(' '));
    const relevantCharacters=b.characters.filter(c=>basis.includes(digest(c.name)));
    const canon=earlier.reduce((prev,e)=>mergeFacts(prev,e.proposed),b.facts);
    const pick=canon.filter(f=>basis.includes(digest(f.key)));
    const assets=b.assetIds.flatMap(id=>{
      const record=get('SELECT title,role FROM library_entries WHERE id=? AND approved IS NOT NULL',id);
      return record?[record]:[];
    });
    const summary={
      series:show.title,premise:b.premise.slice(0,500),visualStyle:b.visualStyle.slice(0,420),world:b.world.slice(0,750),
      seasonArc:b.seasonArc.slice(0,400),unresolved:b.unresolved.slice(0,400),
      episode:{season:current.season,number:current.number,outline:current.outline.slice(0,620)},
      cast:(relevantCharacters.length?relevantCharacters:b.characters).slice(0,3),
      canon:(pick.length?pick:canon).slice(0,5),reusableAssets:assets.slice(0,5),
      prior:earlier.slice(-3).map(e=>({season:e.season,number:e.number,title:e.title,outline:e.outline.slice(0,290)})),
    };
    let compact=JSON.stringify(summary);
    if(compact.length>5100)compact=JSON.stringify({...summary,cast:summary.cast.map(c=>({...c,appearance:c.appearance.slice(0,100),relationships:'',powers:c.powers.slice(0,120)})),
      canon:summary.canon.map(f=>({...f,value:f.value.slice(0,130)})),prior:summary.prior.slice(-2)});
    if(compact.length>5100)compact=JSON.stringify({...summary,cast:[],canon:[],prior:[],world:b.world.slice(0,360)});
    return compact;
  }
  return {add,save,link,report,episodeSave,contextForProject,listAll};
}
