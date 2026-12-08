// The three-dot menu on a project card: Edit and Delete, at desktop and phone widths.
import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright-core';
import {app,until} from './helpers/imagegen-fixtures.mjs';

test('a project is renamed and deleted from its card menu',async t=>{
  const f=await app(t);
  for(const title of ['First film','Second film'])assert.equal((await f.post('/projects',{title,kind:'Folklore',format:'16:9'})).status,201);
  const titles=async()=>(await f.state()).projects.map(p=>p.title).sort();
  const chrome=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>chrome.close());
  for(const [width,height,from,to] of [[1280,900,'First film','Renamed film'],[390,844,'Second film','Renamed on a phone']]){
    const page=await chrome.newPage({viewport:{width,height}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(f.url()+'/',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Projects',exact:true}).first().click();
    const options=page.getByRole('button',{name:'Options for '+from});
    const tile=page.locator('.project-tile').filter({hasText:from});
    await tile.getByText('Folklore · 16:9',{exact:true}).waitFor();
    const [icon,dots]=[await tile.locator('.project-tile-art>svg').boundingBox(),await options.boundingBox()];
    assert.ok(Math.abs((icon.y+icon.height/2)-(dots.y+dots.height/2))<=1,'the video icon lines up with the three dots');
    await options.click();
    const menu=page.locator('.project-menu-items');
    assert.deepEqual(await menu.getByRole('button').allInnerTexts(),['Edit','Delete']);
    if(process.env.WANDERER_MENU_SCREENSHOT)await page.screenshot({path:`${process.env.WANDERER_MENU_SCREENSHOT}-${width}.png`});
    await page.keyboard.press('Escape');assert.equal(await menu.count(),0);
    await options.click();await page.getByRole('heading',{name:'Projects'}).click();assert.equal(await menu.count(),0,'a press elsewhere closes it');
    await options.click();await menu.getByRole('button',{name:'Edit'}).click();
    const dialog=page.getByRole('dialog',{name:'Edit project'});
    const save=dialog.getByRole('button',{name:'Save changes'});
    assert.equal(await save.isDisabled(),true,'nothing to save yet');
    await dialog.getByLabel('Project name').fill(to);
    if(process.env.WANDERER_MENU_SCREENSHOT)await page.screenshot({path:`${process.env.WANDERER_MENU_SCREENSHOT}-edit-${width}.png`});
    await save.click();
    await dialog.waitFor({state:'detached'});
    await until(async()=>(await titles()).includes(to),'rename was not saved');
    await page.getByRole('button',{name:'Options for '+to}).click();
    await menu.getByRole('button',{name:'Delete'}).click();
    await page.getByRole('dialog',{name:'Delete project?'}).getByRole('button',{name:/^Delete/}).click();
    await until(async()=>!(await titles()).includes(to),'project was not deleted');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth)<=width);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
