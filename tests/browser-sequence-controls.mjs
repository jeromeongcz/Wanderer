import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright-core';
import {app} from './helpers/imagegen-fixtures.mjs';
import {sequenceControlFixture} from './helpers/sequence-control-fixture.mjs';

for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
  test('sequence review rejects stale artwork and accepts a fresh preview at '+viewport.width+'px',async t=>{
    const f=await app(t),setup=await sequenceControlFixture(f);
    const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
    try{
      const page=await browser.newPage({viewport});
      await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
      const panel=page.getByRole('region',{name:'Automatic sequence production'});
      await panel.getByRole('button',{name:'Animation',exact:true}).click();
      await panel.getByRole('button',{name:'Review & Approval',exact:true}).click();
      await panel.getByLabel('Shot',{exact:true}).selectOption(setup.shot.id);
      const preview=panel.getByRole('button',{name:'Preview selected shot',exact:true});
      const approve=panel.getByRole('button',{name:'Approve selected shot',exact:true});
      await preview.click();await panel.getByRole('region',{name:'Sequence preview'}).waitFor();
      const edit=await f.post(setup.scope+'/adjust-motion',{sequenceId:setup.camera,speed:1,intensity:1.5});
      assert.equal(edit.status,200,JSON.stringify(edit.body));
      await approve.click();
      await panel.getByRole('alert').filter({hasText:/Shot versions changed/}).waitFor();
      await preview.click();await panel.getByRole('region',{name:'Sequence preview'}).waitFor();
      await approve.click();
      await panel.locator('li').filter({hasText:setup.shot.title+' · Approved'}).waitFor();
      const state=(await f.get(setup.scope)).body.approvals;
      assert.equal(state.shots.find(s=>s.id===setup.shot.id).approved,true);
      assert.equal(state.shots.find(s=>s.id===setup.other.id).approved,false);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),viewport.width);
    }finally{await browser.close();}
  });
}
