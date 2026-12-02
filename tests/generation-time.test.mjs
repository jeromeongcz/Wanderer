import assert from 'node:assert/strict';
import { test } from 'node:test';
import { command, generationMinutes } from '../app/server/creative/providers.mjs';

test('a generation gets far longer than three minutes',()=>assert.ok(generationMinutes>=15));
test('a run that hits the limit says it was stopped for time, not that the provider is unavailable',async()=>{
  await assert.rejects(command(process.execPath,['-e','setTimeout(()=>{},5000)'],{cwd:process.cwd(),env:process.env,timeoutMs:150,name:'Codex'}),
    e=>e.code==='timeout'&&/Codex was still writing after \d+ minutes/.test(e.message));
  await assert.rejects(command('wanderer-no-such-command',[],{cwd:process.cwd(),env:process.env}),e=>e.code==='unavailable');
});
