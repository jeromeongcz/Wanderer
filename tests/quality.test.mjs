import assert from 'node:assert/strict';
import {test} from 'node:test';
import {qualityReport,qcArgs} from '../app/server/export/quality.mjs';

const args={hasAudio:true,captionCount:4,stagedDistinct:3,assetReferences:6,wallSeconds:3.125};
test('quality report records only observed values; short intended dips are not marked as long black',()=>{
  const samples=[75,24,80,74].map(n=>'lavfi.signalstats.YHIGH='+n).join('\n');
  const log='volumedetect max_volume: -8.6 dB\nsilence_duration: 2.2';
  const q=qualityReport(samples,log,args);
  assert.deepEqual(q,{frameSamples:4,nearBlackSamples:1,longestNearBlackSeconds:.25,peakDb:-8.6,maxSilence:2.2,captionCount:4,
    stagedDistinct:3,assetReferences:6,wallSeconds:3.13,concerns:[]});
  assert.ok(qcArgs('/fixture.mp4').includes('-xerror'));
});
test('quality report flags black spans, possible clipping and sustained quiet without falsely inventing measurements',()=>{
  const samples=Array(4).fill('lavfi.signalstats.YHIGH=18').join('\n');
  const q=qualityReport(samples,'max_volume: -0.1 dB\nsilence_duration: 4.5',args);
  assert.equal(q.longestNearBlackSeconds,1);assert.equal(q.concerns.length,3);
  const unavailable=qualityReport('','',{...args,hasAudio:false});
  assert.equal(unavailable.peakDb,null);
  assert.equal(unavailable.maxSilence,null);
  assert.equal(unavailable.concerns.length,1);
});
