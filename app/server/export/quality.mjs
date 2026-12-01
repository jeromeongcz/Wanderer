export const qcArgs=(file)=>['-hide_banner','-nostats','-v','info','-xerror','-i',file,
  '-vf','fps=4,scale=48:27,signalstats,metadata=print:key=lavfi.signalstats.YHIGH:file=-',
  '-af','volumedetect,silencedetect=noise=-50dB:d=1.25','-f','null','-'];
export function qualityReport(out,log,{hasAudio,captionCount,stagedDistinct,assetReferences,wallSeconds}){
  const luma=[...out.matchAll(/lavfi\.signalstats\.YHIGH=([0-9.]+)/g)].map(x=>Number(x[1]));
  let consecutive=0,longest=0,black=0;
  for(const v of luma){
    if(v<=24){black++;consecutive++;longest=Math.max(consecutive,longest);}
    else consecutive=0;
  }
  const peak=log.match(/max_volume:\s+(-?\d+(?:\.\d+)?) dB/)?.[1];
  const silent=[...log.matchAll(/silence_duration:\s+([0-9.]+)/g)].map(x=>Number(x[1]));
  const maxSilence=hasAudio&&silent.length?Math.max(...silent):null;
  const peakDb=hasAudio&&peak!==undefined?Number(peak):null;
  const concerns=[];
  if(!luma.length)concerns.push('No frame luminance samples were reported.');
  if(longest>=4)concerns.push('At least one second of sampled frames is nearly black. Check the scene and transitions.');
  if(hasAudio&&peakDb===null)concerns.push('The audio peak could not be measured.');
  if(peakDb!==null&&peakDb>=-.15)concerns.push('Audio approaches clipping. Lower the mix and recheck.');
  if(hasAudio&&maxSilence!==null&&maxSilence>=4)concerns.push('There is a quiet span of at least four seconds. Review whether it is intentional.');
  return {frameSamples:luma.length,nearBlackSamples:black,longestNearBlackSeconds:longest/4,
    peakDb,maxSilence,captionCount,stagedDistinct,assetReferences,
    wallSeconds:Number(wallSeconds.toFixed(2)),concerns};
}
