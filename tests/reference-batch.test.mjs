import test from 'node:test';
import assert from 'node:assert/strict';
import {referenceBatch,referenceCounts,referencesOutsideScope} from '../app/shared/reference-batch.ts';

const rows=[
  {key:'background:temple',kind:'background',name:'Temple',stage:'missing'},
  {key:'character:kael',kind:'character',name:'Kael',stage:'review'},
  {key:'character:mara',kind:'character',name:'Mara',stage:'approved'},
  {key:'object:lantern',kind:'object',name:'Lantern',stage:'outdated'},
  {key:'object:key',kind:'object',name:'Key',stage:'failed'},
];

test('generate missing selects only images that do not exist yet or failed; drafts and approved references are skipped',()=>{
  const batch=referenceBatch(rows,'required','missing');
  assert.deepEqual(batch.keys,['background:temple','object:key']);
  assert.equal(batch.count,2);
});

test('a scope narrows the batch and its counts to one kind',()=>{
  assert.deepEqual(referenceBatch(rows,'character','missing').names,[]);
  assert.deepEqual(referenceBatch(rows,'object','missing').names,['Key']);
  assert.deepEqual(referenceBatch(rows,'background','missing').names,['Temple']);
});

test('update outdated selects only outdated references in scope',()=>{
  assert.deepEqual(referenceBatch(rows,'object','outdated').keys,['object:lantern']);
  assert.deepEqual(referenceBatch(rows,'required','outdated').keys,['object:lantern']);
});

test('regenerate covers every reference in scope, including approved ones',()=>{
  assert.equal(referenceBatch(rows,'required','regenerate').count,5);
  assert.equal(referenceBatch(rows,'character','regenerate').count,2);
});

test('the counts shown agree with the batch that runs',()=>{
  const counts=referenceCounts(rows,'required');
  assert.equal(counts.missing,referenceBatch(rows,'required','missing').count);
  assert.equal(counts.outdated,referenceBatch(rows,'required','outdated').count);
  assert.equal(counts.drafts,1);
  assert.equal(counts.approved,1);
});

test('a zero missing count is reported with drafts still available to review',()=>{
  const onlyDrafts=[{key:'character:kael',kind:'character',name:'Kael',stage:'review'}];
  const counts=referenceCounts(onlyDrafts,'required');
  assert.equal(counts.missing,0);
  assert.equal(counts.drafts,1);
});

test('references outside the batch scope are reported by kind and name',()=>{
  const references=[{kind:'character',name:'Kael'},{kind:'object',name:'Lantern'},{kind:'background',name:'Temple'}];
  const outside=referencesOutsideScope(references,rows,'object');
  assert.deepEqual(outside.map(r=>r.name),['Kael','Temple']);
  assert.deepEqual(referencesOutsideScope(references,rows,'required'),[]);
});

// Regression: the count on each scope button must equal what its batch queues.
test('every scope count matches the batch it starts', () => {
  for (const scope of ['required', 'background', 'character', 'object']) {
    assert.equal(referenceCounts(rows, scope).missing, referenceBatch(rows, scope, 'missing').count, scope);
  }
  assert.equal(referenceBatch(rows, 'object', 'missing').count, 1);
  assert.equal(referenceBatch(rows, 'required', 'missing').count, 2);
});
