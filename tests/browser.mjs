import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';
import { start } from '../app/server/index.mjs';

const dir=await mkdtemp(join(tmpdir(),'wanderer-browser-'));
let providerRequests=0;
const scene={title:'The roots stir',seconds:30,beat:'The roots wake.',narration:'The woods speak quietly.',dialogue:[],
  characters:[],environment:'Forest',shot:'Wide shot',art:'Fog and green moonlight',motion:'Swaying leaves',
  transition:'Cut',audio:'Wind',sourceIds:[]};
const draft={title:'The Watcher',logline:'A traveler meets the tree.',storyArc:'She listens, then follows the wind.',
  characters:[],environments:[{name:'Forest',description:'An old forest.'}],scenes:[scene]};
const creativeAdapters={Codex:{catalog:async()=>[{id:'fixture-model',label:'Fixture model',reasoning:['default','low']}],
  generate:async()=>{providerRequests++;await new Promise(r=>setTimeout(r,400));
    return {result:draft,actualModel:'fixture-model',usage:{input:210,output:300,reasoning:null}};
  }}};
const server=await start({port:0,dir,creativeAdapters});
const url=`http://127.0.0.1:${server.port}`;
const name='The Witch’s Awakening';
const sceneName='The Balete Watcher';
const sample=process.env.WANDERER_TEST_VIDEO;
const chrome=process.env.WANDERER_BROWSER;
const crashes=[];
let browser;
try {
  browser=await chromium.launch({executablePath:chrome,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.on('pageerror',err=>crashes.push(err.message));
  await page.goto(url);
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Create Video'}).click();
  await page.getByLabel('Project title').fill(name);
  await page.getByLabel('Content type').selectOption('Folklore');
  await page.getByRole('button',{name:'Create project'}).click();
  await page.getByRole('heading',{name}).waitFor();
  await page.getByRole('button',{name:'Open Creative Studio'}).click();
  await page.getByLabel('Story and production notes').fill('A watcher stands beside the lantern.');
  await page.getByRole('button',{name:'Save notes'}).click();
  await page.getByText('Project saved.').waitFor();
  await page.getByRole('button',{name:'Continue to Visuals'}).click();
  await page.getByRole('button',{name:'Add Scene'}).click();
  await page.getByLabel('Scene title').fill(sceneName);
  await page.getByRole('button',{name:'Save',exact:true}).click();
  const importFile=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:'Import Preview'}).click()]);
  if(sample) await importFile[0].setFiles(sample);
  else await importFile[0].setFiles({name:'fixture.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7xQAAAAASUVORK5CYII=','base64')});
  await page.getByText('1 of 1 scenes have a preview').waitFor();
  if(sample){
    await page.waitForFunction(()=>document.querySelector('video')?.readyState>=1);
    await page.locator('video').evaluate(el=>{el.muted=true;return el.play();});
    await page.waitForFunction(()=>document.querySelector('video')?.currentTime>.25);
    await page.locator('video').evaluate(el=>{el.pause();el.currentTime=1.5;});
    await page.waitForFunction(()=>{const video=document.querySelector('video');return video&&!video.seeking&&Math.abs(video.currentTime-1.5)<.08;});
  } else await page.locator('.preview img').waitFor();
  await page.getByRole('button',{name:/Notifications \(1 unread/}).click();
  await page.getByRole('dialog',{name:'Notifications'}).getByText('Preview imported',{exact:true}).waitFor();
  await page.getByRole('button',{name:'View job'}).click();
  await page.getByRole('dialog',{name:'Job Queue'}).getByText('Saved',{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.reload();
  await page.getByText('1 of 1 scenes have a preview').waitFor();
  await page.getByRole('button',{name:/Notifications \(0 unread/}).waitFor();
  if(process.env.WANDERER_SCREENSHOT)await page.screenshot({path:process.env.WANDERER_SCREENSHOT,fullPage:true});
  const savedUrl=page.url();
  await page.getByRole('button',{name:'Appearance',exact:true}).click();
  await page.getByRole('button',{name:'light',exact:true}).click();
  await page.getByRole('button',{name:'Emerald',exact:true}).click();
  await page.getByRole('checkbox',{name:'Reduce motion'}).check();
  await page.getByRole('button',{name:'AI providers',exact:true}).click();
  await page.getByLabel('Provider',{exact:true}).selectOption('Codex');
  await page.getByRole('button',{name:'Refresh models'}).click();
  await page.getByLabel('Model',{exact:true}).selectOption('fixture-model');
  await page.getByLabel('Reasoning',{exact:true}).selectOption('low');
  await page.getByRole('button',{name:'Save route'}).click();
  await page.getByText('Route saved.',{exact:true}).waitFor();
  await page.goto(savedUrl);
  await page.getByRole('heading',{name}).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  assert.equal(await page.locator('html').getAttribute('data-motion'),'reduced');
  assert.equal(await page.locator('html').evaluate(el=>el.style.getPropertyValue('--accent')),'#28ad83');
  await page.getByText('Idle · fixture-model · low').waitFor();
  await page.getByRole('navigation',{name:'Production steps'}).getByRole('button',{name:'Creative Studio'}).click();
  await page.getByRole('button',{name:'Generate plan'}).click();
  await page.locator('.ai-chip').getByText(/fixture-model · low · Unified creative plan/).waitFor();
  await page.getByLabel('Logline').fill('A traveler follows the watcher.');
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.getByRole('button',{name:'Approve plan',exact:true}).click();
  await page.getByText('Plan approved. Scenes are available in Visuals & Animation.').waitFor();
  assert.equal(providerRequests,1);
  await page.getByRole('button',{name:'Continue to Visuals'}).click();
  await page.getByText('1 of 2 scenes have a preview').waitFor();
  await page.locator('.scene-card').getByText('The roots stir').waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByRole('button',{name:/Jobs \(0 active/}).click();
  await page.getByRole('dialog',{name:'Job Queue'}).waitFor();
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'Continue to Preview'}).click();
  await page.getByRole('button',{name:'Continue to Export'}).click();
  await page.getByText('Native production export is a later phase.').waitFor();
  assert.deepEqual(crashes,[]);
  console.log(`Browser checks passed: five steps, persisted ${sample?'MP4 playback/seek':'image preview'}, notifications, queue, theme, simulated AI route and active job, edited/approved storyboard, mobile layout`);
}finally{
  await browser?.close();
  await server.close();
  await rm(dir,{recursive:true,force:true});
}
