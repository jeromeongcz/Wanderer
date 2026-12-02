import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codexBin } from '../app/server/creative/providers.mjs';

const inApp='/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex';
test('Codex is found on the PATH first, then inside the desktop app',()=>{
  assert.equal(codexBin({path:'/usr/local/bin',exists:p=>p==='/usr/local/bin/codex'||p===inApp,platform:'darwin'}),'codex');
  assert.equal(codexBin({path:'/usr/bin',exists:p=>p===inApp,platform:'darwin'}),inApp);
  assert.equal(codexBin({path:'/usr/bin',exists:()=>false,platform:'darwin'}),'codex');
  assert.equal(codexBin({path:'/usr/bin',exists:p=>p===inApp,platform:'linux'}),'codex');
});
