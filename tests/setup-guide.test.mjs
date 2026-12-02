import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { setupFor } from '../app/server/imagegen/setup.mjs';
import { planTurns } from '../app/server/creative/providers.mjs';
import { createComfyClient } from '../app/server/imagegen/comfyui.mjs';

test('Claude Code gets more than one turn, so a structured plan can finish',()=>assert.ok(planTurns>1));

test('setup help uses ComfyUI’s own folder and quotes it safely for the shell',()=>{
  const g=setupFor('bg-removal',{background_removal:"/tmp/it's here; rm -rf x"});
  assert.equal(g.file,'birefnet.safetensors');
  assert.match(g.url,/^https:\/\/huggingface\.co\/Comfy-Org\/BiRefNet\/resolve\/main\//);
  // the shell must see the whole folder as one argument to mkdir
  const out=execFileSync('/bin/sh',['-c',g.command.split(' && ')[0].replace('mkdir -p','printf %s')]).toString();
  assert.equal(out,"/tmp/it's here; rm -rf x");
  assert.match(setupFor('ipadapter-node',{custom_nodes:'/c'}).command,/^git clone https:\/\/github\.com\/cubiq\/ComfyUI_IPAdapter_plus '\/c\/ComfyUI_IPAdapter_plus'$/);
  const unknown=setupFor('clip-vision');
  assert.equal(unknown.command,null);assert.equal(unknown.folder,'ComfyUI/models/clip_vision');
  assert.equal(setupFor('nothing'),null);
});

test('a model listed in ComfyUI’s newer COMBO format is recognised',async()=>{
  const reply=body=>new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}});
  const comfy=createComfyClient({fetchImpl:async url=>String(url).endsWith('/object_info/LoadBackgroundRemovalModel')
    ?reply({LoadBackgroundRemovalModel:{input:{required:{bg_removal_name:['COMBO',{options:['birefnet.safetensors']}]}}}}):reply({})});
  assert.equal((await comfy.extras()).bgRemovalModel,'birefnet.safetensors');
});
