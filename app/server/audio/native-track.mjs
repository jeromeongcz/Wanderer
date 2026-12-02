// All src values come from staged, sanitized names, not user-facing labels.
export function nativeAudio(track,spec,sceneSeconds,sceneStart=0,prefix='clip'){
  const offset=track.slot==='voice'?spec.voiceOffset:0;
  const available=Math.min(track.duration??sceneSeconds,sceneSeconds-offset);
  if(!(available>0))return '';
  const gain=track.slot==='voice'?spec.voiceGain:track.slot==='bed'?spec.bedGain:spec.effectGain;
  const create=(key,start,span,vol,trim=0)=>span>.001&&vol>0?
    `<audio class="clip" id="${prefix}-${key}" src="${track.src}" data-start="${(sceneStart+start).toFixed(4)}" data-media-start="${trim.toFixed(4)}" data-duration="${span.toFixed(4)}" data-track-index="${track.slot==='voice'?2:track.slot==='bed'?3:4}" data-volume="${vol}"></audio>`:'';
  if(track.slot!=='bed'||!spec.ducking||!(track.voiceDuration>0))return create(track.slot,offset,available,gain);
  const begin=Math.min(available,spec.voiceOffset);
  const end=Math.min(available,spec.voiceOffset+track.voiceDuration);
  return create('bed-start',0,begin,gain)+create('bed-duck',begin,end-begin,gain*.36,begin)
    +create('bed-end',end,available-end,gain,end);
}
