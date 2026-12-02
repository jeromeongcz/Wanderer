import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claudeFailure } from '../app/server/creative/providers.mjs';

test('a failed Claude Code run says why, and usage limits stay limits',t=>{
  t.mock.method(console,'error',()=>{});
  const turns=claudeFailure({type:'result',subtype:'error_max_turns',is_error:true,errors:['Reached maximum number of turns (1)']});
  assert.match(turns.message,/error_max_turns: Reached maximum number of turns/);
  assert.match(claudeFailure({type:'result',subtype:'success',is_error:true,result:'Invalid API key'}).message,/Invalid API key/);
  assert.equal(claudeFailure({type:'result',subtype:'success',is_error:true,result:'429 rate limit exceeded'}).code,'limit');
  assert.doesNotMatch(claudeFailure(new Error(`cannot read ${process.env.HOME}/x`)).message,new RegExp(process.env.HOME));
  assert.equal(claudeFailure(new Error('')).message,'The provider did not return a usable result.');
});
