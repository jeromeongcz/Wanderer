import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readVisualEvidence} from '../scripts/inspect-visual-production.mjs';

test('visual evidence separates queued recipe and recorded result, remains project scoped and read-only',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-evidence-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'wanderer.sqlite'),db=new DatabaseSync(file);
  db.exec(`CREATE TABLE projects(id TEXT,title TEXT,format TEXT);
    CREATE TABLE creative_plans(project_id TEXT,draft TEXT,version INTEGER,approved INTEGER);
    CREATE TABLE imagegen_results(id TEXT,scene_id TEXT,project_id TEXT,state TEXT,created INTEGER,job_id TEXT,meta TEXT);
    CREATE TABLE imagegen_jobs(job_id TEXT,request TEXT);
    CREATE TABLE imagegen_image_tasks(job_id TEXT,task_index INTEGER,result_id TEXT);
    INSERT INTO projects VALUES('p1','Fixture','9:16'),('p2','Other','16:9');`);
  const shot={id:'shot1',title:'Reveal',seconds:3,composition:'View into a lift',camera:'Static',sequences:[{id:'s',poses:['0s - Closed','2s - Open']}]};
  db.prepare('INSERT INTO creative_plans VALUES (?,?,?,?)').run('p1',JSON.stringify({scenes:[{title:'One',production:{id:'scene',shots:[shot]}}]}),7,null);
  db.prepare('INSERT INTO imagegen_jobs VALUES (?,?)').run('job',JSON.stringify({items:[{count:2,positive:'opening',seed:10},{count:1,positive:'next state',dependency:'previous-key',denoise:.32,reference:{asset:'reference',weight:.65},secret:'do-not-export'}]}));
  const insert=db.prepare('INSERT INTO imagegen_results VALUES (?,?,?,?,?,?,?)');
  insert.run('a','scene','p1','candidate',1,'job',JSON.stringify({positive:'next state',source:{asset:'resolved-source',provisional:true},seed:20,denoise:.32,reference:{asset:'reference',weight:.65}}));
  insert.run('import','scene','p1','candidate',2,'job',JSON.stringify({name:'Imported'}));
  insert.run('other','scene','p2','candidate',3,'job',JSON.stringify({positive:'private-other-project'}));
  db.prepare('INSERT INTO imagegen_image_tasks VALUES (?,?,?)').run('job',2,'a');
  db.close();
  const report=readVisualEvidence(file,'Fixture'),a=report.results.find(r=>r.id==='a'),imported=report.results.find(r=>r.id==='import');
  assert.equal(report.resultCount,2);assert.equal(report.plan.version,7);assert.equal(report.plan.shots[0].sequences[0].poses[1],'2s - Open');
  assert.equal(a.recordedJobRecipe.dependency,'previous-key');assert.equal(a.recordedResult.source.asset,'resolved-source');
  assert.equal(a.recordedJobRecipe.reference.weight,.65);assert.equal(a.dispatchedWorkflow,null);assert.match(a.workflowEvidence,/unavailable/);
  assert.equal(imported.recordedJobRecipe,null);assert.equal(readVisualEvidence(file,'p1',{limit:1}).truncated,true);
  assert.doesNotMatch(JSON.stringify(report),/private-other-project|do-not-export/);
  assert.throws(()=>readVisualEvidence(file,'missing'),/Project not found/);
  const after=new DatabaseSync(file,{readOnly:true});try{assert.equal(after.prepare('SELECT version FROM creative_plans').get().version,7);assert.equal(after.prepare('SELECT COUNT(*) n FROM imagegen_results').get().n,3);}finally{after.close();}
});
